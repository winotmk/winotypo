import { promises as fs } from 'node:fs'
import postcss from 'postcss'
import selectorParser from 'postcss-selector-parser'

const presets = JSON.parse(await fs.readFile('src/shared/generated/ui-themes.json', 'utf8'))
const output = ['/* Generated from pinned open-source themes. See assets/themes/sources.json. */']
for (const theme of presets) {
  const variables = Object.entries(theme.colors)
    .map(([key, value]) => `--${key}:${value}`)
    .join(';')
  output.push(
    `${theme.id === 'github-dark' ? ':root,' : ''}html[data-ui-theme="${theme.id}"]{color-scheme:${theme.dark ? 'dark' : 'light'};${variables}}`,
  )
}
await fs.mkdir('src/renderer/generated', { recursive: true })
await fs.writeFile('src/renderer/generated/ui-themes.css', output.join('\n') + '\n')

const variants = [
  ['github', 'light', 'githubMarkdown/github-markdown-light.css', 16],
  ['github', 'dark', 'githubMarkdown/github-markdown-dark.css', 16],
  ['sakura', 'light', 'sakura/css/sakura.css', 10],
  ['sakura', 'dark', 'sakura/css/sakura-dark.css', 10],
  ['modest', 'light', 'modest/css/modest.css', 18],
]
const sheet = [
  '/* Upstream declarations retained; selectors scoped and rem units localized for an embedded editor. */',
]
for (const [id, mode, filename, rem] of variants) {
  const tree = postcss.parse(await fs.readFile('assets/themes/upstream/' + filename, 'utf8'))
  const scope = `.markdown-scope[data-markdown-style="${id}"][data-markdown-mode="${mode}"]`
  const root = scope + ' .ProseMirror'
  const basic = { body: {}, heading: {}, link: {}, code: {}, quote: {} }
  tree.walkRules((rule) => {
    const selectors = rule.selectors.map((s) => s.replace(/\.markdown-body\s*/g, '').trim())
    for (const [target, kind] of [
      ['body', 'body'],
      ['h1', 'heading'],
      ['a', 'link'],
      ['pre', 'code'],
      ['blockquote', 'quote'],
    ]) {
      if (selectors.includes(target) || (target === 'body' && rule.selectors.includes('.markdown-body')))
        rule.walkDecls((declaration) => {
          basic[kind][declaration.prop] = declaration.value
        })
    }
  })
  // These values are inherited browser defaults when absent from upstream CSS.
  const background = basic.body['background-color'] || '#ffffff'
  const foreground = basic.body.color || '#000000'
  const font = basic.body['font-family'] || 'serif'
  const codeBg = basic.code['background-color'] || basic.code.background || background
  sheet.push(
    `${scope}{--md-rem:calc(var(--editor-font,16px) * ${rem / (id === 'github' ? 16 : 18)});--md-bg:${background};--md-fg:${foreground};--md-font:${font};--md-link:${basic.link.color || foreground};--md-muted:${basic.quote.color || foreground};--md-code-bg:${codeBg};--md-code-fg:${basic.code.color || foreground}}`,
  )
  tree.walkAtRules('import', (rule) => rule.remove())
  tree.walkComments((comment) => comment.remove())
  tree.walkDecls((declaration) => {
    declaration.value = declaration.value.replace(
      /(-?\d*\.?\d+)rem\b/g,
      (_, value) => `calc(var(--md-rem) * ${value})`,
    )
  })
  tree.walkRules((rule) => {
    let parent = rule.parent
    while (parent) {
      if (parent.type === 'atrule' && /keyframes/i.test(parent.name)) return
      parent = parent.parent
    }
    const original = rule.selectors
    rule.selector = selectorParser((selectors) => {
      selectors.each((selector) => {
        let replaced = false
        selector.walk((node) => {
          if (
            (node.type === 'tag' && ['html', 'body'].includes(node.value)) ||
            (node.type === 'class' && node.value === 'markdown-body')
          ) {
            node.replaceWith(
              ...selectorParser()
                .astSync(root)
                .nodes[0].nodes.map((node) => node.clone()),
            )
            replaced = true
          }
        })
        if (!replaced) {
          const prefix = selectorParser()
            .astSync(root)
            .nodes[0].nodes.map((node) => node.clone())
          prefix.push(selectorParser.combinator({ value: ' ' }))
          for (const node of prefix.reverse()) selector.prepend(node)
        }
      })
    }).processSync(rule.selector)
    if (original.some((s) => ['html', 'body', '.markdown-body'].includes(s.trim())))
      rule.walkDecls((declaration) => {
        if (['margin', 'padding', 'max-width', 'width', 'font-size'].includes(declaration.prop))
          declaration.remove()
      })
    if (original.some((s) => s.replace(/\.markdown-body\s*/g, '').trim() === 'h1')) {
      const heading = postcss.rule({ selector: scope + ' .article-heading-input' })
      rule.walkDecls((declaration) => {
        if (
          /^(font|line-height|letter-spacing|text-align|color|border|padding-bottom)/.test(declaration.prop)
        )
          heading.append(declaration.clone())
      })
      sheet.push(heading.toString())
    }
  })
  sheet.push(tree.toString())
}
await fs.writeFile('src/renderer/generated/markdown-themes.css', sheet.join('\n') + '\n')
console.log('Generated ' + presets.length + ' UI color presets and 3 scoped Markdown styles (5 light/dark variants).')
