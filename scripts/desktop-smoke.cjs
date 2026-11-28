const { _electron: electron } = require('playwright')
const fs = require('fs/promises')
const path = require('path')
const root = path.resolve(__dirname, '..')
;(async () => {
  const qa = path.join(root, '.qa', 'desktop-data-' + Date.now())
  await fs.mkdir(qa, { recursive: true })
  if (
    !(await fs.access(path.join(qa, 'repository', '.git')).then(
      () => true,
      () => false,
    ))
  )
    await fs.cp(path.join(root, 'data', 'repository'), path.join(qa, 'repository'), { recursive: true })
  const app = await electron.launch({
    executablePath:
      process.env.WINOTYPO_EXECUTABLE || path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'),
    args: process.env.WINOTYPO_EXECUTABLE ? [] : [root],
    env: {
      ...process.env,
      WINOTYPO_DATA_DIR: path.relative(
        process.env.WINOTYPO_EXECUTABLE ? path.dirname(process.env.WINOTYPO_EXECUTABLE) : root,
        qa,
      ),
      WINOTYPO_HEADLESS: '1',
    },
    cwd: require('os').tmpdir(),
    timeout: 60000,
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(30000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.getByRole('heading', { name: '我的文章', exact: true }).waitFor({ timeout: 30000 })
    await page.waitForFunction(() => !!document.querySelector('.article-select'))
    const before = await page.evaluate(() => window.winotypo.bootstrap())
    if (before.library.tags.length !== 46) throw new Error('Expected 46 original tags')
    if (before.dataDirectory !== qa)
      throw new Error('Relative portable path resolved against the wrong directory')
    if (!(await page.locator('.article-select').first().textContent()).includes('WinNote'))
      throw new Error('Pinned WinNote was not sorted first')
    if (process.env.WINOTYPO_EXECUTABLE) {
      await page.getByRole('button', { name: '刷新文章仓库', exact: true }).click()
      await page.getByText('已读取 49 篇文章', { exact: true }).waitFor({ timeout: 150000 })
      const synced = await page.evaluate(() => window.winotypo.library())
      if (synced.articles.length !== 49)
        throw new Error('Packaged Git could not refresh the public repository')
      const key = await page.evaluate(() => window.winotypo.generateKey())
      if (
        !key.startsWith('ssh-ed25519 ') ||
        key !== (await page.evaluate(() => window.winotypo.generateKey()))
      )
        throw new Error('Packaged SSH key generation or reuse failed')
    }
    await page.locator('.article-select').filter({ hasText: 'WinNote' }).first().click({ button: 'right' })
    await page.getByRole('menuitem', { name: '复制已发布链接', exact: true }).click()
    await page.getByText('已复制已发布链接', { exact: true }).waitFor()
    const copiedLink = await app.evaluate(({ clipboard }) => clipboard.readText())
    if (copiedLink !== 'https://md.winotmk.com/posts/winnote/') throw new Error('Published URL is incorrect')
    await page.getByRole('button', { name: '新建文章', exact: true }).click()
    await page.getByRole('textbox', { name: '文章标题', exact: true }).waitFor()
    await page.waitForFunction(() => document.querySelector('.article-heading-input')?.value === '无标题文章')
    await page.getByRole('textbox', { name: '文章标题', exact: true }).fill('Winotypo 写作工作台')
    await page.getByRole('button', { name: '添加标签', exact: true }).click()
    await page.getByRole('textbox', { name: '新标签', exact: true }).fill('标签编辑验证')
    await page.getByRole('textbox', { name: '新标签', exact: true }).press('Enter')
    let after
    for (let attempt = 0; attempt < 100; attempt++) {
      after = await page.evaluate(() => window.winotypo.library())
      if (after.articles.some((a) => a.title === 'Winotypo 写作工作台' && a.tags.includes('标签编辑验证')))
        break
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    const draft = after.articles.find((a) => a.title === 'Winotypo 写作工作台')
    if (!draft) throw new Error('New draft title not saved')
    const detail = await page.evaluate((id) => window.winotypo.readArticle(id), draft.id)
    if (!detail.tags.includes('标签编辑验证')) throw new Error('Tag not written to YAML')
    if (after.tags.find((term) => term.name === '标签编辑验证')?.count !== 1)
      throw new Error('Tag count is incorrect')
    const content =
      detail.raw +
      '\n一个舒服的编辑器，让注意力留在文字里。\n\n<!-- more -->\n\n## 写作时，只关心内容\n\n先写下来，再慢慢整理。标题、图片和代码各就其位，让思路连贯地往前走。\n\n- [x] 用 Markdown 记录\n- [x] 草稿随时保存\n- [x] 推送由自己决定\n\n## 简单一点，也自由一点\n\n> 一篇一篇，写下去。\n'
    await page.evaluate(({ id, content, revision }) => window.winotypo.saveArticle(id, content, revision), {
      id: draft.id,
      content,
      revision: detail.revision,
    })
    await page.locator('.article-select').filter({ hasText: 'WinNote' }).first().click()
    await page.locator('.document-tab').getByRole('button').filter({ hasText: 'Winotypo 写作工作台' }).click()
    await page.waitForFunction(
      () => document.querySelector('.article-heading-input')?.value === 'Winotypo 写作工作台',
    )
    await page.locator('.ProseMirror').waitFor({ timeout: 30000 })
    await page.getByRole('heading', { name: '写作时，只关心内容', exact: true }).waitFor()
    await page.locator('.milkdown-list-item-block .children p').first().waitFor()
    await page.locator('.article-row.active').scrollIntoViewIfNeeded()
    const layout = await page.evaluate(() => {
      const item = document.querySelector('.milkdown-list-item-block .list-item')
      const label = item.querySelector('.label-wrapper')
      const child = item.querySelector('.children')
      return {
        itemDisplay: getComputedStyle(item).display,
        itemParent: item.parentElement.className,
        labelTop: label.getBoundingClientRect().top,
        childTop: child.getBoundingClientRect().top,
        paragraphMargin: getComputedStyle(child.querySelector('p')).margin,
        paragraphTop: child.querySelector('p').getBoundingClientRect().top,
        bodyFont: getComputedStyle(document.querySelector('.ProseMirror')).fontFamily,
      }
    })
    if (layout.itemDisplay !== 'flex' || Math.abs(layout.labelTop - layout.paragraphTop) > 8)
      throw new Error('Task list label and text are misaligned: ' + JSON.stringify(layout))
    await new Promise((resolve) => setTimeout(resolve, 300))
    const screenshot = await app.evaluate(async ({ BrowserWindow }) =>
      (
        await BrowserWindow.getAllWindows()[0].webContents.capturePage(
          {},
          { stayHidden: true, stayAwake: true },
        )
      )
        .toPNG()
        .toString('base64'),
    )
    await fs.writeFile(path.join(root, '.qa', 'winotypo-desktop.png'), Buffer.from(screenshot, 'base64'))
    await page.getByRole('button', { name: '隐藏左侧栏', exact: true }).click()
    await page.getByRole('button', { name: '隐藏右侧栏', exact: true }).click()
    if (
      (await page.locator('aside.library').isVisible()) ||
      (await page.locator('aside.properties').isVisible())
    )
      throw new Error('Sidebar hide failed')
    await page.getByRole('button', { name: '显示左侧栏', exact: true }).click()
    await page.getByRole('button', { name: '显示右侧栏', exact: true }).click()
    await page.locator('.mode-switch').getByRole('button', { name: 'MD', exact: true }).click()
    await page.locator('.cm-content').waitFor()
    await page.locator('.mode-switch').getByRole('button', { name: '可视化', exact: true }).click()
    await page.locator('.ProseMirror').waitFor()
    await page.getByRole('button', { name: '推送…', exact: true }).last().click()
    await page.getByRole('dialog', { name: '选择本次推送的文章' }).waitFor()
    await page.getByRole('button', { name: '取消', exact: true }).click()
    const rawAfter = (await page.evaluate((id) => window.winotypo.readArticle(id), draft.id)).raw
    if (rawAfter !== content) throw new Error('Switching source/visual mode rewrote Markdown without editing')
    const paragraph = page.locator('.ProseMirror > p').first()
    await paragraph.click()
    await paragraph.press('End')
    await page.keyboard.insertText(' 正文编辑验证')
    let edited = ''
    for (let attempt = 0; attempt < 100; attempt++) {
      edited = (await page.evaluate((id) => window.winotypo.readArticle(id), draft.id)).raw
      if (edited.includes('正文编辑验证')) break
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    if (
      !edited.includes('正文编辑验证') ||
      !edited.includes('<!-- more -->') ||
      edited.includes('winotypo-comment-')
    )
      throw new Error('Rich editing failed to preserve the HTML comment')
    await paragraph.click()
    await paragraph.press('End')
    await page.getByRole('button', { name: '更多插入', exact: true }).click()
    await page.getByRole('button', { name: '摘要分隔线 Hexo / Hugo', exact: false }).click()
    for (let attempt = 0; attempt < 100; attempt++) {
      edited = (await page.evaluate((id) => window.winotypo.readArticle(id), draft.id)).raw
      if (edited.includes('<!--more-->')) break
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    if (!edited.includes('<!--more-->') || edited.includes('winotypo-comment-'))
      throw new Error('Summary insertion did not preserve Markdown')
    await paragraph.click()
    await paragraph.selectText()
    const floatingToolbar = page.locator('.milkdown-toolbar:visible')
    await floatingToolbar.waitFor()
    const toolbarColors = await floatingToolbar.evaluate((menu) => ({
      icon: getComputedStyle(menu.querySelector('svg')).fill,
      background: getComputedStyle(menu).backgroundColor,
    }))
    const toolbarScreenshot = await app.evaluate(async ({ BrowserWindow }) =>
      (
        await BrowserWindow.getAllWindows()[0].webContents.capturePage(
          {},
          { stayHidden: true, stayAwake: true },
        )
      )
        .toPNG()
        .toString('base64'),
    )
    await fs.writeFile(
      path.join(root, '.qa', 'winotypo-floating-toolbar.png'),
      Buffer.from(toolbarScreenshot, 'base64'),
    )
    await page.keyboard.type('/')
    const slashMenu = page.locator('.milkdown-slash-menu:visible')
    await slashMenu.waitFor()
    const menuText = await slashMenu.textContent()
    if (!menuText.includes('四级标题') || menuText.includes('五级标题') || menuText.includes('六级标题'))
      throw new Error('Heading menu did not stop at H4')
    const colors = await slashMenu.evaluate((menu) => ({
      icon: getComputedStyle(menu.querySelector('svg')).fill,
      background: getComputedStyle(menu).backgroundColor,
    }))
    const luminance = (color) =>
      color
        .match(/[\d.]+/g)
        .slice(0, 3)
        .map(Number)
        .map((c) => c / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0)
    const ratio =
      (Math.max(luminance(colors.icon), luminance(colors.background)) + 0.05) /
      (Math.min(luminance(colors.icon), luminance(colors.background)) + 0.05)
    if (ratio < 3) throw new Error('Block menu icon contrast is too low: ' + ratio)
    const toolbarRatio =
      (Math.max(luminance(toolbarColors.icon), luminance(toolbarColors.background)) + 0.05) /
      (Math.min(luminance(toolbarColors.icon), luminance(toolbarColors.background)) + 0.05)
    if (toolbarRatio < 3) throw new Error('Floating toolbar icon contrast is too low: ' + toolbarRatio)
    const menuScreenshot = await app.evaluate(async ({ BrowserWindow }) =>
      (
        await BrowserWindow.getAllWindows()[0].webContents.capturePage(
          {},
          { stayHidden: true, stayAwake: true },
        )
      )
        .toPNG()
        .toString('base64'),
    )
    await fs.writeFile(
      path.join(root, '.qa', 'winotypo-block-menu.png'),
      Buffer.from(menuScreenshot, 'base64'),
    )
    await page.keyboard.press('Escape')
    await page.keyboard.press('Backspace')
    await page
      .locator('.article-select')
      .filter({ hasText: 'Winotypo 写作工作台' })
      .first()
      .click({ button: 'right' })
    await page.getByRole('menuitem', { name: '置顶文章', exact: true }).click()
    for (let attempt = 0; attempt < 100; attempt++) {
      const state = await page.evaluate((id) => window.winotypo.readArticle(id), draft.id)
      if (state.pinned) break
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    if (!(await page.evaluate((id) => window.winotypo.readArticle(id), draft.id)).pinned)
      throw new Error('Context pin was not saved')
    await page
      .locator('.article-select')
      .filter({ hasText: 'Winotypo 写作工作台' })
      .first()
      .click({ button: 'right' })
    await page.getByRole('menuitem', { name: '重命名…', exact: true }).click()
    await page.getByRole('textbox', { name: '新文章标题', exact: true }).fill('右键重命名验证')
    await page.getByRole('textbox', { name: 'Markdown 文件名', exact: true }).fill('context-renamed.md')
    await page.getByRole('button', { name: '保存名称', exact: true }).click()
    await page.getByRole('dialog', { name: '重命名文章' }).waitFor({ state: 'hidden' })
    const renamed = await page.evaluate((id) => window.winotypo.readArticle(id), draft.id)
    if (renamed.title !== '右键重命名验证' || renamed.filename !== 'context-renamed.md')
      throw new Error('Context rename failed')
    await page
      .locator('.article-select')
      .filter({ hasText: '右键重命名验证' })
      .first()
      .click({ button: 'right' })
    await page.getByRole('menuitem', { name: '移入回收站…', exact: true }).click()
    await page.getByRole('button', { name: '移入回收站', exact: true }).click()
    for (let attempt = 0; attempt < 100; attempt++) {
      if ((await page.evaluate((id) => window.winotypo.readArticle(id), draft.id)).state === 'deleted') break
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    if ((await page.evaluate((id) => window.winotypo.readArticle(id), draft.id)).state !== 'deleted')
      throw new Error('Context deletion failed')
    if (errors.length) throw new Error(errors.join('\n'))
    console.log(
      JSON.stringify({
        articlesBefore: before.library.articles.length,
        originalTags: before.library.tags.length,
        categories: before.library.categories.length,
        tagPersisted: true,
        sidebarsHide: true,
        markdownUnchanged: true,
        richEditPreservedComments: true,
        packaged: !!process.env.WINOTYPO_EXECUTABLE,
        relativePortablePath: true,
        contextActions: true,
        summaryInsertion: true,
        headingsThroughH4: true,
        blockIconContrast: Number(ratio.toFixed(2)),
        toolbarIconContrast: Number(toolbarRatio.toFixed(2)),
        rendererErrors: errors,
      }),
    )
  } finally {
    await app.close()
  }
})().catch((error) => {
  console.error(error.stack)
  process.exitCode = 1
})
