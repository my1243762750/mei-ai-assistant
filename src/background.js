// 处理插件图标点击 - 直接切换聊天框
chrome.action.onClicked.addListener((tab) => {
  console.log('background: icon clicked, sending toggleSidebar to tab', tab.id);
  
  // 检查是否是支持的页面
  if (tab.url && (tab.url.startsWith('http://') || tab.url.startsWith('https://'))) {
    chrome.tabs.sendMessage(tab.id, { action: 'toggleSidebar' }, (response) => {
      if (chrome.runtime.lastError) {
        console.log('background: content script not ready, error:', chrome.runtime.lastError.message);
        // 可以在这里注入 content script 或显示提示
      } else {
        console.log('background: got response from content script', response);
      }
    });
  } else {
    console.log('background: unsupported page type:', tab.url);
  }
});

// 插件安装时的初始化
chrome.runtime.onInstalled.addListener(() => {
  console.log('Mei AI Assistant installed');
  chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [1],
    addRules: [{
      id: 1,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [{ header: 'origin', operation: 'remove' }]
      },
      condition: {
        regexFilter: '^http://(localhost|127\\.0\\.0\\.1):(11434|1234)/.*',
        resourceTypes: ['xmlhttprequest']
      }
    }]
  });
});

const activeRequests = new Map();

async function handleAPIRequest(data, sendResponse, sender) {
  const tabId = sender.tab?.id;
  const controller = new AbortController();
  if (tabId) {
    activeRequests.set(tabId, controller);
  }
  try {
    console.log('background: calling API with data:', data);
    const isOllama = data.baseUrl?.includes('/api/chat');

    const response = await fetch(data.baseUrl, {
      method: 'POST',
      headers: {
        ...(data.apiKey ? { 'Authorization': `Bearer ${data.apiKey}` } : {}),
        'Content-Type': 'application/json'
      },
      signal: controller.signal,
      body: (() => {
        const messages = [];
        
        // 1. 系统级别上下文 (System Context)
        if (data.context) {
          messages.push({
            role: 'system',
            content: `你是一个专业的网页助手。以下是当前网页的内容摘要，请根据这些内容回答用户的问题：\n\n${data.context}`
          });
        }

        // 2. 历史摘要 (Compressed Summary)
        if (data.summary) {
          messages.push({
            role: 'user',
            content: `[以下是对之前对话的摘要]\n${data.summary}`
          });
        }

        // 3. 近期历史 (Recent History, last N rounds)
        if (data.historyMessages && Array.isArray(data.historyMessages)) {
          data.historyMessages.forEach(msg => {
            const cleanContent = msg.content.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
            if (cleanContent) {
              messages.push({
                role: msg.type === 'user' ? 'user' : 'assistant',
                content: cleanContent
              });
            }
          });
        }

        // 4. 当前用户消息 (Current Message)
        if (isOllama) {
          messages.push({ role: 'user', content: data.message });
        } else {
          messages.push({
            role: 'user',
            content: data.image ? [
              { type: 'text', text: data.message },
              { type: 'image_url', image_url: { url: data.image } }
            ] : data.message
          });
        }

        return JSON.stringify({
          model: data.model,
          messages,
          stream: true,
          ...(isOllama ? { options: { temperature: 0.7, top_p: 0.9 } } : { temperature: 0.7, top_p: 0.9, max_tokens: 4000 }),
        })
      })()
    });

    if (!response.ok) {
      const errorText = await response.text();
      sendResponse({ success: false, error: `API request failed: ${response.status} - ${errorText}` });
      return;
    }

    // 告诉 content script 准备接收流
    sendResponse({ success: true, isStreaming: true });

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        let content = '';
        if (isOllama) {
          try {
            const json = JSON.parse(trimmed);
            content = json.message?.content || '';
            if (json.done) {
              chrome.tabs.sendMessage(tabId, { action: 'apiChunk', data: { done: true } });
              return;
            }
          } catch (e) { console.error('Error parsing Ollama chunk', e); }
        } else {
          // 处理 OpenAI 格式: data: {...}
          if (trimmed === 'data: [DONE]') {
            chrome.tabs.sendMessage(tabId, { action: 'apiChunk', data: { done: true } });
            return;
          }
          if (trimmed.startsWith('data: ')) {
            try {
              const json = JSON.parse(trimmed.slice(6));
              content = json.choices?.[0]?.delta?.content || '';
            } catch (e) { console.error('Error parsing SSE chunk', e); }
          }
        }

        if (content && tabId) {
          chrome.tabs.sendMessage(tabId, { action: 'apiChunk', data: { content } });
        }
      }
    }
  } catch (error) {
    console.error('background: error calling API:', error);
    if (error.name === 'AbortError') {
      if (tabId) {
        chrome.tabs.sendMessage(tabId, { action: 'apiChunk', data: { done: true, aborted: true } });
      }
      return;
    }
    if (tabId) {
      chrome.tabs.sendMessage(tabId, { action: 'apiChunk', data: { error: error.message || 'Network error' } });
    }
  } finally {
    if (tabId) {
      activeRequests.delete(tabId);
    }
  }
}

