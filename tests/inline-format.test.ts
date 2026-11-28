import { describe, expect, it } from 'vitest'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { editableInlineChildren, inlineTag } from '../src/shared/inline-format'
import { markRichExtensions } from '../src/shared/rich-syntax'

function richTree(raw: string) {
  const tree = fromMarkdown(raw)
  markRichExtensions(tree, raw, 'test-comment')
  return tree
}

describe('Editable inline HTML formatting', () => {
  it('recognizes nested underline, colors, Markdown emphasis, and links without turning them into opaque fragments', () => {
    const raw =
      '普通 <u>**粗体** 与 [链接](https://example.com)</u> <span style="color: #096dd9; background-color: #fff1b8">颜色</span> <mark>高亮</mark>'
    const paragraph = richTree(raw).children[0] as any
    const children = editableInlineChildren(paragraph.children)!
    expect(children[1]).toMatchObject({ type: 'winotypoInline', attrs: { underline: 'true' } })
    expect(children[1].children?.[0].type).toBe('strong')
    expect(children[3]).toMatchObject({ attrs: { color: '#096dd9', background: '#fff1b8' } })
  })
  it('keeps unsupported, malformed, or unsafe HTML intact and leaves literal code alone', () => {
    for (const raw of [
      '<u onclick="evil()">文字</u>',
      '<span style="color: red; position: fixed">文字</span>',
      '<u>文字</mark>',
      '<u>未闭合',
      '<span class="custom">文字</span>',
    ])
      expect(richTree(raw).children[0]).toMatchObject({ type: 'winotypoExtension', value: raw })
    const code = '`<u>example</u>`\n\n```html\n<mark>example</mark>\n```'
    expect(richTree(code)).toEqual(fromMarkdown(code))
    expect(inlineTag('<span style="color: #096dd9; background-image: url(x)">')).toBeNull()
    expect(inlineTag('<span style="color: #096DD9">')).toMatchObject({ attrs: { color: '#096dd9' } })
    expect(richTree('段落\n\n<br />\n\n下一段').children[1]).toMatchObject({
      type: 'paragraph',
      children: [{ type: 'html', value: '<br />' }],
    })
  })
  it('preserves Markdown text and formatting around inline HTML in a list', () => {
    expect(richTree('1. 按 <kbd>Ctrl</kbd> 和 <u>**保存**</u>。').children).toMatchObject([
      {
        type: 'list',
        children: [
          {
            children: [
              {
                type: 'paragraph',
                children: [
                  { type: 'text', value: '按 ' },
                  { type: 'winotypoInlineHtml', value: '<kbd>Ctrl</kbd>' },
                  { type: 'text', value: ' 和 ' },
                  { type: 'html', value: '<u>' },
                  { type: 'strong' },
                  { type: 'html', value: '</u>' },
                  { type: 'text', value: '。' },
                ],
              },
            ],
          },
        ],
      },
    ])
  })
})
