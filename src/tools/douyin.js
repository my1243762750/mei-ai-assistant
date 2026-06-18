const normalize = (str) => {
  return String(str || "")
    .replace(/\u200b/g, "")
    .replace(/\s+/g, " ")
    .trim();
};

const cleanText = (el) => {
  if (!el) return "";
  const clone = el.cloneNode(true);
  clone.querySelectorAll("svg").forEach(svg => svg.remove());
  clone.querySelectorAll("img").forEach(img => {
    img.replaceWith(img.alt || "");
  });
  return normalize(clone.textContent);
};

const getDirectChild = (parent, node) => {
  while (node && node.parentElement !== parent) {
    node = node.parentElement;
  }
  return node;
};

const getUser = (item) => {
  const userEl = item.querySelector('[data-click-from="title"]');
  return cleanText(userEl);
};

const getComment = (item) => {
  const userEl = item.querySelector('[data-click-from="title"]');
  if (!userEl) return "";

  // 方案1: 通过 info-wrap 的 nextSibling 取评论正文（不依赖硬编码索引）
  const infoWrap = userEl.closest('[class*="comment-item-info-wrap"]');
  if (infoWrap?.nextElementSibling) {
    const text = cleanText(infoWrap.nextElementSibling);
    if (text) return text;
  }

  // 方案2: 回退到原始索引方式
  const contentCol = getDirectChild(item, userEl);
  if (!contentCol?.children[0]?.children[1]) return "";
  return cleanText(contentCol.children[0].children[1]);
};

const parseItem = (item) => ({
  user: getUser(item),
  comment: getComment(item)
});

export async function ensureCommentPanelOpen() {
  const list = document.querySelector('[data-e2e="comment-list"]');
  if (list) return true;

  const btn = document.querySelector('[data-e2e="feed-comment-icon"]');
  if (btn) {
    btn.scrollIntoView({ block: "center" });
    await sleep(100);
    btn.click();
    await sleep(300);
  }

  // 轮询等待评论列表或 tab 出现
  // 兼容两种情况：1) feed-comment-icon 触发面板  2) 页面直渲染但评论异步加载
  const maxWait = 8000;
  const start = Date.now();

  while (Date.now() - start < maxWait) {
    if (document.querySelector('[data-e2e="comment-list"]')) return true;

    const tabs = document.querySelectorAll('[role="tab"]');
    const commentTab = [...tabs].find(t => t.textContent.includes('评论'));

    if (commentTab) {
      const isSelected = commentTab.getAttribute('aria-selected') === 'true';
      if (!isSelected) {
        commentTab.click();
        await sleep(500);
      }
    }

    await sleep(300);
  }

  return !!document.querySelector('[data-e2e="comment-list"]');
}

export function getDouyinComments(TARGET_USER = "") {
  const list = document.querySelector('[data-e2e="comment-list"]');
  if (!list) {
    console.error("没有找到评论列表");
    return [];
  }

  const result = [...list.children]
    .map(block => {
      const items = [...block.querySelectorAll('[data-e2e="comment-item"]')];
      if (!items.length) return null;
      const main = parseItem(items[0]);
      return {
        user: main.user,
        comment: main.comment,
        replies: items.slice(1).map(parseItem)
      };
    })
    .filter(Boolean)
    .filter(item => item.user && item.comment);

  return TARGET_USER
    ? {
        user: TARGET_USER,
        comments: result
          .filter(item => item.user === TARGET_USER)
          .map(item => ({
            comment: item.comment,
            replies: item.replies
          })),
        replies: result.flatMap(parent =>
          parent.replies
            .filter(reply => reply.user === TARGET_USER)
            .map(reply => ({
              comment: reply.comment,
              parentUser: parent.user,
              parentComment: parent.comment
            }))
        )
      }
    : result;
}

export const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const getExpandBtns = () => {
  const container = document.querySelector('[data-e2e="comment-list"]') || document;
  const items = [...container.querySelectorAll("span, div, button")]
    .filter(el => {
      const text = (el.innerText || el.textContent || "")
        .replace(/\s+/g, "")
        .trim();
      if (!text) return false;
      if (/收起/.test(text)) return false;
      const isExpand =
        /展开/.test(text) ||
        /查看更多/.test(text) ||
        /更多回复/.test(text);
      if (!isExpand) return false;
      if ([...el.children].some(child => {
        const childText = (child.innerText || child.textContent || "")
          .replace(/\s+/g, "")
          .trim();
        return /展开|查看更多|更多回复/.test(childText);
      })) return false;
      return el.offsetParent !== null;
    });
  if (items.length) console.log(`[douyin] 找到 ${items.length} 个展开按钮:`, items.map(b => (b.innerText || '').trim().slice(0, 30)));
  return items;
};

function getTopLevelCommentCount() {
  const list = document.querySelector('[data-e2e="comment-list"]');
  if (!list) return 0;
  return [...list.children].filter(block =>
    block.querySelector('[data-e2e="comment-item"]')
  ).length;
}

export async function expandAllReplies(options = {}) {
  const {
    priority = 'rounds',
    roundsValue = 15,
    timeoutValue = 15000,
    commentsValue = 200,
  } = options

  const maxRounds = Math.min(roundsValue, 100)
  const effectiveTimeout = priority === 'time' ? timeoutValue : Math.max(timeoutValue, 60000)
  const effectiveMaxTopComments = priority === 'comments' ? commentsValue : Math.max(commentsValue, 999999)

  let totalClicks = 0
  let stopped = ''
  const startTime = Date.now()

  for (let round = 0; round < maxRounds; round++) {
    if (Date.now() - startTime > effectiveTimeout) { stopped = 'timeout'; break }

    let clickedAny = false;
    while (true) {
      const btns = getExpandBtns();
      if (!btns.length) {
        console.log(`[douyin] 第${round + 1}轮: 没有更多展开按钮`);
        break;
      }

      const batch = btns.slice(0, 3).filter(b => b.isConnected);
      if (!batch.length) break;

      batch.forEach(b => b.scrollIntoView({ block: "center" }));
      await sleep(200);
      batch.forEach(b => b.click());
      console.log(`[douyin] 第${round + 1}轮: 点击了 ${batch.length} 个展开按钮`);
      totalClicks += batch.length;
      clickedAny = true;

      // 等待展开内容渲染（最长3秒）
      const waitStart = Date.now();
      while (Date.now() - waitStart < 3000) {
        const remainingBtns = getExpandBtns();
        if (remainingBtns.length < btns.length) break;
        await sleep(200);
      }
      if (!btns.some(b => b.isConnected)) await sleep(500);

      if (getTopLevelCommentCount() >= effectiveMaxTopComments) { stopped = 'max_comments'; break }
    }

    if (!clickedAny) { if (!stopped) stopped = 'no_more'; break }
    if (stopped) break;
  }

  console.log(`[douyin] 展开完成: clicks=${totalClicks}, stopped=${stopped}`);
  if (!stopped) stopped = 'max_rounds'
  return { clicks: totalClicks, stopped }
}

export function hasMoreExpandButtons() {
  return getExpandBtns().length > 0
}
