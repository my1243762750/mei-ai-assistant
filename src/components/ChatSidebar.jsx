import React, { useState, useRef, useEffect, useMemo } from 'react'
import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
hljs.registerLanguage('javascript', javascript);
import './ChatSidebar.css'

import MarkdownRenderer from './MarkdownRenderer';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { fetchComments, detectPlatform, expandComments, hasMoreExpandButtons } from '../tools/index.js'
import { PROVIDERS, MODEL_CONTEXT_LIMITS, DEFAULT_CONTEXT_LIMIT } from '../data/index.js'
import { detectLocalProviders } from '../tools/local-detector.js'

const IMAGE_MAX_SIZE = 5 * 1024 * 1024;
const DOCUMENT_MAX_SIZE = 10 * 1024 * 1024;
const SUPPORTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const SUPPORTED_DOCUMENT_TYPES = [
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-powerpoint',
  'text/plain',
  'application/pdf'
];

const COMMENT_ANALYSIS_SCHEMA_PROMPT = `请分析以下评论，并严格只返回 JSON，不要返回 Markdown、代码块或解释文字。
JSON 结构：
{
  "consensus": {
    "headline": "基于观点人数得出的总体结论",
    "confidence": "高/中/低",
    "total_comments": 0
  },
  "opinion_groups": [
    {
      "label": "同类观点名称",
      "count": 0,
      "ratio": 0,
      "stance": "recommend/avoid/concern/compare/neutral",
      "summary": "这一组观点的一句话说明",
      "examples": ["代表性评论原文，最多2条"]
    }
  ],
  "common_pain_points": ["评论中反复出现的问题/槽点"],
  "decision_advice": "基于观点分布给出的一句话建议"
}
要求：
- 先合并同类观点，再统计每类观点人数，不要重复统计语义相同的观点。
- 同一条评论最多归入一个最主要观点。
- opinion_groups 按 count 从高到低排序，最多返回 6 条。
- ratio 是该观点 count / total_comments 的百分比整数。
- 数组没有内容时返回空数组。
- examples 必须来自原评论，不要编造。
- 适配任意主题：产品、品牌、技术栈、AI 工具、服务、课程等。`;

const extractJsonObject = (content) => {
  const text = String(content || '').replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
};

function injectHighlightStyleToSidebar() {
  const root = document.querySelector('.ai-chat-sidebar-root');
  if (root && !root.querySelector('#hljs-theme')) {
    const style = document.createElement('style');
    style.id = 'hljs-theme';
    style.innerHTML = ''; // Will be filled by appended CSS in real build
    root.appendChild(style);
    return true;
  }
  return false;
}

