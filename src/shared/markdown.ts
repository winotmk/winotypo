import { Document, isMap, parseDocument } from 'yaml'
import { fromMarkdown } from 'mdast-util-from-markdown'

export function splitMarkdown(raw: string) {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  const match = /^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)(^---[ \t]*(?:\r?\n|$))/m.exec(raw)
  if (!match || match.index !== 0)
    return { header: '', yaml: '', body: raw, eol, bom: raw.startsWith('\uFEFF') ? '\uFEFF' : '' }
  return {
    header: match[0],
    yaml: match[2],
    body: raw.slice(match[0].length),
    eol,
    bom: raw.startsWith('\uFEFF') ? '\uFEFF' : '',
  }
}

export function terms(value: unknown): string[] {
  const values = Array.isArray(value) ? value.flat(Infinity) : value == null ? [] : [value]
  return [
    ...new Set(
      values
        .filter((v): v is string | number => typeof v === 'string' || typeof v === 'number')
        .map((v) => String(v).trim())
        .filter(Boolean),
    ),
  ]
}

export function metadata(raw: string, filename = '无标题文章.md') {
  const parts = splitMarkdown(raw)
  const doc = parseDocument(parts.yaml, { keepSourceTokens: true, logLevel: 'silent' })
  const error =
    /^\uFEFF?---[ \t]*\r?\n/.test(raw) && !parts.header
      ? 'Markdown 的 YAML 头部缺少结束分隔符 ---。'
      : doc.errors.length
        ? doc.errors.map((e) => e.message).join('\n')
        : parts.yaml && !isMap(doc.contents)
          ? 'Markdown 头部需要是 YAML 键值对象。'
          : ''
  const value: Record<string, unknown> = !error && isMap(doc.contents) ? doc.toJS({ maxAliasCount: 100 }) : {}
  const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const weight = number(value.weight),
    sticky = number(value.sticky),
    top = number(value.top)
  return {
    title:
      typeof value.title === 'string' && value.title.trim() ? value.title : filename.replace(/\.md$/i, ''),
    date: typeof value.date === 'string' ? value.date : '',
    image: typeof value.image === 'string' ? value.image.trim() : '',
    tags: terms(value.tags),
    categories: terms(value.categories),
    pinned: weight !== 0 || sticky > 0 || top > 0 || value.top === true || value.sticky === true,
    weight,
    sticky,
    error,
    value,
  }
}

export function pinMetadata(raw: string, pinned: boolean) {
  const { value } = metadata(raw)
  return patchMetadata(
    raw,
    pinned
      ? {
          top: typeof value.top === 'number' && value.top > 0 ? value.top : 1,
          sticky: typeof value.sticky === 'number' && value.sticky > 0 ? value.sticky : 100,
          weight: typeof value.weight === 'number' && value.weight !== 0 ? value.weight : 1,
        }
      : { top: undefined, sticky: undefined, weight: undefined },
  )
}

export function comparePinned(
  a: { pinned: boolean; weight: number; sticky: number },
  b: { pinned: boolean; weight: number; sticky: number },
) {
  return (
    Number(b.pinned) - Number(a.pinned) ||
    (a.pinned && b.pinned
      ? (a.weight || Number.MAX_SAFE_INTEGER) - (b.weight || Number.MAX_SAFE_INTEGER) || b.sticky - a.sticky
      : 0)
  )
}

export function publishedLink(raw: string, filename: string) {
  const { value } = metadata(raw)
  const explicit = typeof value.url === 'string' ? value.url.trim() : ''
  if (/^https?:\/\//i.test(explicit)) return explicit
  if (explicit.startsWith('/') && !explicit.startsWith('//'))
    return new URL(explicit, 'https://md.winotmk.com').href
  const name =
    typeof value.slug === 'string' && value.slug.trim()
      ? value.slug.trim()
      : filename.replaceAll('\\', '/').split('/').at(-1)!.replace(/\.md$/i, '')
  const slug = name
    .toLowerCase()
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}\p{M}._/-]/gu, '')
  return (
    'https://md.winotmk.com/posts/' + slug.split('/').filter(Boolean).map(encodeURIComponent).join('/') + '/'
  )
}

export function patchMetadata(raw: string, patch: Record<string, unknown>): string {
  const parts = splitMarkdown(raw)
  if (/^\uFEFF?---[ \t]*\r?\n/.test(raw) && !parts.header)
    throw new Error('YAML 头部缺少结束分隔符，请先在源码中修复。')
  const doc = parts.header
    ? parseDocument(parts.yaml, { keepSourceTokens: true, logLevel: 'silent' })
    : new Document({})
  if (doc.errors.length || (doc.contents && !isMap(doc.contents)))
    throw new Error('请先修复 Markdown 头部的 YAML 格式，再编辑文章属性。')
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) doc.delete(key)
    else doc.set(key, value)
  }
  const yaml = String(doc).replace(/\r?\n/g, parts.eol)
  const body = parts.header ? parts.body : parts.body.replace(/^\uFEFF/, '')
  return `${parts.bom}---${parts.eol}${yaml}---${parts.eol}${body}`
}

export function replaceBody(raw: string, body: string) {
  const parts = splitMarkdown(raw)
  return parts.header + body.replace(/\r?\n/g, parts.eol)
}

export function collectTerms(
  articles: { tags: string[]; categories: string[] }[],
  field: 'tags' | 'categories',
) {
  const counts = new Map<string, number>()
  for (const article of articles)
    for (const tag of new Set(article[field])) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
}

