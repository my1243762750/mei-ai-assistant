/**
 * 智能截断文本，尽量保持句子完整性
 * @param {string} text - 要截断的文本
 * @param {number} maxLength - 最大字符长度
 * @returns {string} - 截断后的文本
 */
export const truncateContent = (text, maxLength) => {
  if (!text || text.length <= maxLength) return text;

  const truncated = text.substring(0, maxLength);
  
  // 尝试在最后一个句号、感叹号或问号处截断（针对中文和英文）
  const lastSentenceEnd = Math.max(
    truncated.lastIndexOf('。'),
    truncated.lastIndexOf('！'),
    truncated.lastIndexOf('？'),
    truncated.lastIndexOf('. '),
    truncated.lastIndexOf('! '),
    truncated.lastIndexOf('? ')
  );

  // 如果找到句子边界且距离截断位置不太远（比如在最后 20% 内），则从那里截断
  if (lastSentenceEnd > maxLength * 0.8) {
    return text.substring(0, lastSentenceEnd + 1) + '...';
  }

  // 否则尝试在换行符处截断
  const lastNewline = truncated.lastIndexOf('\n');
  if (lastNewline > maxLength * 0.8) {
    return text.substring(0, lastNewline).trim() + '\n...';
  }

  // 最后退而求其次，在空格处截断
  const lastSpace = truncated.lastIndexOf(' ');
  if (lastSpace > maxLength * 0.8) {
    return text.substring(0, lastSpace) + '...';
  }

  // 最坏情况：直接截断
  return truncated + '...';
};
