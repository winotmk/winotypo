const { _electron: electron } = require('playwright-core')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const mac = process.platform === 'darwin'
const title = '一份 Markdown，两套博客'
const opening = '文章保存在 Git 里。按下快捷键即可保存本地草稿。'
const raw = [
  '---',
  'title: ' + title,
  'date: 2026-11-28',
  'top: true',
  'categories: [写作]',
  'tags: [Markdown, Hugo, Hexo]',
  '---',
  '',
  '## 从草稿到发布',
  '',
  opening,
  '',
  '确认推送后，Hugo 和 Hexo 可以分别用这份 Markdown 构建自己的站点。',
  '',
  '## Markdown 和 HTML 混排',
  '',
  '行内示例：用 <kbd>Ctrl</kbd> + <kbd>S</kbd> 保存，也可以添加 **粗体** 和 <u>下划线</u>。',
  '',
  '写完正文后，可以在原稿中继续整理脚注、代码和图片。',
  '',
].join('\n')
const html = [
  '<details class="publish-check" open>',
  '  <summary>发布前检查</summary>',
  '  <ul><li>核对标题图和文章标签</li><li>查看差异后确认推送</li></ul>',
  '</details>',
].join('\n')

async function run() {
  const qaRoot = path.join(root, '.qa')
  await fs.mkdir(qaRoot, { recursive: true })
  const data = await fs.mkdtemp(path.join(qaRoot, 'desktop-platform-'))
  assert.equal(path.dirname(data), qaRoot)
  let app
  try {
    const posts = path.join(data, 'repository', 'posts')
    await fs.mkdir(posts, { recursive: true })
    await fs.mkdir(path.join(data, 'config'))
    await fs.writeFile(
      path.join(data, 'config', 'settings.json'),
      JSON.stringify({ uiTheme: 'github-light', groupByCategory: true }),
    )
    await fs.writeFile(path.join(posts, 'demo.md'), raw)
    await fs.writeFile(
      path.join(posts, 'front-matter.md'),
      '---\ntitle: 用 Front Matter 管理文章\ndate: 2026-11-20\ncategories: [写作]\n---\n\n示例。\n',
    )
    await fs.writeFile(
      path.join(posts, 'images.md'),
      '---\ntitle: 整理标题图和文章图片\ndate: 2026-11-19\ncategories: [工具]\n---\n\n示例。\n',
    )

    const packaged = process.env.WINOTYPO_EXECUTABLE
    const executable =
      packaged ||
      path.join(
        root,
        'node_modules/electron/dist',
        mac ? 'Electron.app/Contents/MacOS/Electron' : 'electron.exe',
      )
    app = await electron.launch({
      executablePath: path.resolve(executable),
      args: packaged ? [] : [root],
      env: { ...process.env, WINOTYPO_DATA_DIR: data, WINOTYPO_HEADLESS: '1' },
    })
    const page = await app.firstWindow()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.setDefaultTimeout(12000)
    const body = page.locator('.ProseMirror')
    await body.getByRole('heading', { name: '从草稿到发布' }).waitFor()
    assert.equal(await body.locator('kbd').first().innerText(), 'Ctrl')
    assert.equal(await body.locator('u').innerText(), '下划线')
    const id = await page.evaluate(async (name) => {
      const library = await window.winotypo.library()
      return library.articles.find((article) => article.title === name).id
    }, title)
    const persisted = () =>
      page.evaluate((id) => window.winotypo.readArticle(id).then((article) => article.raw), id)

    assert.equal(await page.getByRole('navigation', { name: '应用菜单' }).count(), mac ? 0 : 1)
    if (mac) {
      const menu = await app.evaluate(({ Menu }) => {
        const native = Menu.getApplicationMenu()
        return {
          labels: native.items.map((item) => item.label),
          replace: native.getMenuItemById('replace').accelerator,
          hide: native.items[0].submenu.items.some((item) => item.role === 'hide'),
        }
      })
      assert.deepEqual(menu.labels, ['Winotypo', '文件', '编辑', '视图', '文章', '窗口', '帮助'])
      assert.match(menu.replace, /^(?:Command|Cmd)\+(?:Alt|Option)\+F$/)
      assert.equal(menu.hide, true)
      await app.evaluate(({ BrowserWindow, Menu }) =>
        Menu.getApplicationMenu()
          .getMenuItemById('replace')
          .click(null, BrowserWindow.getAllWindows()[0], {}),
      )
      await page.getByRole('textbox', { name: '查找正文' }).waitFor()
      await page.keyboard.press('Escape')
    }

    const source = body.locator('.extension-source textarea:visible')
    const insertFromToolbar = async () => {
      await body.getByText(opening, { exact: true }).click()
      await page.getByRole('button', { name: '更多插入' }).click()
      await page.getByRole('button', { name: '插入 HTML 块', exact: true }).click()
      await source.waitFor()
    }
    await insertFromToolbar()
    assert.equal(await source.getAttribute('placeholder'), '输入 HTML 源码…')
    await body.getByRole('button', { name: '取消', exact: true }).click()
    assert.equal(await body.locator('.blog-extension').count(), 0)
    assert.equal(await persisted(), raw)

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1024, 720))
    await page.waitForFunction(() => innerWidth <= 1024)
    await body.getByText(opening, { exact: true }).hover()
    await page.locator('.semantic-block-handle[data-show="true"] .block-type-button').click()
    await page.getByRole('menuitem', { name: '插入 HTML 块', exact: true }).click()
    await source.fill(html)
    await body.getByRole('button', { name: '应用', exact: true }).click()
    const preview = body.locator('.extension-preview')
    await preview.getByText('发布前检查', { exact: true }).waitFor()
    assert.equal(await preview.locator('details').getAttribute('open'), '')
    await body.getByRole('button', { name: '编辑扩展片段' }).click()
    assert.equal(await source.inputValue(), html)
    await source.fill(html.replace('<details ', '<details onclick="void(0)" '))
    await body.getByRole('button', { name: '应用', exact: true }).click()
    assert.equal(await preview.locator('[onclick]').count(), 0)
    await body.getByRole('button', { name: '编辑扩展片段' }).click()
    assert.ok((await source.inputValue()).includes('onclick="void(0)"'))
    await source.fill(html)
    await body.getByRole('button', { name: '应用', exact: true }).click()

    await page.getByRole('button', { name: 'MD', exact: true }).click()
    await page.waitForFunction(
      (snippet) => document.querySelector('.source-editor .cm-content')?.innerText.includes(snippet),
      '<details class="publish-check" open>',
    )
    await page.getByRole('button', { name: '可视化', exact: true }).click()
    await preview.getByText('核对标题图和文章标签', { exact: true }).waitFor()
    await page.waitForFunction(
      async ({ id, html }) => (await window.winotypo.readArticle(id)).raw.includes(html),
      { id, html },
    )
    assert.ok((await persisted()).includes('<kbd>Ctrl</kbd> + <kbd>S</kbd>'))
    assert.deepEqual(errors, [])

    if (process.env.WINOTYPO_SCREENSHOT) {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 960))
      await page.mouse.move(0, 0)
      await page.evaluate(() => document.activeElement?.blur())
      const image = await app.evaluate(async ({ BrowserWindow }) =>
        (
          await BrowserWindow.getAllWindows()[0].webContents.capturePage(
            {},
            { stayHidden: true, stayAwake: true },
          )
        )
          .toPNG()
          .toString('base64'),
      )
      await fs.writeFile(path.resolve(process.env.WINOTYPO_SCREENSHOT), Buffer.from(image, 'base64'))
    }
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.focus())
    const lastParagraph = body.getByText('写完正文后，可以在原稿中继续整理脚注、代码和图片。', {
      exact: true,
    })
    await lastParagraph.hover()
    await page.locator('.semantic-block-handle[data-show="true"] .block-type-button').click()
    await page.getByRole('menuitem', { name: '在后面插入段落', exact: true }).click()
    await page.waitForFunction(() => {
      const editor = document.querySelector('.ProseMirror')
      return editor?.lastElementChild?.matches('p') && !editor.lastElementChild.textContent
    })
    await page.keyboard.insertText('/')
    await page.getByText('插入 HTML 块', { exact: true }).click()
    await source.waitFor()
    await body.getByRole('button', { name: '取消', exact: true }).click()
    assert.equal(await body.locator('.blog-extension').count(), 1)
    if (mac) {
      const closed = app.waitForEvent('close', { timeout: 15000 })
      await app.evaluate(({ app }) => {
        setTimeout(() => app.quit(), 0)
      })
      await closed
      app = undefined
    }
    console.log('Desktop HTML editing, persistence, and platform menu passed.')
  } finally {
    try {
      await app?.close()
    } finally {
      await fs.rm(data, { recursive: true, force: true })
    }
  }
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
