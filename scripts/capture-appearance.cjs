const { _electron: electron } = require('playwright')
const fs = require('fs/promises'), path = require('path')
const root = path.resolve(__dirname, '..')
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
;(async () => {
  const data = path.join(root, '.qa', 'theme-preview-' + Date.now())
  await fs.mkdir(data, { recursive: true })
  await fs.cp(path.join(root, 'data/repository'), path.join(data, 'repository'), { recursive: true })
  const app = await electron.launch({
    executablePath: process.env.WINOTYPO_EXECUTABLE || path.join(root, 'node_modules/electron/dist/electron.exe'),
    args: process.env.WINOTYPO_EXECUTABLE ? [] : [root],
    env: { ...process.env, WINOTYPO_DATA_DIR: data, WINOTYPO_HEADLESS: '1' },
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    await page.getByRole('heading', { name: '我的文章', exact: true }).waitFor()
    await page.getByRole('button', { name: '新建文章', exact: true }).click()
    await page.waitForFunction(() => document.querySelector('.article-heading-input')?.value === '无标题文章')
    const draft = await page.evaluate(async () => {
      const item = (await window.winotypo.library()).articles.find((a) => !a.repoPath)
      return window.winotypo.readArticle(item.id)
    })
    const raw = '---\ntitle: 把灵感写成文章\ndate: 2026-10-20\ncategories: [随笔]\ntags: [写作, 个人工具]\n---\n\n一个舒服的编辑器，让注意力留在文字里。\n\n## 写作时，只关心内容\n\n先写下来，再慢慢整理。标题、图片和代码各就其位，让思路连贯地往前走。\n\n- [x] 用 Markdown 记录，保留熟悉的写作方式\n- [x] 草稿随时保存，推送由自己决定\n- [ ] 换一台电脑，也能接着写\n\n## 简单一点，也自由一点\n\n> 一篇一篇，写下去。\n\n```js\nconst title = "Winotypo"\nconsole.log(title)\n```\n'
    await page.evaluate(({ id, revision, raw }) => window.winotypo.saveArticle(id, raw, revision), { id: draft.id, revision: draft.revision, raw })
    await page.reload()
    await page.locator('.article-select').filter({ hasText: '把灵感写成文章' }).first().click()
    await page.getByRole('heading', { name: '写作时，只关心内容', exact: true }).waitFor()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].showInactive())
    async function capture(name) {
      await page.locator('.editor-scroll').evaluate((node) => node.scrollTop = 0)
      await pause(650)
      const image = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage({}, { stayHidden: true, stayAwake: true })).toPNG().toString('base64'))
      await fs.writeFile(path.join(root, 'docs', name + '-v0.3.0.png'), Buffer.from(image, 'base64'))
    }
    async function choose(ui, markdown) {
      await page.getByRole('button', { name: '切换外观', exact: true }).click()
      await page.getByRole('combobox', { name: '快速切换 UI 配色', exact: true }).selectOption(ui)
      await page.getByRole('combobox', { name: '快速切换 Markdown 样式', exact: true }).selectOption(markdown)
      await page.getByRole('button', { name: '切换外观', exact: true }).click()
    }
    for (const theme of ['github-light', 'github-dark', 'catppuccin-latte', 'catppuccin-mocha', 'nord', 'dracula']) {
      await choose(theme, 'github')
      await capture('theme-' + theme)
    }
    for (const style of ['sakura', 'modest']) {
      await choose('github-light', style)
      await capture('markdown-' + style)
    }
    await choose('catppuccin-mocha', 'github')
    await page.getByRole('button', { name: '切换外观', exact: true }).click()
    await page.getByRole('button', { name: '更多外观设置…', exact: true }).click()
    await page.getByRole('dialog', { name: '设置', exact: true }).waitFor()
    await capture('appearance-settings')
    console.log('Captured six UI presets, two alternative Markdown styles and appearance settings with isolated demonstration data.')
  } finally { await app.close() }
})().catch((error) => { console.error(error.stack); process.exitCode = 1 })
