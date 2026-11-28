import { describe, it, expect } from 'vitest'
import {
  collectTerms,
  imageUrls,
  metadata,
  patchMetadata,
  protectComments,
  restoreComments,
  rewriteImages,
  splitMarkdown,
  comparePinned,
  pinMetadata,
  publishedLink,
  protectedSyntax,
} from '../src/shared/markdown'
import { markRichExtensions } from '../src/shared/rich-syntax'
import { fromMarkdown } from 'mdast-util-from-markdown'

describe('Markdown remains the source of truth', () => {
  it('does not treat commented or literal blog template examples as active syntax', () => {
    expect(protectedSyntax('<!--{% asset_img cat.gif 800 %}-->\n\nNormal paragraph')).toBeNull()
    expect(protectedSyntax('`{{< figure >}}`\n\n```html\n<div>example</div>\n```')).toBeNull()
    const body =
      'Text\n\n<div class="note">**HTML**</div>\n\n{{< figure src="x.png" >}}\n\nTerm\n: Definition\n\n```html\n<div>example</div>\n```'
    const tree = fromMarkdown(body)
    markRichExtensions(tree, body, 'unique-test')
    expect(tree.children).toMatchObject([
      { type: 'paragraph' },
      { type: 'winotypoExtension', kind: 'html', value: '<div class="note">**HTML**</div>' },
      { type: 'winotypoExtension', kind: 'template', value: '{{< figure src="x.png" >}}' },
      { type: 'winotypoExtension', kind: 'definition', value: 'Term\n: Definition' },
      { type: 'code', lang: 'html', value: '<div>example</div>' },
    ])
    const details = '<details>\n<summary>展开</summary>\n\n**内部正文**\n\n</details>'
    const quoted = details
      .split('\n')
      .map((line) => '> ' + line)
      .join('\n')
    const quoteTree = fromMarkdown(quoted)
    markRichExtensions(quoteTree, quoted, 'unique-test')
    expect(quoteTree.children).toMatchObject([
      { type: 'blockquote', children: [{ type: 'winotypoExtension', kind: 'html', value: details }] },
    ])
  })
  it('edits and removes the image property without changing the article body or unknown YAML fields', () => {
    const raw = '---\n# retained comment\ntitle: 标题图测试\ncustom: keep\nimage: ""\n---\n\nOriginal body\n'
    const updated = patchMetadata(raw, { image: './assets/cover.png' })
    expect(metadata(updated).image).toBe('./assets/cover.png')
    expect(metadata(updated).value.custom).toBe('keep')
    expect(updated).toContain('# retained comment')
    expect(imageUrls(updated)).toContain('./assets/cover.png')
    expect(splitMarkdown(updated).body).toBe(splitMarkdown(raw).body)
    const removed = patchMetadata(updated, { image: undefined })
    expect(metadata(removed).image).toBe('')
    expect(metadata(removed).value).not.toHaveProperty('image')
    expect(splitMarkdown(removed).body).toBe(splitMarkdown(raw).body)
  })
  it('pins using the existing Hexo/Hugo fields and respects both priority directions', () => {
    const raw = '---\ntitle: WinNote\ncustom: keep\n---\n<!-- more -->\nBody\n'
    const pinned = pinMetadata(raw, true)
    expect(metadata(pinned).value).toMatchObject({ top: 1, sticky: 100, weight: 1, custom: 'keep' })
    expect(splitMarkdown(pinned).body).toBe(splitMarkdown(raw).body)
    const weighted = metadata(patchMetadata(raw, { weight: 2 }))
    const stronger = metadata(patchMetadata(raw, { weight: -1 }))
    const hexo = metadata(patchMetadata(raw, { sticky: 200 }))
    expect([metadata(raw), weighted, hexo, stronger].sort(comparePinned)).toEqual([
      stronger,
      weighted,
      hexo,
      metadata(raw),
    ])
    expect(metadata(pinMetadata(pinned, false)).pinned).toBe(false)
    expect(metadata(pinMetadata(pinned, false)).value).not.toHaveProperty('weight')
    expect(metadata(pinMetadata(pinned, false)).value.custom).toBe('keep')
  })
  it('generates Hugo post URLs using url, slug and lower-case source names', () => {
    expect(publishedLink('', 'posts/WinNote.md')).toBe('https://md.winotmk.com/posts/winnote/')
    expect(publishedLink('---\nslug: Custom-Slug\n---\n', 'ignored.md')).toBe(
      'https://md.winotmk.com/posts/custom-slug/',
    )
    expect(publishedLink('---\nurl: /notes/example/\n---\n', 'ignored.md')).toBe(
      'https://md.winotmk.com/notes/example/',
    )
    expect(publishedLink('', '目录/中文 标题.md')).toBe(
      'https://md.winotmk.com/posts/%E4%B8%AD%E6%96%87-%E6%A0%87%E9%A2%98/',
    )
  })
  it('protects newly supported source templates and preserves the shared summary marker', () => {
    const body = 'Before\n\n<!--more-->\n\nAfter'
    expect(restoreComments(protectComments(body, 'test-marker'), 'test-marker')).toBe(body)
    expect(protectedSyntax(body)).toBeNull()
    expect(protectedSyntax('Text[^a].\n\n[^a]: Footnote')).toBe('脚注')
    expect(protectedSyntax('Term\n: Definition')).toBe('定义列表')
  })
  it('changes tags while retaining unknown fields, comments, BOM, CRLF and exact body', () => {
    const raw =
      '\uFEFF---\r\ntitle: "保留格式"\r\n# keep this comment\r\ntags: [Linux, Git]\r\nsticky: 1\r\ncustom:\r\n  nested: yes\r\n---\r\n\r\n正文  \r\n<!-- more -->\r\n![x [hugo-no-render]](http://example.invalid/x.png)\r\n'
    const result = patchMetadata(raw, { tags: ['Git', '新标签'] })
    expect(splitMarkdown(result).body).toBe(splitMarkdown(raw).body)
    expect(result.startsWith('\uFEFF---\r\n')).toBe(true)
    expect(result).toContain('# keep this comment')
    expect(metadata(result).value.custom).toEqual({ nested: 'yes' })
    expect(metadata(result).tags).toEqual(['Git', '新标签'])
    expect(metadata(result).value.sticky).toBe(1)
  })
  it('counts each term once per effective article, preserving case', () => {
    expect(metadata('---\ntags: Git\ncategories: [[Linux, Web], Linux]\n---\nbody').tags).toEqual(['Git'])
    expect(
      collectTerms(
        [
          { tags: ['Git', 'Git', 'git'], categories: [] },
          { tags: ['Git', '新标签'], categories: [] },
        ],
        'tags',
      ),
    ).toEqual(
      [
        { name: 'Git', count: 2 },
        { name: 'git', count: 1 },
        { name: '新标签', count: 1 },
      ].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN')),
    )
  })
  it('rejects property editing for malformed YAML without touching content', () => {
    expect(metadata('---\ntags: [broken\n---\nbody').error).not.toBe('')
    expect(() => patchMetadata('---\ntags: [broken\n---\nbody', { tags: [] })).toThrow()
    expect(metadata('---\ntitle: unfinished\nbody').error).toContain('分隔符')
  })
  it('rewrites actual local images but leaves code examples and foreign links alone', () => {
    const raw =
      '---\nimage: ./assets/a.png\n---\n![alt [hugo-no-render]](./assets/a.png)\n\n```md\n![example](./assets/a.png)\n```\n\n![external](https://other.invalid/a.png)'
    const result = rewriteImages(raw, { './assets/a.png': 'https://cdn.invalid/hash.png' })
    expect(metadata(result).value.image).toBe('https://cdn.invalid/hash.png')
    expect(result).toContain('![alt [hugo-no-render]](https://cdn.invalid/hash.png)')
    expect(result).toContain('```md\n![example](./assets/a.png)\n```')
    expect(imageUrls(raw)).toContain('./assets/a.png')
    const html =
      '<div><img src="./assets/a.png" alt="x" /></div>\n\n<!--<img src="./assets/ignored.png">-->\n\n```html\n<img src="./assets/example.png">\n```'
    expect(imageUrls(html)).toEqual(['./assets/a.png'])
    expect(rewriteImages(html, { './assets/a.png': 'https://cdn.invalid/html.png' })).toContain(
      '<img src="https://cdn.invalid/html.png" alt="x" />',
    )
  })
  it('preserves HTML comments and leaves literal examples inside fences untouched', () => {
    const body = 'Paragraph\n\n<!-- more -->\n\n```html\n<!-- example -->\n```\n'
    const protectedBody = protectComments(body, 'unique-marker')
    expect(protectedBody).toContain('```unique-marker\n<!-- more -->\n```')
    expect(protectedBody).toContain('```html\n<!-- example -->\n```')
    expect(restoreComments(protectedBody, 'unique-marker')).toBe(body)
  })
})