const ChatSidebar = () => {
  const sidebarRef = useRef(null);
  const ICON_SIZE = 20;
  const UNIFIED_FONT_SIZE = 12;
  const MAIN_COLOR = 'var(--mei-color-text)';
  const MAIN_COLOR_HIGHLIGHT = 'var(--mei-color-primary)';
  const MAIN_COLOR_LIGHT = 'var(--mei-color-primary-soft)';
  const DARK_TEXT = 'var(--mei-color-text)';
  const [isInputFocused, setIsInputFocused] = useState(false);

  const styles = {
    chatSidebar: { height: '100vh', display: 'flex', flexDirection: 'column', position: 'relative', background: 'var(--mei-color-bg)', boxShadow: '-8px 0 24px -8px rgba(108, 99, 255, 0.38)', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif', fontSize: UNIFIED_FONT_SIZE, overflow: 'hidden', boxSizing: 'border-box' },
    chatHeader: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', background: 'var(--mei-color-surface)', borderBottom: '1px solid var(--mei-color-border)' },
    headerBrand: { display: 'flex', alignItems: 'center', gap: '10px' },
    headerLogo: { width: '34px', height: '34px', display: 'block' },
    headerTitle: { margin: 0, fontSize: UNIFIED_FONT_SIZE, fontWeight: 700, color: 'var(--mei-color-text)' },
    closeBtn: { background: 'var(--mei-color-primary-soft)', border: 'none', fontSize: '20px', color: 'var(--mei-color-primary)', cursor: 'pointer', borderRadius: '8px', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.2s' },
    chatMessages: { flex: 1, overflowY: 'auto', padding: '24px 18px 12px 18px', background: 'var(--mei-color-bg)', display: 'flex', flexDirection: 'column', gap: '12px' },
    welcomeMessage: { color: '#888', textAlign: 'center', marginTop: '40px', fontSize: UNIFIED_FONT_SIZE },
    message: { display: 'flex', marginBottom: 0 },
    messageUser: { justifyContent: 'flex-end' },
    messageAssistant: { justifyContent: 'flex-start' },
    messageContent: { maxWidth: '90%', padding: '10px 14px', borderRadius: '14px', fontSize: UNIFIED_FONT_SIZE, lineHeight: 1.7, background: 'var(--mei-color-surface)', color: 'var(--mei-color-text)', boxShadow: '0 2px 8px rgba(31, 36, 48, 0.04)', marginBottom: '2px', wordBreak: 'break-word', borderBottomLeftRadius: '4px', borderBottomRightRadius: '14px' },
    messageContentUser: { background: 'var(--mei-color-primary)', color: '#fff', borderBottomRightRadius: '4px', borderBottomLeftRadius: '14px' },
    messageContentAssistant: { background: 'var(--mei-color-surface)', color: 'var(--mei-color-text)', borderBottomLeftRadius: '4px', borderBottomRightRadius: '14px', border: '1px solid var(--mei-color-border)' },
    typingIndicator: { display: 'flex', alignItems: 'center', gap: '3px', height: '18px' },
    typingDot: { display: 'block', width: '6px', height: '6px', background: '#bbb', borderRadius: '50%', animation: 'typing-bounce 1s infinite alternate' },
    chatInputContainer: { padding: '16px 18px 18px 18px', background: 'var(--mei-color-surface)', borderTop: '1px solid var(--mei-color-border)', display: 'flex', flexDirection: 'column', gap: '8px' },
    inputActionsRow: { display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' },
    inputRow: { position: 'relative', display: 'flex', alignItems: 'center', width: '100%' },
    iconBtn: { background: 'none', border: 'none', borderRadius: '8px', padding: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: MAIN_COLOR, width: '36px', height: '36px' },
    iconBtnActive: { background: MAIN_COLOR_HIGHLIGHT, color: '#fff' },
    modelSelectBtn: { background: MAIN_COLOR_LIGHT, color: MAIN_COLOR, border: 'none', borderRadius: '8px', padding: '6px 12px', fontSize: UNIFIED_FONT_SIZE, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 },
    modelMenu: { position: 'absolute', left: '0', zIndex: 100, minWidth: '220px', background: '#fff', color: DARK_TEXT, borderRadius: '12px', boxShadow: '0 8px 32px rgba(0,0,0,0.18)', padding: '8px 0', border: `1.5px solid ${MAIN_COLOR_LIGHT}` },
    modelMenuItem: { display: 'flex', alignItems: 'center', gap: 10, padding: '8px 18px', cursor: 'pointer', border: 'none', background: 'none', width: '100%', fontSize: UNIFIED_FONT_SIZE, color: DARK_TEXT, borderRadius: '8px', margin: '0 4px' },
    tooltip: { position: 'absolute', bottom: '110%', left: '50%', transform: 'translateX(-50%)', background: '#222', color: '#fff', padding: '5px 12px', borderRadius: '6px', fontSize: UNIFIED_FONT_SIZE, whiteSpace: 'nowrap', zIndex: 999, pointerEvents: 'none' },
    contextTray: { display: 'flex', gap: '8px', padding: '8px 12px', overflowX: 'auto', background: '#fff', border: '1px solid #d7dbe5', borderBottom: 'none', borderTopLeftRadius: '12px', borderTopRightRadius: '12px', alignItems: 'center', minHeight: '40px', scrollbarWidth: 'none' },
    contextCard: { display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 8px', background: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '11px', fontWeight: 600, color: '#475569', whiteSpace: 'nowrap', transition: 'all 0.2s' },
    contextCardWeb: { background: '#e0e7ff', borderColor: '#c7d2fe', color: '#4f46e5' },
    contextCardRemove: { background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: '2px', display: 'flex', alignItems: 'center', borderRadius: '4px' },
    imageThumbnail: { width: '24px', height: '24px', borderRadius: '4px', objectFit: 'cover' },
    inputWrapper: { display: 'flex', flexDirection: 'column', position: 'relative' },
    textarea: { flex: 1, minHeight: '52px', maxHeight: '120px', resize: 'none', border: '1px solid #d7dbe5', boxShadow: 'none', borderBottomLeftRadius: '12px', borderBottomRightRadius: '12px', padding: '10px 44px 10px 10px', fontSize: UNIFIED_FONT_SIZE, lineHeight: 1.7, background: '#fff', color: '#222', outline: 'none', transition: 'border-color 0.18s, box-shadow 0.18s' },
    textareaFocused: { borderColor: 'var(--mei-color-primary)', boxShadow: 'none' },
    sendBtnFloating: { position: 'absolute', right: '8px', bottom: '8px', height: '32px', width: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', border: 'none', background: 'none', color: MAIN_COLOR, cursor: 'pointer', zIndex: 10 },
  }

  const AppLogo = ({ style }) => (
    <svg viewBox="0 0 128 128" style={style} aria-hidden="true">
      <defs>
        <linearGradient id="mei-app-logo-symbol" x1="39" y1="31" x2="91" y2="95" gradientUnits="userSpaceOnUse">
          <stop stopColor="#20D0FF" />
          <stop offset="0.45" stopColor="#5968FF" />
          <stop offset="1" stopColor="#8A35FF" />
        </linearGradient>
      </defs>
      <circle cx="64" cy="64" r="61" fill="#17171A" />
      <path d="M30 41C30 31 38 25 49 25H83C94 25 102 31 102 41V67C102 77 94 83 83 83H70L47 103V83C36 82 30 76 30 67V41Z" fill="url(#mei-app-logo-symbol)" />
      <rect x="47" y="54" width="9" height="16" rx="4.5" fill="#17171A" />
      <rect x="61" y="45" width="9" height="25" rx="4.5" fill="#17171A" />
      <rect x="75" y="35" width="9" height="35" rx="4.5" fill="#17171A" />
    </svg>
  );

  const StructuredCommentAnalysis = ({ data }) => {
    const [showMore, setShowMore] = useState(false);
    const sentiment = data.sentiment || {};
    const consensus = data.consensus || { headline: data.summary, confidence: sentiment.label, reason: '' };
    const opinionGroups = data.opinion_groups || [];
    const maxCount = Math.max(...opinionGroups.map(item => Number(item.count) || 0), 1);
    const stanceText = { recommend: '推荐', avoid: '避坑', concern: '顾虑', compare: '对比', neutral: '中性' };

    const list = (title, items) => Array.isArray(items) && items.length ? (
      <section className="comment-analysis-section">
        <h4>{title}</h4>
        <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
      </section>
    ) : null;

    return (
      <div className="comment-analysis-card">
        <div className="comment-analysis-header">
          <AppLogo style={{ width: 28, height: 28 }} />
          <div>
            <div className="comment-analysis-title">
              评论区结论
              <span className="comment-analysis-confidence">{consensus.confidence || '未知'}</span>
            </div>
            <div className="comment-analysis-summary">{consensus.headline || '暂无明确共识'}</div>
          </div>
        </div>
        {opinionGroups.length ? (
          <section className="comment-analysis-section">
            <h4>观点分布</h4>
            <div className="comment-opinion-chart">
              {opinionGroups.map((item, index) => {
                const count = Number(item.count) || 0;
                const width = Math.max(8, Math.round((count / maxCount) * 100));
                return (
                  <div className="comment-opinion-row" key={index}>
                    <div className="comment-opinion-head">
                      <strong>{item.label}</strong>
                      <span>{count}条 · {Number(item.ratio) || 0}% · {stanceText[item.stance] || item.stance || '观点'}</span>
                    </div>
                    <div className="comment-opinion-track">
                      <div className={`comment-opinion-bar ${item.stance || 'neutral'}`} style={{ width: `${width}%` }} />
                    </div>
                    {item.summary && <p>{item.summary}</p>}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}
        {data.decision_advice && (
          <section className="comment-analysis-section">
            <h4>一句话建议</h4>
            <p className="comment-analysis-advice">{data.decision_advice}</p>
          </section>
        )}
        {opinionGroups.some(item => item.examples?.length) ? (
          <section className="comment-analysis-section">
            <h4>代表评论</h4>
            {opinionGroups.flatMap(item => (item.examples || []).slice(0, 1)).slice(0, 3).map((text, index) => <blockquote key={index}>{text}</blockquote>)}
          </section>
        ) : null}
        {data.common_pain_points?.length ? (
          <button className="comment-analysis-more-btn" onClick={() => setShowMore(!showMore)}>
            {showMore ? '收起更多' : '展开更多'}
          </button>
        ) : null}
        {showMore && (
          <>
            {list('共同槽点', data.common_pain_points || data.negative_points)}
          </>
        )}
      </div>
    );
  };

  const CodeBlock = ({ language, value, onCopy }) => {
    const [copied, setCopied] = useState(false);
    const lang = language || 'text';
    const handleCopy = async () => { try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopySuccess(false), 2000); onCopy?.(); } catch (err) {} };
    const cleanValue = value.replace(/^\s+|\s+$/g, '');
    let highlighted = ''; try { highlighted = hljs.highlight(cleanValue, { language: hljs.getLanguage(lang) ? lang : 'text' }).value; } catch (e) { highlighted = cleanValue; }
    return (
      <div style={{ margin: '12px 0', boxShadow: '0 4px 12px rgba(0,0,0,0.1)', borderRadius: '12px', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#23272e', padding: '8px 16px' }}>
          <span style={{ color: '#b4befe', fontWeight: 600, fontSize: 11, textTransform: 'uppercase' }}>{lang}</span>
          <button style={{ border: 'none', background: 'none', color: '#b4befe', cursor: 'pointer', fontSize: 11, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }} onClick={handleCopy}>
            {copied ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg> : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>}
            <span style={{ color: copied ? '#22c55e' : 'inherit' }}>{copied ? '已复制' : '复制'}</span>
          </button>
        </div>
        <pre style={{ margin: 0, overflow: 'auto', background: '#282c34', padding: '16px' }}><code className={`hljs language-${lang}`} style={{ color: '#abb2bf', background: 'none', padding: 0, fontFamily: '"Fira Code", Menlo, Monaco, Consolas, monospace', fontSize: '13px' }} dangerouslySetInnerHTML={{ __html: highlighted }} /></pre>
      </div>
    );
  };

  const ThoughtBlock = ({ thought, isComplete }) => {
    const [isExpanded, setIsExpanded] = useState(true);
    if (!thought) return null;
    return (
      <div style={{ margin: '8px 0', borderRadius: '12px', border: '1px solid #e2e8f0', background: '#f8fafc', overflow: 'hidden', fontSize: '12px' }}>
        <div onClick={() => setIsExpanded(!isExpanded)} className={!isComplete ? "thinking-shimmer" : ""} style={{ padding: '8px 12px', background: !isComplete ? 'none' : '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', color: '#64748b', fontWeight: 600 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ animation: !isComplete ? 'spin 2s linear infinite' : 'none' }}><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>{!isComplete ? '正在思考...' : '思考过程'}</div>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }}><polyline points="6 9 12 15 18 9"/></svg>
        </div>
        {isExpanded && <div style={{ padding: '12px', color: '#475569', lineHeight: 1.6, borderTop: '1px solid #e2e8f0', whiteSpace: 'pre-wrap', fontStyle: 'italic' }}>{thought}{!isComplete && <span style={{ display: 'inline-block', width: '2px', height: '12px', background: '#6366f1', marginLeft: '4px', animation: 'blink 1s infinite' }}></span>}</div>}
      </div>
    );
  };

  const renderMessageContent = (message) => {
    const content = message.content || '';
    const isCommentAnalysis = message.intent === 'comment-analysis';
    const structuredAnalysis = message.analysis || (isCommentAnalysis ? extractJsonObject(content) : null);
    let thought = '', answer = content;
    if (content.includes('<think>')) {
      const parts = content.split('</think>');
      if (parts.length > 1) { thought = parts[0].replace('<think>', ''); answer = parts.slice(1).join('</think>'); }
      else { thought = content.replace('<think>', ''); answer = ''; }
    }
    const isComplete = !isLoading || !message.content.includes('<think>') || message.content.includes('</think>');
    return (
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {message.type === 'user' && message.image && <img src={message.image} alt="uploaded" style={{ maxWidth: '220px', maxHeight: '180px', borderRadius: 12, marginBottom: '8px' }} />}
        {message.type === 'user' && message.document && (
          <div style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 12, padding: '12px', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div style={{ fontSize: '18px' }}>📄</div><div><div style={{ fontSize: '13px', fontWeight: 600 }}>{message.document.name}</div><div style={{ fontSize: '11px', color: '#64748b' }}>{(message.document.size / 1024).toFixed(1)} KB</div></div>
          </div>
        )}
        {thought && <ThoughtBlock thought={thought} isComplete={content.includes('</think>')} />}
        {structuredAnalysis && <StructuredCommentAnalysis data={structuredAnalysis} />}
        {isCommentAnalysis && !structuredAnalysis && isLoading && answer && (
          <div className="comment-analysis-loading">正在整理结构化分析...</div>
        )}
        {(answer || (isComplete && !thought)) && (
          !structuredAnalysis && !(isCommentAnalysis && isLoading) &&
          <MarkdownRenderer
              className={`markdown-body ${!isComplete ? 'typing-cursor' : ''}`}
              content={answer}
              components={{
                code({inline, className, children}) {
                  const match = /language-(\w+)/.exec(className || '');
                  const lang = match ? match[1] : '';
                  if (!inline) return <CodeBlock language={lang} value={String(children)} />;
                  return <code style={{ fontWeight: 600, color: '#e8791f', background: '#fef3c7', padding: '2px 4px', borderRadius: '4px' }}>{children}</code>;
                },
                a({node, children, ...props}) { return <a {...props} style={{ color: '#6366f1', textDecoration: 'none', fontWeight: 600, borderBottom: '1px dashed #6366f1' }} target="_blank" rel="noopener noreferrer">{children}</a>; }
              }}
            />
        )}
        {isLoading && !answer && isComplete && <div style={styles.typingIndicator}><span style={{...styles.typingDot, animationDelay: '0s'}}></span><span style={{...styles.typingDot, animationDelay: '0.2s'}}></span><span style={{...styles.typingDot, animationDelay: '0.4s'}}></span></div>}
      </div>
    );
  };

  const [messages, setMessages] = useState([]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [provider, setProvider] = useState('volcengine');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [showApiKeyInput, setShowApiKeyInput] = useState(false);
  const [editingApiKey, setEditingApiKey] = useState('');
  const apiKeyInputRef = useRef(null);
  const [detectedLocals, setDetectedLocals] = useState([]);
  const [customProviders, setCustomProviders] = useState([]);
  const [editingCustom, setEditingCustom] = useState(null);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const modelBtnRef = useRef(null);
  const [useCurrent, setUseCurrent] = useState(false);
  const [faviconUrl, setFaviconUrl] = useState('');
  const [showTooltip, setShowTooltip] = useState(null);
  const [currentImage, setCurrentImage] = useState(null);
  const [currentDocument, setCurrentDocument] = useState(null);
  const [documentProcessing, setDocumentProcessing] = useState(false);
  const [summaryText, setSummaryText] = useState('');
  const uploadInputRef = useRef(null);
  const [showCommentsPanel, setShowCommentsPanel] = useState(false);
  const [commentsData, setCommentsData] = useState(null);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState(null);
  const [expandProgress, setExpandProgress] = useState(null);
  const [hasMoreReplies, setHasMoreReplies] = useState(false);
  const [showCommentSettings, setShowCommentSettings] = useState(false);
  const [commentConfig, setCommentConfig] = useState(() => ({
    expandReplies: localStorage.getItem('ai-chat-expand-replies') === 'true',
    priority: localStorage.getItem('ai-chat-priority') || 'rounds',
    roundsValue: parseInt(localStorage.getItem('ai-chat-rounds-value') || '15'),
    commentsValue: parseInt(localStorage.getItem('ai-chat-comments-value') || '200'),
    timeoutValue: parseInt(localStorage.getItem('ai-chat-timeout-value') || '15000'),
  }));
  const configRef = useRef(commentConfig);
  useEffect(() => { configRef.current = commentConfig }, [commentConfig]);
  const sleep = (ms) => new Promise(r => setTimeout(r, ms))
  const textareaRef = useRef(null);

  useEffect(() => {
    if (useCurrent) {
      const link = document.querySelector('link[rel~="icon"]') || document.querySelector('link[rel~="shortcut icon"]');
      if (link && link.href) setFaviconUrl(link.href);
      else setFaviconUrl(`https://www.google.com/s2/favicons?domain=${window.location.hostname}&sz=32`);
    }
  }, [useCurrent]);

  useEffect(() => { setTimeout(() => textareaRef.current?.focus(), 400); }, []);
  useEffect(() => {
    const savedProvider = localStorage.getItem('ai-chat-provider') || 'volcengine';
    setProvider(savedProvider);
    const p = PROVIDERS.find(x => x.id === savedProvider) || PROVIDERS[0];
    setApiKey(localStorage.getItem(`ai-chat-api-key-${savedProvider}`) || '');
    const savedModel = localStorage.getItem('ai-chat-model');
    setModel(p.models.find(m => m.value === savedModel) ? savedModel : (p.models[0]?.value || ''));
  }, []);

  useEffect(() => {
    detectLocalProviders().then(setDetectedLocals);
    try { setCustomProviders(JSON.parse(localStorage.getItem('ai-chat-custom-providers') || '[]')); } catch {}
  }, []);

  const combinedProviders = useMemo(() => [...PROVIDERS, ...detectedLocals, ...customProviders.map(p => ({ ...p, isCustom: true }))], [detectedLocals, customProviders]);
  const currentProvider = useMemo(() => combinedProviders.find(p => p.id === provider) || PROVIDERS[0], [provider, combinedProviders]);

  useEffect(() => {
    const handleClick = (e) => { if (modelBtnRef.current && !e.composedPath().includes(modelBtnRef.current)) setModelMenuOpen(false); }
    document.addEventListener('mousedown', handleClick); return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  useEffect(() => {
    if (injectHighlightStyleToSidebar()) return;
    const observer = new MutationObserver(() => { if (injectHighlightStyleToSidebar()) observer.disconnect(); });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  const messagesEndRef = useRef(null);
  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  useEffect(() => {
    const handleChunk = (request) => {
      if (request.action === 'apiChunk') {
        const { content, done, error } = request.data;
        if (error) {
          setMessages(prev => {
            const last = prev[prev.length - 1];
            if (last?.type === 'assistant') { const next = [...prev]; next[next.length - 1] = { ...last, content: last.content + `\n\nError: ${error}` }; return next; }
            return [...prev, { type: 'assistant', content: `Error: ${error}` }];
          });
          setIsLoading(false); return;
        }
        if (done) {
          setMessages(prev => {
            const last = prev[prev.length - 1];
            if (last?.type === 'assistant' && last.intent === 'comment-analysis' && last.content.trim() === '<think>正在分析评论...</think>') {
              const next = [...prev];
              next[next.length - 1] = { ...last, content: '模型没有返回分析内容，请减少评论数量或换一个模型重试。' };
              return next;
            }
            return prev;
          });
          setIsLoading(false);
          return;
        }
        if (content) {
          setMessages(prev => {
            const last = prev[prev.length - 1];
            if (last?.type === 'assistant') {
              const next = [...prev];
              const isAnalysisPlaceholder = last.intent === 'comment-analysis' && last.content.trim() === '<think>正在分析评论...</think>';
              next[next.length - 1] = { ...last, content: isAnalysisPlaceholder ? content : last.content + content };
              return next;
            }
            return [...prev, { type: 'assistant', content }];
          });
        }
      }
    };
    chrome.runtime.onMessage.addListener(handleChunk); return () => chrome.runtime.onMessage.removeListener(handleChunk);
  }, []);

  const handleFileUpload = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    if (SUPPORTED_IMAGE_TYPES.includes(file.type)) {
      if (file.size > IMAGE_MAX_SIZE) { alert('图片不能超过5MB'); return; }
      const reader = new FileReader(); reader.onload = (ev) => { setCurrentImage(ev.target.result); setCurrentDocument(null); }; reader.readAsDataURL(file);
    } else if (SUPPORTED_DOCUMENT_TYPES.includes(file.type)) {
      if (file.size > DOCUMENT_MAX_SIZE) { alert('文档不能超过10MB'); return; }
      setDocumentProcessing(true);
      try {
        let content = '';
        if (file.type.includes('word')) content = (await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value;
        else if (file.type.includes('sheet') || file.type.includes('excel')) {
          const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
          wb.SheetNames.forEach(n => { content += `\nSheet: ${n}\n${XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1 }).map(r => r.join('\t')).join('\n')}`; });
        } else if (file.type === 'text/plain') content = await file.text();
        setCurrentDocument({ name: file.name, content: content.trim(), size: file.size }); setCurrentImage(null);
      } catch (err) { alert('解析失败'); } finally { setDocumentProcessing(false); }
    } else alert('不支持的格式');
  };

  const runExpandLoop = async (initialRound = 0) => {
    let round = initialRound; let totalClicks = 0;
    while (true) {
      const cfg = configRef.current; if (!cfg.expandReplies) break;
      if (round >= Math.min(cfg.roundsValue, 100)) break;
      round += 1; setExpandProgress({ running: true, round, totalRounds: cfg.roundsValue, clicks: totalClicks });
      const result = await expandComments({ priority: cfg.priority, roundsValue: 1, commentsValue: cfg.commentsValue, timeoutValue: cfg.timeoutValue });
      if (!result) break; totalClicks += result.clicks;
      if (result.comments) setCommentsData(prev => prev ? { ...prev, comments: result.comments } : prev);
      if (result.stopped === 'no_more' || result.stopped === 'max_comments' || result.clicks === 0) break;
      await sleep(300);
    }
    setExpandProgress({ running: false, round, totalRounds: 0, clicks: totalClicks });
    setHasMoreReplies(configRef.current.expandReplies && hasMoreExpandButtons());
  }

  const handleFetchComments = async () => {
    const platform = detectPlatform(); if (!platform) { setCommentsError('仅支持抖音和B站'); setShowCommentsPanel(true); return; }
    setShowCommentsPanel(true); setCommentsLoading(true); setCommentsError(null); setCommentsData(null); setExpandProgress(null); setHasMoreReplies(false);
    try { const res = await fetchComments(); setCommentsData(res); setCommentsLoading(false); if (platform === 'douyin') await runExpandLoop(); } catch (err) { setCommentsError('抓取失败'); setCommentsLoading(false); }
  };

  const handleSummarizeComments = async () => {
    if (!commentsData?.comments.length) return; setShowCommentsPanel(false); setIsLoading(true);
    const label = commentsData.platform === 'douyin' ? '抖音' : 'B站';
    setMessages(prev => [...prev, { type: 'user', content: `分析 ${label} 评论` }, { type: 'assistant', content: '<think>正在分析评论...</think>', intent: 'comment-analysis' }]);
    const uniqueComments = [...new Map(commentsData.comments
      .map(c => String(c.comment || '').trim())
      .filter(Boolean)
      .map(text => [text.replace(/\s+/g, ' ').toLowerCase(), text])
    ).values()];
    const prompt = `${COMMENT_ANALYSIS_SCHEMA_PROMPT}\n\n评论总数：${commentsData.comments.length}\n去重后评论数：${uniqueComments.length}\n请基于去重后评论统计观点人数。\n\n评论数据：\n${uniqueComments.map((comment, index) => `${index + 1}. ${comment}`).join('\n')}`;
    try {
      await callAPI(prompt);
    } catch (err) { setMessages(prev => [...prev, { type: 'assistant', content: err.message }]); setIsLoading(false); }
  };

  const handleSummarizePage = async () => {
    setIsLoading(true);
    const historyForAPI = [...messages];
    setMessages(prev => [...prev, { type: 'user', content: '✨ 总结当前网页' }, { type: 'assistant', content: '<think>正在阅读并总结网页内容...</think>' }]);
    try {
      const pageContent = await (async () => { try { const el = document.querySelector('main') || document.body; return el.innerText.slice(0, 3000); } catch { return ''; } })();
      const prompt = `网页内容: ${pageContent}\n\n请简洁明了地总结这个网页的核心内容，列出 3-5 个关键点。`;
      await callAPI(prompt, null, null, historyForAPI);
      setMessages(prev => { 
        const next = [...prev]; 
        if (next[next.length - 1].content.includes('正在阅读')) next[next.length - 1] = { type: 'assistant', content: '' }; 
        return next; 
      });
    } catch (err) { 
      setMessages(prev => [...prev, { type: 'assistant', content: err.message }]); 
      setIsLoading(false); 
    }
  };

  const abortAPI = () => { chrome.runtime.sendMessage({ action: 'abortAPI' }); setIsLoading(false); };
  const estimateTokens = (text) => Math.ceil((text || '').length / 4);

  const callAPI = async (message, img = null, summary = '', recentMessages = []) => {
    const p = combinedProviders.find(x => x.id === provider); if (!apiKey && !p?.isLocal) throw new Error('请设置 API Key');
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ action: 'callAPI', data: { baseUrl: p.baseUrl, apiKey, model, message, image: img, summary, historyMessages: recentMessages } }, (res) => {
        if (res?.success) resolve(true); else reject(new Error(res?.error || '失败'));
      });
    });
  };

  const compressMessages = (msgs) => {
    const p = combinedProviders.find(x => x.id === provider);
    if (!apiKey && !p?.isLocal) return Promise.reject(new Error('请设置 API Key'));
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ action: 'compressMessages', data: { baseUrl: p.baseUrl, apiKey, model, messages: msgs } }, (res) => {
        if (res?.success) resolve(res.summary); else reject(new Error(res?.error || '压缩失败'));
      });
    });
  };

  const sendMessage = async () => {
    if ((!inputValue.trim() && !currentImage && !currentDocument) || isLoading) return; setIsLoading(true);
    const msg = inputValue.trim() || (currentImage ? '分析图片' : `分析文档: ${currentDocument?.name}`);
    setInputValue('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    let prompt = msg; if (currentDocument) prompt = `内容: ${currentDocument.content}\n\n问题: ${msg}`;
    if (useCurrent) prompt = `网页内容: ${await (async () => { try { const el = document.querySelector('main') || document.body; return el.innerText.slice(0, 3000); } catch { return ''; } })()}\n\n问题: ${prompt}`;
    
    setMessages(prev => [...prev, { type: 'user', content: msg, image: currentImage, document: currentDocument }]);
    try {
      await callAPI(prompt, currentImage, summaryText, messages.slice(-10));
      setCurrentImage(null); setCurrentDocument(null);
    } catch (err) { setMessages(prev => [...prev, { type: 'assistant', content: err.message }]); setIsLoading(false); }
  };

  const [isOptimizing, setIsOptimizing] = useState(false);
  const [showOptimizer, setShowOptimizer] = useState(false);
  const [optimizerInput, setOptimizerInput] = useState('');
  const [optimizerOutput, setOptimizerOutput] = useState('');
  const [optimizerHistory, setOptimizerHistory] = useState([]);
  const [copySuccess, setCopySuccess] = useState(false);
  const optimizerOutputRef = useRef('');

  useEffect(() => {
    const handleOptimizeChunk = (request) => {
      if (request.action === 'optimizeChunk') {
        const { content, done, error } = request.data
        if (error) { setOptimizerOutput(prev => prev + `\n\nError: ${error}`); setIsOptimizing(false); return; }
        if (done) {
          setIsOptimizing(false);
          setOptimizerHistory(h => {
            const current = optimizerOutputRef.current;
            if (current && (h.length === 0 || h[h.length - 1] !== current)) return [...h, current];
            return h;
          });
          return;
        }
        if (content) {
          setOptimizerOutput(prev => {
            const next = prev + content;
            optimizerOutputRef.current = next;
            return next;
          });
        }
      }
    }
    chrome.runtime.onMessage.addListener(handleOptimizeChunk)
    return () => chrome.runtime.onMessage.removeListener(handleOptimizeChunk)
  }, []);

  const handleOptimizePrompt = async (input = null) => {
    const textToOptimize = input || optimizerInput;
    if (!textToOptimize.trim() || isOptimizing) return;
    setIsOptimizing(true); setOptimizerOutput(''); optimizerOutputRef.current = '';
    const p = combinedProviders.find(x => x.id === provider);
    chrome.runtime.sendMessage({ action: 'optimizePromptAPI', data: { baseUrl: p.baseUrl, apiKey, model, message: textToOptimize } }, (res) => {
      if (!res?.success) { setOptimizerOutput(`优化启动失败: ${res?.error || '未知错误'}`); setIsOptimizing(false); }
    });
  };

  const handleChangeProvider = (id) => {
    setProvider(id); localStorage.setItem('ai-chat-provider', id); setProviderMenuOpen(false);
    const p = combinedProviders.find(x => x.id === id);
    setApiKey(localStorage.getItem(`ai-chat-api-key-${id}`) || '');
    setModel(p.models[0]?.value || '');
  };

  return (
    <div className="ai-chat-sidebar-root" ref={sidebarRef} style={styles.chatSidebar}>
      <div style={styles.chatHeader}>
        <div style={styles.headerBrand}>
          <AppLogo style={styles.headerLogo} />
          <h3 style={styles.headerTitle}>Mei Comment AI</h3>
        </div>
        <button style={styles.closeBtn} onClick={() => window.removeSidebar?.()}>×</button>
      </div>
      
      <div style={styles.chatMessages} className="chat-messages">
        {messages.length === 0 && (
          <div style={styles.welcomeMessage}>
            <p>👋 Hello!</p>
            {!apiKey && !currentProvider?.isLocal && <button onClick={() => setShowApiKeyInput(true)} style={{ marginTop: 12, padding: '8px 16px', background: '#6366f1', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer' }}>配置 API Key</button>}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.type === 'user' ? 'mei-user-message' : undefined} style={{...styles.message, ...(m.type === 'user' ? styles.messageUser : styles.messageAssistant)}}>
            <div style={{...styles.messageContent, ...(m.type === 'user' ? styles.messageContentUser : styles.messageContentAssistant)}}>{renderMessageContent(m)}</div>
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } } @keyframes blink { 50% { opacity: 0; } } @keyframes typing-bounce { to { opacity: 0.3; transform: translateY(-6px); } }`}</style>

      <div style={styles.chatInputContainer}>
        <div style={styles.inputActionsRow}>
          <button className="toolbar-icon-btn" style={styles.iconBtn} onClick={() => uploadInputRef.current?.click()} onMouseEnter={() => setShowTooltip('up')} onMouseLeave={() => setShowTooltip(null)}><svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg></button>
          <input type="file" ref={uploadInputRef} style={{display: 'none'}} onChange={handleFileUpload} />
          <button className="toolbar-icon-btn" style={{ ...styles.iconBtn, ...(useCurrent ? styles.iconBtnActive : {}) }} onClick={() => setUseCurrent(!useCurrent)}><svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 9h6M9 13h6M9 17h2"/></svg></button>
          <button className="toolbar-icon-btn" style={styles.iconBtn} onClick={() => setShowOptimizer(true)} onMouseEnter={() => setShowTooltip('magic')} onMouseLeave={() => setShowTooltip(null)}>
            <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
              <path d="M6 16l-3 3"/>
              <path d="M11 13l-4 4"/>
            </svg>
          </button>
          {showTooltip === 'magic' && <div style={styles.tooltip}>优化提示词</div>}
          <button className="toolbar-icon-btn" style={styles.iconBtn} onClick={() => setShowApiKeyInput(true)}><svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="11" width="18" height="10" rx="2"/><circle cx="12" cy="16" r="1"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></button>
          <button className="toolbar-icon-btn" style={styles.iconBtn} onClick={handleFetchComments}><svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><line x1="8" y1="9" x2="16" y2="9"/><line x1="12" y1="13" x2="16" y2="13"/></svg></button>
          <div style={{position: 'relative'}} ref={modelBtnRef}>
            <button style={styles.modelSelectBtn} onClick={() => setModelMenuOpen(!modelMenuOpen)}>{currentProvider.icon} {currentProvider.models.find(m => m.value === model)?.label || '模型'}</button>
            {modelMenuOpen && (
              <div style={{ ...styles.modelMenu, bottom: '110%', marginBottom: 4 }}>
                {combinedProviders.map(p => <div key={p.id} style={{...styles.modelMenuItem, background: provider === p.id ? '#f1f5f9' : 'none'}} onClick={() => handleChangeProvider(p.id)}>{p.icon} {p.name}</div>)}
                <div style={{height: 1, background: '#e5e7eb', margin: '4px 0'}} />
                {currentProvider.models.map(m => <div key={m.value} style={{...styles.modelMenuItem, background: model === m.value ? '#f1f5f9' : 'none'}} onClick={() => { setModel(m.value); localStorage.setItem('ai-chat-model', m.value); setModelMenuOpen(false); }}>{m.icon} {m.label}</div>)}
              </div>
            )}
          </div>
        </div>

        {showApiKeyInput && (
          <div style={{ padding: '12px', background: '#f8f9fa', border: '1px solid #e5e7eb', borderRadius: '12px', marginBottom: '8px' }}>
            <div style={{display: 'flex', gap: 6}}>
              <input ref={apiKeyInputRef} type="password" value={editingApiKey} onChange={e => setEditingApiKey(e.target.value)} style={{ flex: 1, padding: '8px', border: '1px solid #d0d0d0', borderRadius: 8 }} placeholder="输入 API Key..." />
              <button onClick={() => { setApiKey(editingApiKey); localStorage.setItem(`ai-chat-api-key-${provider}`, editingApiKey); setShowApiKeyInput(false); }} style={{ padding: '8px 14px', background: '#6366f1', color: '#fff', border: 'none', borderRadius: 8 }}>保存</button>
              <button onClick={() => setShowApiKeyInput(false)} style={{ padding: '8px 10px', background: '#f1f3f7', border: 'none', borderRadius: 8 }}>取消</button>
            </div>
          </div>
        )}

        <div style={styles.inputWrapper}>
          {(useCurrent || currentImage || currentDocument) && (
            <div style={styles.contextTray}>
              {useCurrent && (
                <div style={{...styles.contextCard, ...styles.contextCardWeb}}>
                  {faviconUrl ? <img src={faviconUrl} style={{ width: 14, height: 14, borderRadius: 2 }} alt="" /> : "🌐"} 当前网页 
                  <button onClick={handleSummarizePage} style={{ background: 'rgba(99, 102, 241, 0.1)', border: 'none', color: '#4f46e5', fontSize: '10px', padding: '2px 6px', borderRadius: '4px', cursor: 'pointer', marginLeft: '4px', fontWeight: 700 }}>✨ 总结</button>
                  <button onClick={() => setUseCurrent(false)} style={styles.contextCardRemove}>×</button>
                </div>
              )}
              {currentImage && <div style={styles.contextCard}><img src={currentImage} style={styles.imageThumbnail} alt="T" /> 图片 <button onClick={() => setCurrentImage(null)} style={styles.contextCardRemove}>×</button></div>}
              {currentDocument && <div style={styles.contextCard}>📄 {currentDocument.name.slice(0, 10)}... <button onClick={() => setCurrentDocument(null)} style={styles.contextCardRemove}>×</button></div>}
            </div>
          )}
          <div style={styles.inputRow}>
            <textarea ref={textareaRef} value={inputValue} onFocus={() => setIsInputFocused(true)} onBlur={() => setIsInputFocused(false)} onChange={e => setInputValue(e.target.value)} onKeyPress={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } }} placeholder={(!apiKey && !currentProvider?.isLocal) ? '请先配置 API Key...' : '输入问题...'} disabled={(!apiKey && !currentProvider?.isLocal) || isLoading} style={{...styles.textarea, ...(isInputFocused ? styles.textareaFocused : {}), borderTop: (useCurrent || currentImage || currentDocument) ? 'none' : undefined, borderTopLeftRadius: (useCurrent || currentImage || currentDocument) ? '0' : '12px', borderTopRightRadius: (useCurrent || currentImage || currentDocument) ? '0' : '12px'}} />
            <button onClick={isLoading ? abortAPI : sendMessage} style={styles.sendBtnFloating}>
              <svg viewBox="0 0 1024 1024" width="20" height="20" fill={!isLoading && (inputValue.trim() || currentImage || currentDocument) ? MAIN_COLOR_HIGHLIGHT : '#b3b8e0'}><path d="M865.28 202.5472c-17.1008-15.2576-41.0624-19.6608-62.5664-11.5712L177.7664 427.1104c-23.2448 8.8064-38.5024 29.696-39.6288 54.5792-1.1264 24.8832 11.9808 47.104 34.4064 58.0608l97.5872 47.7184c4.5056 2.2528 8.0896 6.0416 9.9328 10.6496l65.4336 161.1776c7.7824 19.1488 24.4736 32.9728 44.7488 37.0688 20.2752 4.096 41.0624-2.1504 55.6032-16.7936l36.352-36.352c6.4512-6.4512 16.5888-7.8848 24.576-3.3792l156.5696 88.8832c9.4208 5.3248 19.8656 8.0896 30.3104 8.0896 8.192 0 16.4864-1.6384 24.2688-5.0176 17.8176-7.68 30.72-22.8352 35.4304-41.6768l130.7648-527.1552c5.5296-22.016-1.7408-45.2608-18.8416-60.416z"/></svg>
            </button>
          </div>
        </div>
      </div>

      {showOptimizer && (
        <div className="optimizer-overlay" onClick={() => !isOptimizing && setShowOptimizer(false)}>
          <div className="optimizer-modal" onClick={e => e.stopPropagation()}>
            <button className="optimizer-close-btn" onClick={() => setShowOptimizer(false)}>×</button>
            <div className="optimizer-body">
              <div style={{display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 15, color: '#4f46e5', marginBottom: 4}}><span>🪄 Prompt 实验室</span></div>
              
              <div className="optimizer-section">
                <div className="optimizer-section-label">原始想法</div>
                <textarea className="optimizer-textarea" placeholder="输入您粗糙的想法..." value={optimizerInput} onChange={e => setOptimizerInput(e.target.value)} disabled={isOptimizing} />
              </div>

              {!optimizerOutput && !isOptimizing && (
                <button className="btn-primary" onClick={() => handleOptimizePrompt()} disabled={!optimizerInput.trim()}>开始优化提示词</button>
              )}

              {(optimizerOutput || isOptimizing) && (
                <div className="optimizer-section" style={{flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0}}>
                  <div className="optimizer-section-label">优化结果（可编辑）</div>
                  <div className="optimizer-result-container" style={{flex: 1, display: 'flex', flexDirection: 'column', gap: 12}}>
                    <textarea 
                      className="optimizer-textarea" 
                      style={{minHeight: 140, flex: 1, background: '#fff', boxShadow: 'none', border: '1px solid #eef2ff'}} 
                      value={optimizerOutput} 
                      onChange={e => setOptimizerOutput(e.target.value)} 
                      disabled={isOptimizing} 
                    />
                    <div style={{display: 'flex', gap: 10}}>
                      <button 
                        className="btn-secondary" 
                        style={{flex: 1, height: '40px', fontWeight: 700}} 
                        onClick={() => handleOptimizePrompt(optimizerOutput)} 
                        disabled={isOptimizing || !optimizerOutput.trim()}
                      >
                        {isOptimizing ? '🔄 优化中...' : '🔄 重新优化'}
                      </button>
                      <button 
                        className="optimizer-copy-btn" 
                        style={{width: 40, height: 40}} 
                        onClick={async () => { 
                          try { 
                            await navigator.clipboard.writeText(optimizerOutput); 
                            setCopySuccess(true); 
                            setTimeout(() => setCopySuccess(false), 2000); 
                          } catch {} 
                        }}
                      >
                        {copySuccess ? (
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                        ) : (
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
                          </svg>
                        )}
                      </button>
                    </div>

                    {optimizerHistory.length > 1 && (
                      <>
                        <div className="optimizer-section-label" style={{marginTop: 8}}>历史版本</div>
                        <div style={{maxHeight: 160, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, padding: '4px 2px'}}>
                          {optimizerHistory.map((v, i) => (
                            <div 
                              key={i} 
                              className={`optimizer-history-card ${v === optimizerOutput ? 'active' : ''}`}
                              onClick={() => { if (!isOptimizing) setOptimizerOutput(v); }}
                            >
                              <div className="optimizer-history-label">
                                <span># 版本 {i + 1}</span>
                                {v === optimizerOutput && <span style={{marginLeft: 'auto', fontSize: '10px', background: '#6366f1', color: '#fff', padding: '1px 8px', borderRadius: '10px'}}>当前</span>}
                              </div>
                              <div className="optimizer-history-preview">{v}</div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
            <div className="optimizer-footer">
              <button className="btn-secondary" onClick={() => { setShowOptimizer(false); setOptimizerInput(''); setOptimizerOutput(''); setOptimizerHistory([]); }}>取消</button>
              <button className="btn-primary" disabled={!optimizerOutput || isOptimizing} onClick={() => { setInputValue(optimizerOutput); setShowOptimizer(false); setOptimizerInput(''); setOptimizerOutput(''); setOptimizerHistory([]); }}>应用到输入框</button>
            </div>
          </div>
        </div>
      )}

      {showCommentsPanel && (
        <div style={{ position: 'absolute', top: '64px', left: 0, right: 0, bottom: 0, background: '#fff', zIndex: 100, display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderBottom: '1px solid #e5e7eb', background: '#f8fafc' }}>
            <button onClick={() => setShowCommentsPanel(false)} style={{background: 'none', border: 'none', cursor: 'pointer', color: '#6366f1', fontWeight: 600}}>返回</button>
            <div style={{fontWeight: 700, fontSize: 13}}>评论分析</div>
            {commentsData && !commentsLoading && <button onClick={handleSummarizeComments} style={{ padding: '4px 12px', background: '#6366f1', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' }}>AI 总结</button>}
          </div>
          <div style={{flex: 1, overflowY: 'auto', padding: '12px'}}>
            {showCommentSettings && (
              <div className="comment-settings-panel">
                <div className="comment-settings-section">
                  <div className="comment-settings-header" onClick={() => saveCommentConfig('expandReplies', !commentConfig.expandReplies)}>
                    <input type="checkbox" checked={commentConfig.expandReplies} onChange={() => {}} />
                    <span className="comment-settings-label">展开回复</span>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{color: '#9ca3af', transform: commentConfig.expandReplies ? 'rotate(0deg)' : 'rotate(-90deg)', transition: 'transform 0.2s'}}><polyline points="6 9 12 15 18 9"/></svg>
                  </div>
                  {commentConfig.expandReplies && (
                    <div className="comment-settings-body">
                      <div className="comment-settings-field">
                        <span className="comment-settings-field-label">优先级</span>
                        <select className="comment-settings-select" value={commentConfig.priority} onChange={e => saveCommentConfig('priority', e.target.value)}>
                          <option value="rounds">轮次优先</option>
                          <option value="time">时间优先</option>
                          <option value="comments">评论数优先</option>
                        </select>
                      </div>
                      <div className="comment-settings-field">
                        <span className="comment-settings-field-label">轮次</span>
                        <input className="comment-settings-input" type="number" min={1} max={100} value={commentConfig.roundsValue} onChange={e => saveCommentConfig('roundsValue', parseInt(e.target.value) || 15)} />
                      </div>
                      <div className="comment-settings-field">
                        <span className="comment-settings-field-label">评论数</span>
                        <input className="comment-settings-input" type="number" min={1} value={commentConfig.commentsValue} onChange={e => saveCommentConfig('commentsValue', parseInt(e.target.value) || 200)} />
                      </div>
                      <div className="comment-settings-field">
                        <span className="comment-settings-field-label">超时</span>
                        <input className="comment-settings-input" type="number" min={1000} step={1000} value={commentConfig.timeoutValue} onChange={e => saveCommentConfig('timeoutValue', parseInt(e.target.value) || 15000)} />
                        <span style={{fontSize: 11, color: '#9ca3af'}}>ms</span>
                      </div>
                    </div>
                  )}
                </div>
                <div className="comment-settings-buttons">
                  <button className="comment-settings-btn-secondary" onClick={() => setShowCommentSettings(false)}>保存</button>
                  <button className="comment-settings-btn-primary" onClick={() => { setShowCommentSettings(false); handleFetchComments(); }}>保存并重新抓取</button>
                </div>
              </div>
            )}
            {!showCommentSettings && commentsLoading && <div style={{textAlign: 'center', padding: '40px', color: '#888'}}>正在抓取最新评论...</div>}
            {!showCommentSettings && commentsError && <div style={{textAlign: 'center', padding: '40px', color: '#ef4444'}}>{commentsError}</div>}
            {!showCommentSettings && expandProgress?.running && (
              <div style={{padding: '12px', marginBottom: 8, background: '#eef2ff', borderRadius: 8, border: '1px solid #c7d2fe'}}>
                <div style={{fontSize: 12, color: '#4f46e5', fontWeight: 600, marginBottom: 4}}>
                  正在展开回复... 第 {expandProgress.round}/{expandProgress.totalRounds} 轮 (已点击 {expandProgress.clicks} 次)
                </div>
                <div style={{height: 4, background: '#c7d2fe', borderRadius: 2, overflow: 'hidden'}}>
                  <div style={{width: `${Math.min(100, (expandProgress.round / Math.max(expandProgress.totalRounds, 1)) * 100)}%`, height: '100%', background: '#6366f1', borderRadius: 2, transition: 'width 0.3s'}} />
                </div>
              </div>
            )}
            {!showCommentSettings && !commentsLoading && commentsData && (
              <>
                <div style={{display: 'flex', justifyContent: 'flex-end', marginBottom: 8}}><button onClick={() => setShowCommentSettings(true)} style={{fontSize: 11, background: 'none', border: 'none', color: '#888', cursor: 'pointer'}}>⚙️ 抓取设置</button></div>
                {commentsData.comments.map((c, i) => (
                  <div key={i} style={{marginBottom: 12, padding: 12, background: '#f8f9fa', borderRadius: 12, border: '1px solid #eee'}}>
                    <div style={{fontWeight: 700, fontSize: 12, marginBottom: 4, color: '#4f46e5'}}>{c.user}</div>
                    <div style={{fontSize: 13, color: '#374151', lineHeight: 1.5}}>{c.comment}</div>
                    {c.replies?.length > 0 && (
                      <div className="comment-replies">
                        {c.replies.map((r, ri) => (
                          <div key={ri} style={{marginBottom: 4, fontSize: 12, color: '#475569', lineHeight: 1.5}}>
                            <span style={{fontWeight: 600, color: '#6366f1'}}>{r.user}</span>: {r.comment}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                {hasMoreReplies && !expandProgress?.running && (
                  <div style={{textAlign: 'center', marginTop: 12}}>
                    <button onClick={() => runExpandLoop()} style={{padding: '8px 20px', background: '#eef2ff', color: '#4f46e5', border: '1px solid #c7d2fe', borderRadius: 8, cursor: 'pointer', fontWeight: 600}}>继续展开更多回复</button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default ChatSidebar
