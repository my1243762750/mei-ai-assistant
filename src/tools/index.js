import { getDouyinComments, expandAllReplies, hasMoreExpandButtons, sleep, ensureCommentPanelOpen } from './douyin.js'
import { getBilibiliVisibleCommentsWithReplies } from './bilibili.js'
import { getPageContext } from '../parser/index.js'

export function detectPlatform() {
  const hostname = window.location.hostname
  if (hostname.includes('douyin.com')) return 'douyin'
  if (hostname.includes('bilibili.com')) return 'bilibili'
  return null
}

export { getPageContext }

export async function fetchComments() {
  const platform = detectPlatform()
  if (!platform) throw new Error('当前页面不支持评论抓取')

  if (platform === 'douyin') {
    await ensureCommentPanelOpen()
    // 等待评论项实际渲染完成
    const maxWait = 5000;
    const start = Date.now();
    while (Date.now() - start < maxWait) {
      if (document.querySelector('[data-e2e="comment-item"]')) break;
      await sleep(200);
    }
    const comments = getDouyinComments()
    return { platform, comments }
  }

  if (platform === 'bilibili') {
    return { platform, comments: getBilibiliVisibleCommentsWithReplies() }
  }
}

export async function expandComments(options = {}) {
  const platform = detectPlatform()
  if (platform !== 'douyin') return null

  const result = await expandAllReplies(options)
  const comments = getDouyinComments()
  return {
    clicks: result.clicks,
    stopped: result.stopped,
    comments,
  }
}

export { hasMoreExpandButtons, getDouyinComments }
