/**
 * 通用网页内容提取器（简化版 Readability）
 * @returns {string} - 提取的正文内容
 */
export const extractDefaultContent = () => {
  // 复制一份 body，避免干扰原页面
  const bodyClone = document.body.cloneNode(true);

  // 1. 移除绝对无关的元素
  const unwantedSelectors = [
    'script', 'style', 'noscript', 'iframe', 'canvas', 'svg', 
    'nav', 'footer', 'header', 'aside', '.sidebar', '#sidebar',
    '.ads', '.ad-container', '.footer-wrap', '.nav-wrap'
  ];
  
  unwantedSelectors.forEach(selector => {
    bodyClone.querySelectorAll(selector).forEach(el => el.remove());
  });

  // 2. 尝试寻找文章主容器（启发式）
  const articleSelectors = ['article', '.article', '.post', '.main-content', '#main-content', '.entry-content'];
  let mainContent = null;
  
  for (const selector of articleSelectors) {
    const element = bodyClone.querySelector(selector);
    if (element && element.innerText.length > 500) {
      mainContent = element;
      break;
    }
  }

  // 3. 如果没找到，退而求其次使用 body (但要经过清洗)
  if (!mainContent) {
    mainContent = bodyClone;
  }

  // 4. 清洗文本：移除多余换行和空白
  const text = mainContent.innerText
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0)
    .join('\n');

  return text;
};
