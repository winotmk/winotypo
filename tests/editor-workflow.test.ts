import { describe, it, expect } from 'vitest'
import { DocumentHistory } from '../src/shared/document-history'
import { displayUrl, groupArticles } from '../src/shared/library-view'
import { prepareRichBody } from '../src/shared/rich-syntax'
import type { ArticleSummary } from '../src/shared/types'

describe('document edits across editor instances', () => {
  it('undoes and redoes visual and source changes across mode and tab boundaries', () => {
    const journal = new DocumentHistory()
    journal.open('one', 'original')
    journal.record('one', 'original', 'visual edit', 'visual', 0)
    journal.boundary('one')
    journal.record('one', 'visual edit', 'source edit', 'source', 10)
    expect(journal.undo('one', 'source edit')).toBe('visual edit')
    expect(journal.undo('one', 'visual edit')).toBe('original')
    journal.open('two', 'another article')
    journal.open('one', 'original')
    expect(journal.redo('one', 'original')).toBe('visual edit')
    expect(journal.redo('one', 'visual edit')).toBe('source edit')
    expect(journal.undo('two', 'another article')).toBeNull()
  })
  it('groups continuous typing but separates distant cursor edits and discards only the redo branch', () => {
    const journal = new DocumentHistory()
    journal.open('one', '')
    journal.record('one', '', 'a', 'source', 0)
    journal.record('one', 'a', 'ab', 'source', 100)
    journal.record('one', 'ab', 'abc', 'source', 200)
    journal.record('one', 'abc', 'Xabc', 'source', 250)
    expect(journal.undo('one', 'Xabc')).toBe('abc')
    expect(journal.undo('one', 'abc')).toBe('')
    journal.record('one', '', 'new', 'source', 300)
    expect(journal.redo('one', 'new')).toBeNull()
    journal.reset('one', 'repository')
    expect(journal.undo('one', 'repository')).toBeNull()
  })
})
describe('library category view and readable URLs', () => {
  it('preserves the existing article order within each category, deduplicates categories and includes uncategorized posts', () => {
    const article = (id: string, categories: string[]) => ({ id, categories }) as ArticleSummary
    const groups = groupArticles([
      article('pinned', ['工具', '随笔', '工具']),
      article('recent', ['工具']),
      article('none', []),
    ])
    expect(groups.find((group) => group.name === '工具')?.articles.map((a) => a.id)).toEqual([
      'pinned',
      'recent',
    ])
    expect(groups.find((group) => group.name === '随笔')?.articles.map((a) => a.id)).toEqual(['pinned'])
    expect(groups.at(-1)?.name).toBe('未分类')
    expect(groupArticles([])).toEqual([])
  })
  it('displays Chinese while retaining encoded delimiters, malformed sequences and control characters safely', () => {
    expect(
      displayUrl(
        'https://md.winotmk.com/posts/260301_%E5%8D%9A%E5%AE%A2%E5%86%85%E5%AE%B9%E6%80%BB%E7%BB%93/',
      ),
    ).toBe('https://md.winotmk.com/posts/260301_博客内容总结/')
    expect(displayUrl('https://example.invalid/a%2Fb?q=x%26y')).toBe('https://example.invalid/a%2Fb?q=x%26y')
    expect(displayUrl('https://example.invalid/%E5%ZZ')).toBe('https://example.invalid/%E5%ZZ')
    expect(displayUrl('https://example.invalid/%0A%20')).toBe('https://example.invalid/%0A%20')
  })
})
describe('visual spacing for image lines', () => {
  it('separates standalone image lines from adjacent text without touching inline icons or literal code', () => {
    const body = 'https://example.invalid\n![first](one.png)\n说明文字\n![second](two.png)\n最后一段'
    const spaced =
      'https://example.invalid\n\n![first](one.png)\n\n说明文字\n\n![second](two.png)\n\n最后一段'
    expect(prepareRichBody(body)).toBe(spaced)
    expect(prepareRichBody(spaced)).toBe(spaced)
    const untouched =
      '行内 ![icon](icon.png) 图标\n\n```md\n![code](one.png)\ntext\n```\n\n- ![list](x.png)\n  list text'
    expect(prepareRichBody(untouched)).toBe(untouched)
    expect(prepareRichBody('![a](a.png)\n![b](b.png)')).toBe('![a](a.png)\n\n![b](b.png)')
  })
})
