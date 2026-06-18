import { extractDefaultContent } from './default.js';
import { truncateContent } from './utils.js';

/**
 * 获取当前页面的纯净上下文
 * @param {number} maxChars - 最大字符数限制
 * @returns {Promise<{title: string, url: string, content: string}>}
 */
export async function getPageContext(maxChars = 8000) {
  const url = window.location.href;
  const title = document.title;
  let content = '';

  // 1. 路由逻辑：判断是否是特定站点
  const hostname = window.location.hostname;

  if (hostname.includes('wikipedia.org')) {
    content = extractWikipedia();
  } else if (hostname.includes('amazon.')) {
    content = extractAmazon();
  } else {
    // 2. 默认通用解析
    content = extractDefaultContent();
  }

  // 3. 智能截断
  const finalContent = truncateContent(content, maxChars);

  return {
    title,
    url,
    content: finalContent
  };
}

// 内部特定的解析器实现（可以后续拆分到独立文件）

function extractWikipedia() {
  const contentEl = document.getElementById('mw-content-text');
  if (!contentEl) return extractDefaultContent();
  
  const clone = contentEl.cloneNode(true);
  // 移除脚注、表格、侧边栏
  clone.querySelectorAll('.reference, .infobox, .navbox, .metadata, .reflist').forEach(el => el.remove());
  return clone.innerText.trim();
}

function extractAmazon() {
  const productTitle = document.getElementById('productTitle')?.innerText.trim() || '';
  const featureBullets = document.getElementById('feature-bullets')?.innerText.trim() || '';
  const productDescription = document.getElementById('productDescription')?.innerText.trim() || '';
  
  return `商品名称: ${productTitle}\n\n关键特性:\n${featureBullets}\n\n商品描述:\n${productDescription}`;
}
