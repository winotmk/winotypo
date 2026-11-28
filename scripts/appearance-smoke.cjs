const { _electron: electron } = require('playwright')
const fs = require('fs/promises'),
  path = require('path')
const root = path.resolve(__dirname, '..')
const themes = require('../src/shared/generated/ui-themes.json')
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
;(async () => {
  const data = path.join(root, '.qa', 'appearance-data-' + Date.now())
  await fs.mkdir(path.join(data, 'repository/posts'), { recursive: true })
  const raw =
    '---\ntitle: 写作时，只关心内容\ndate: 2026-10-20\ntags: [Markdown]\n---\n\n中文与 English 排版，**粗体**、*斜体*与 [链接](https://example.invalid)。\n\n## 一种舒服的阅读节奏\n\n段落、表格与代码，都有合适的位置。\n\n- [x] 本地保存\n- [ ] 确认后推送\n\n> 先把想法写下来。\n\n```js\nconst title = "Winotypo"\nconsole.log(title)\n```\n\n| 样式 | 特点 |\n| --- | --- |\n| GitHub | 熟悉 |\n| Sakura | 清爽 |\n'
  const original = path.join(data, 'repository/posts/preview.md')
  await fs.writeFile(original, raw)
  async function launch() {
    return electron.launch({
      executablePath:
        process.env.WINOTYPO_EXECUTABLE || path.join(root, 'node_modules/electron/dist/electron.exe'),
      args: process.env.WINOTYPO_EXECUTABLE ? [] : [root],
      env: { ...process.env, WINOTYPO_DATA_DIR: data, WINOTYPO_HEADLESS: '1' },
    })
  }
  let app = await launch()
  const errors = [],
    external = [],
    combinations = []
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(15000)
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('request', (request) => {
      if (/^https?:/.test(request.url())) external.push(request.url())
    })
    await page.locator('.ProseMirror').waitFor()
    const id = await page.evaluate(async () => (await window.winotypo.library()).articles[0].id)
    if (
      (await page.getByText('Markdown blog editor', { exact: true }).count()) ||
      (await page.getByText('自己的博客，自己的节奏。', { exact: true }).count())
    )
      throw new Error('Removed branding text remains')
    const header = await page.locator('.app-header').boundingBox()
    if (header.height > 44) throw new Error('The top bar is not compact')
    await page.getByRole('button', { name: '切换外观', exact: true }).click()
    const ui = page.getByRole('combobox', { name: '快速切换 UI 配色', exact: true })
    const md = page.getByRole('combobox', { name: '快速切换 Markdown 样式', exact: true })
    for (const theme of themes) {
      await ui.selectOption(theme.id)
      await page.waitForFunction((id) => document.documentElement.dataset.uiTheme === id, theme.id)
      for (const style of ['github', 'sakura', 'modest']) {
        await md.selectOption(style)
        await page.waitForFunction(
          (style) => document.querySelector('.editor-scroll').dataset.markdownStyle === style,
          style,
        )
        const sample = await page.evaluate(() => {
          const body = document.querySelector('.editor-scroll .ProseMirror')
          const p = body.querySelector('p'),
            h2 = body.querySelector('h2'),
            blockquote = body.querySelector('blockquote')
          return {
            font: getComputedStyle(body).fontFamily,
            color: getComputedStyle(body).color,
            background: getComputedStyle(body).backgroundColor,
            lineHeight: getComputedStyle(p).lineHeight,
            heading: getComputedStyle(h2).fontSize,
            quoteBorder: getComputedStyle(blockquote).borderLeftWidth,
            mode: document.querySelector('.editor-scroll').dataset.markdownMode,
          }
        })
        if (sample.mode !== (style === 'modest' || !theme.dark ? 'light' : 'dark'))
          throw new Error('Wrong document color mode')
        if (sample.color === sample.background) throw new Error('Invisible document text')
        combinations.push({ ui: theme.id, markdown: style, ...sample })
      }
    }
    const styles = combinations.filter((sample) => sample.ui === 'github-light')
    if (
      new Set(
        styles.map((sample) =>
          [sample.font, sample.lineHeight, sample.heading, sample.quoteBorder].join('|'),
        ),
      ).size !== 3
    )
      throw new Error('Markdown presets do not apply distinct upstream typography')
    await ui.selectOption('nord')
    await md.selectOption('sakura')
    await page.waitForFunction(() => document.documentElement.dataset.uiTheme === 'nord')
    await page.getByRole('button', { name: '更多外观设置…', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '设置', exact: true })
    await dialog.getByRole('radio', { name: /Dracula/ }).click()
    await dialog.getByRole('combobox', { name: 'Markdown 正文样式', exact: true }).selectOption('modest')
    await page.waitForFunction(() => document.documentElement.dataset.uiTheme === 'dracula')
    const savedBeforeCancel = (await page.evaluate(() => window.winotypo.bootstrap())).settings
    if (savedBeforeCancel.uiTheme !== 'nord' || savedBeforeCancel.markdownStyle !== 'sakura')
      throw new Error('Live preview was persisted before save')
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await page.waitForFunction(() => document.documentElement.dataset.uiTheme === 'nord')
    await page.getByRole('button', { name: '切换外观', exact: true }).click()
    await page.getByRole('button', { name: '更多外观设置…', exact: true }).click()
    await dialog.getByRole('radio', { name: /GitHub Light/ }).click()
    await dialog.getByRole('combobox', { name: 'Markdown 正文样式', exact: true }).selectOption('modest')
    await dialog.getByRole('button', { name: '保存设置', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    await pause(900)
    if ((await page.evaluate((id) => window.winotypo.readArticle(id), id)).raw !== raw)
      throw new Error('Appearance switching rewrote Markdown')
    if (errors.length || external.length) throw new Error(JSON.stringify({ errors, external }))
    if (await page.locator('.toast.error').count()) throw new Error('Appearance switching reported an application error')
    await app.close()
    app = await launch()
    const reopened = await app.firstWindow()
    reopened.setDefaultTimeout(15000)
    reopened.on('pageerror', (error) => errors.push(error.message))
    reopened.on('request', (request) => {
      if (/^https?:/.test(request.url())) external.push(request.url())
    })
    await reopened.locator('.ProseMirror').waitFor()
    await reopened.waitForFunction(() => document.documentElement.dataset.uiTheme === 'github-light')
    const persisted = await reopened.evaluate(() => window.winotypo.bootstrap())
    if (persisted.settings.markdownStyle !== 'modest') throw new Error('Markdown choice was not restored')
    await reopened.getByRole('button', { name: '切换外观', exact: true }).click()
    await reopened.emulateMedia({ colorScheme: 'light' })
    await reopened.getByRole('combobox', { name: '快速切换 UI 配色', exact: true }).selectOption('system')
    await reopened.waitForFunction(() => document.documentElement.dataset.uiTheme === 'github-light')
    await reopened.emulateMedia({ colorScheme: 'dark' })
    await reopened.waitForFunction(() => document.documentElement.dataset.uiTheme === 'github-dark')
    await reopened.getByRole('button', { name: '切换外观', exact: true }).click()
    await reopened.getByRole('button', { name: 'MD', exact: true }).click()
    const sourceEditor = reopened.locator('.source-editor .cm-content')
    await sourceEditor.click()
    await sourceEditor.press('Control+End')
    await sourceEditor.press('Enter')
    await sourceEditor.pressSequentially('appearance-undo-check')
    await reopened.getByRole('button', { name: '切换外观', exact: true }).click()
    await reopened.getByRole('combobox', { name: '快速切换 UI 配色', exact: true }).selectOption('github-light')
    await reopened.getByRole('button', { name: '切换外观', exact: true }).click()
    await sourceEditor.press('Control+z')
    if ((await sourceEditor.textContent()).includes('appearance-undo-check'))
      throw new Error('Changing light/dark appearance discarded source editor undo history')
    if (errors.length || external.length) throw new Error(JSON.stringify({ errors, external }))
    if ((await fs.readFile(original, 'utf8')) !== raw) throw new Error('Repository file was changed')
    await fs.writeFile(
      path.join(root, '.qa', 'appearance-results.json'),
      JSON.stringify(
        {
          combinations,
          errors,
          externalRequests: external,
          compactHeaderHeight: header.height,
          previewCancel: true,
          persisted: true,
          systemMode: true,
          markdownUnchanged: true,
          sourceUndoPreserved: true,
        },
        null,
        2,
      ),
    )
    console.log(
      JSON.stringify({
        uiPresets: themes.length,
        markdownStyles: 3,
        combinations: combinations.length,
        compactHeaderHeight: header.height,
        livePreviewCancel: true,
        restartRestored: true,
        systemMode: true,
        markdownUnchanged: true,
        sourceUndoPreserved: true,
        externalRequests: external.length,
        rendererErrors: errors,
        packaged: !!process.env.WINOTYPO_EXECUTABLE,
      }),
    )
  } finally {
    await app.close()
  }
})().catch((error) => {
  console.error(error.stack)
  process.exitCode = 1
})