// 修改消息监听器以传递 sender
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('background: received message from content script:', request);

  if (request.action === 'callAPI') {
    handleAPIRequest(request.data, sendResponse, sender);
    return true;
  }
  if (request.action === 'optimizePromptAPI') {
    handleOptimizeRequest(request.data, sendResponse, sender);
    return true;
  }
  if (request.action === 'compressMessages') {
    handleCompressRequest(request.data, sendResponse);
    return true;
  }
  if (request.action === 'abortAPI') {
    const tabId = sender.tab?.id;
    if (tabId && activeRequests.has(tabId)) {
      activeRequests.get(tabId).abort();
    }
    sendResponse({ success: true });
    return true;
  }
  if (request.action === 'detectLocal') {
    detectLocalHandler(request.urls, sendResponse);
    return true;
  }
});

async function handleCompressRequest(data, sendResponse) {
  try {
    const msgs = [
      { role: 'system', content: '你是一个专业的对话摘要助手。请将以下对话内容压缩为简洁的摘要，保留关键信息、决策和结论，不要遗漏用户的重要需求。直接输出摘要。' },
      ...data.messages
    ];
    const isOllama = data.baseUrl?.includes('/api/chat');
    const response = await fetch(data.baseUrl, {
      method: 'POST',
      headers: {
        ...(data.apiKey ? { 'Authorization': `Bearer ${data.apiKey}` } : {}),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(isOllama ? {
        model: data.model,
        messages: msgs,
        stream: false,
        options: { temperature: 0.3 }
      } : {
        model: data.model,
        messages: msgs,
        stream: false,
        temperature: 0.3,
        max_tokens: 4000
      })
    });
    if (!response.ok) {
      const errorText = await response.text();
      sendResponse({ success: false, error: `压缩失败: ${errorText}` });
      return;
    }
    let summary = '';
    if (isOllama) {
      const result = await response.json();
      summary = result.message?.content || '';
    } else {
      const result = await response.json();
      summary = result.choices?.[0]?.message?.content || '';
    }
    sendResponse({ success: true, summary });
  } catch (err) {
    sendResponse({ success: false, error: err.message });
  }
}

async function detectLocalHandler(urls, sendResponse) {
  const results = []
  for (const { id, url, parseType } of urls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) })
      if (!res.ok) continue
      const data = await res.json()
      const models = parseType === 'ollama'
        ? (data.models || []).map(m => ({ value: m.name, label: m.name, icon: '🖥️' }))
        : (data.data || []).map(m => ({ value: m.id, label: m.id, icon: '🖥️' }))
      if (models.length) results.push({ id, models })
    } catch {}
  }
  sendResponse(results)
} 

async function handleOptimizeRequest(data, sendResponse, sender) {
  const tabId = sender.tab?.id;
  try {
    const isOllama = data.baseUrl?.includes('/api/chat');
    const response = await fetch(data.baseUrl, {
      method: 'POST',
      headers: {
        ...(data.apiKey ? { 'Authorization': `Bearer ${data.apiKey}` } : {}),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: data.model,
        messages: [
          { role: 'system', content: '你是一个资深的 Prompt 工程师。请优化用户提供的提示词，使其更清晰、具体、结构化，并补充必要的背景和输出格式要求。直接输出优化后的提示词内容，不要包含任何前言、解释或确认信息。' },
          { role: 'user', content: data.message }
        ],
        stream: true,
        ...(isOllama ? { options: { temperature: 0.7 } } : { temperature: 0.7, max_tokens: 2000 }),
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      sendResponse({ success: false, error: `优化请求失败: ${errorText}` });
      return;
    }

    sendResponse({ success: true, isStreaming: true });

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        let content = '';
        if (isOllama) {
          try {
            const json = JSON.parse(trimmed);
            content = json.message?.content || '';
            if (json.done) {
              chrome.tabs.sendMessage(tabId, { action: 'optimizeChunk', data: { done: true } });
              return;
            }
          } catch {}
        } else {
          if (trimmed === 'data: [DONE]') {
            chrome.tabs.sendMessage(tabId, { action: 'optimizeChunk', data: { done: true } });
            return;
          }
          if (trimmed.startsWith('data: ')) {
            try {
              const json = JSON.parse(trimmed.slice(6));
              content = json.choices?.[0]?.delta?.content || '';
            } catch {}
          }
        }

        if (content && tabId) {
          chrome.tabs.sendMessage(tabId, { action: 'optimizeChunk', data: { content } });
        }
      }
    }
  } catch (err) {
    if (tabId) {
      chrome.tabs.sendMessage(tabId, { action: 'optimizeChunk', data: { error: err.message } });
    }
  }
}