interface MdNode {
  type: string
  url?: string
  children?: MdNode[]
  position?: { start: { offset?: number }; end: { offset?: number } }
}
function walk(node: MdNode, callback: (node: MdNode) => void) {
  callback(node)
  node.children?.forEach((child) => walk(child, callback))
}
function htmlImages(source: string) {
  const active = source.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, (value) =>
    ' '.repeat(value.length),
  )
  const result: { url: string; start: number; end: number }[] = []
  for (const tag of active.matchAll(/<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const attribute = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag[0])
    if (!attribute) continue
    const url = attribute[1] ?? attribute[2] ?? attribute[3]
    const start = tag.index! + attribute.index + attribute[0].lastIndexOf(url)
    result.push({ url, start, end: start + url.length })
  }
  return result
}
export function imageUrls(raw: string): string[] {
  const { body } = splitMarkdown(raw)
  const urls = new Set<string>()
  walk(fromMarkdown(body) as MdNode, (node) => {
    if ((node.type === 'image' || node.type === 'definition') && node.url) urls.add(node.url)
    if (node.type === 'html')
      for (const image of htmlImages(body.slice(node.position?.start.offset, node.position?.end.offset)))
        urls.add(image.url)
  })
  const cover = metadata(raw).value.image
  if (typeof cover === 'string' && cover) urls.add(cover)
  return [...urls]
}

export function rewriteImages(raw: string, mapping: Record<string, string>): string {
  const parts = splitMarkdown(raw)
  let body = parts.body
  const replacements: { start: number; end: number; text: string }[] = []
  walk(fromMarkdown(body) as MdNode, (node) => {
    if (
      node.type === 'html' &&
      node.position?.start.offset !== undefined &&
      node.position?.end.offset !== undefined
    ) {
      const offset = node.position.start.offset
      for (const image of htmlImages(body.slice(offset, node.position.end.offset)))
        if (mapping[image.url])
          replacements.push({
            start: offset + image.start,
            end: offset + image.end,
            text: mapping[image.url],
          })
      return
    }
    if (!['image', 'definition'].includes(node.type) || !node.url || !mapping[node.url]) return
    const start = node.position?.start.offset,
      end = node.position?.end.offset
    if (start === undefined || end === undefined) return
    const segment = body.slice(start, end)
    const marker = node.type === 'image' ? '](' : ']:'
    const after = segment.indexOf(marker) + marker.length
    const index = segment.indexOf(node.url, after)
    if (index >= after)
      replacements.push({
        start: start + index,
        end: start + index + node.url.length,
        text: mapping[node.url],
      })
  })
  for (const r of replacements.sort((a, b) => b.start - a.start))
    body = body.slice(0, r.start) + r.text + body.slice(r.end)
  let result = parts.header + body
  const cover = metadata(raw).value.image
  if (typeof cover === 'string' && mapping[cover]) result = patchMetadata(result, { image: mapping[cover] })
  return result
}

export function protectedSyntax(body: string): string | null {
  let executable = body
  const omitted: { start: number; end: number }[] = []
  walk(fromMarkdown(body) as MdNode, (node) => {
    const start = node.position?.start.offset,
      end = node.position?.end.offset
    if (
      start !== undefined &&
      end !== undefined &&
      (node.type === 'code' ||
        node.type === 'inlineCode' ||
        (node.type === 'html' && body.slice(start, end).trim().startsWith('<!--')))
    )
      omitted.push({ start, end })
  })
  for (const item of omitted.sort((a, b) => b.start - a.start))
    executable =
      executable.slice(0, item.start) + ' '.repeat(item.end - item.start) + executable.slice(item.end)
  if (/^\s*\[\^[^\]]+\]:/m.test(executable)) return '脚注'
  if (/^:[ \t]+\S/m.test(executable)) return '定义列表'
  if (/\{%|\{\{[<%]/.test(executable)) return '站点模板语法'
  if (/<\/?(?:script|style|iframe|div|span|img|video|audio|table|details)\b/i.test(executable))
    return 'HTML 内容'
  let inlineComment = false
  walk(fromMarkdown(body) as MdNode, (node) => {
    const start = node.position?.start.offset,
      end = node.position?.end.offset
    if (node.type !== 'html' || start === undefined || end === undefined) return
    const value = body.slice(start, end)
    if (value.startsWith('<!--')) {
      const lineStart = body.lastIndexOf('\n', start - 1) + 1,
        nextNewline = body.indexOf('\n', end)
      if (
        body.slice(lineStart, start).trim() ||
        body.slice(end, nextNewline < 0 ? body.length : nextNewline).trim()
      )
        inlineComment = true
    }
  })
  if (inlineComment) return '内嵌 HTML 注释'
  return null
}

// A displayed code block preserves standalone HTML comments through rich-text editing.
export function protectComments(body: string, marker = 'winotypo-comment') {
  const replacements: { start: number; end: number; text: string }[] = []
  walk(fromMarkdown(body) as MdNode, (node) => {
    const start = node.position?.start.offset,
      end = node.position?.end.offset
    if (node.type !== 'html' || start === undefined || end === undefined) return
    const value = body.slice(start, end)
    if (/^<!--[\s\S]*-->$/.test(value.trim()))
      replacements.push({ start, end, text: '```' + marker + '\n' + value + '\n```' })
  })
  for (const r of replacements.sort((a, b) => b.start - a.start))
    body = body.slice(0, r.start) + r.text + body.slice(r.end)
  return body
}
export function restoreComments(body: string, marker = 'winotypo-comment') {
  return body.replace(
    new RegExp(
      '```' + marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\r?\\n(<!--[\\s\\S]*?-->)\\r?\\n```',
      'g',
    ),
    '$1',
  )
}
