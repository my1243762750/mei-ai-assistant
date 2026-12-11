import { Readability, isProbablyReaderable } from '@mozilla/readability'

function isSearchPage() {
  const url = new URL(location.href)
  return /(?:^|\/)(?:search|results?)(?:\/|$)/i.test(url.pathname) ||
    [...url.searchParams.keys()].some(key => /^(?:q|s|wd|word|text|query|search|search_query|keywords?|searchword)$/i.test(key)) ||
    Boolean(document.querySelector('[itemtype*="SearchResultsPage"]')) ||
    [...document.querySelectorAll('script[type="application/ld+json"]')]
      .some(script => /"@type"\s*:\s*"SearchResultsPage"/.test(script.textContent))
}

function articleText(content) {
  content.querySelectorAll('br').forEach(node => node.replaceWith('\n'))
  content.querySelectorAll('td, th').forEach(node => node.append('\t'))
  content.querySelectorAll('p, div, section, article, h1, h2, h3, h4, h5, h6, li, blockquote, pre, tr')
    .forEach(node => { node.prepend('\n'); node.append('\n') })
  return content.textContent.replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

globalThis.__meiAiExtractPage = () => {
  const page = { title: document.title, url: location.href, text: '', mode: 'fallback' }
  if (isSearchPage()) {
    return { ...page, text: document.body?.innerText.trim() || '', mode: 'search' }
  }
  try {
    if (isProbablyReaderable(document)) {
      const article = new Readability(document.cloneNode(true), { serializer: element => element }).parse()
      const text = article?.content ? articleText(article.content) : ''
      if (text) return { ...page, title: article.title || page.title, text, mode: 'article' }
    }
  } catch {}
  const body = document.querySelector('main, [role="main"]') || document.body
  return { ...page, text: body?.innerText.trim() || '' }
}
