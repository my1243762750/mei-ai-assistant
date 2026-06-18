const getText = el =>
  el?.shadowRoot
    ?.querySelector('bili-rich-text')
    ?.shadowRoot
    ?.querySelector('#contents')
    ?.innerText
    ?.trim() || '';

const getUser = el =>
  el?.shadowRoot
    ?.querySelector('bili-comment-user-info')
    ?.shadowRoot
    ?.querySelector('#user-name a')
    ?.innerText
    ?.trim() || '';

export function getBilibiliVisibleCommentsWithReplies() {
  const app = document.querySelector('bili-comments');
  const feed = app?.shadowRoot?.querySelector('#feed');
  if (!feed) return [];

  return [...feed.querySelectorAll('bili-comment-thread-renderer')].map(thread => {
    const root = thread.shadowRoot;
    const main = root?.querySelector('bili-comment-renderer');

    const repliesHost = root
      ?.querySelector('#replies bili-comment-replies-renderer')
      ?.shadowRoot;

    const replies = [...(repliesHost?.querySelectorAll('bili-comment-reply-renderer') || [])]
      .map(reply => ({
        user: getUser(reply),
        text: getText(reply)
      }))
      .filter(x => x.user || x.text);

    return {
      user: getUser(main),
      comment: getText(main),
      replies
    };
  }).filter(x => x.user || x.comment || x.replies.length);
}
