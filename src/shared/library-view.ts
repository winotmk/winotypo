import type { ArticleSummary } from './types'

export function groupArticles(articles: ArticleSummary[]) {
  const groups = new Map<string, { key: string; name: string; articles: ArticleSummary[] }>()
  for (const article of articles) {
    const categories = [...new Set(article.categories.map((name) => name.trim()).filter(Boolean))]
    for (const name of categories.length ? categories : [null]) {
      const key = name === null ? 'uncategorized' : 'category:' + name
      if (!groups.has(key)) groups.set(key, { key, name: name ?? '未分类', articles: [] })
      groups.get(key)!.articles.push(article)
    }
  }
  return [...groups.values()].sort((a, b) =>
    a.key === 'uncategorized' ? 1 : b.key === 'uncategorized' ? -1 : a.name.localeCompare(b.name, 'zh-CN'),
  )
}

// Decode characters for display while leaving URL delimiters, query strings and the actual href intact.
export function displayUrl(url: string) {
  return url.replace(/(?:%[\da-f]{2})+/gi, (encoded) => {
    try {
      return decodeURI(encoded).replace(/[\x00-\x20\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, (char) =>
        encodeURIComponent(char),
      )
    } catch {
      return encoded
    }
  })
}
