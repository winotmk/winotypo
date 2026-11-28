const { _electron: electron } = require('playwright')
const fs = require('fs/promises'),
  path = require('path'),
  assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..'),
  pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
;(async () => {
  const data = path.join(root, '.qa', 'revert-data-' + Date.now())
  const original = '---\ntitle: 回退测试\ndate: 2026-10-20\ntags: [A]\ncustom: keep\n---\n\nOriginal body\n'
  const secondRaw = '---\ntitle: 另一篇文章\ndate: 2026-10-19\n---\n\nSecond body\n'
  await fs.mkdir(path.join(data, 'repository/posts'), { recursive: true })
  await fs.writeFile(path.join(data, 'repository/posts/one.md'), original)
  await fs.writeFile(path.join(data, 'repository/posts/two.md'), secondRaw)
  const app = await electron.launch({
    executablePath:
      process.env.WINOTYPO_EXECUTABLE || path.join(root, 'node_modules/electron/dist/electron.exe'),
    args: process.env.WINOTYPO_EXECUTABLE ? [] : [root],
    env: { ...process.env, WINOTYPO_DATA_DIR: data, WINOTYPO_HEADLESS: '1' },
  })
  const errors = [],
    requests = []
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(15000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (request) => {
      if (/^https?:/.test(request.url())) requests.push(request.url())
    })
    await page.locator('.article-select').filter({ hasText: '回退测试' }).click()
    const initialLibrary = await page.evaluate(() => window.winotypo.library())
    const id = initialLibrary.articles.find((a) => a.title === '回退测试').id
    const second = initialLibrary.articles.find((a) => a.title === '另一篇文章').id
    const read = () => page.evaluate((id) => window.winotypo.readArticle(id), id)
    async function saved(check) {
      for (let i = 0; i < 100; i++) {
        const article = await read()
        if (check(article)) return article
        await pause(100)
      }
      throw new Error('Saved article did not reach expected state')
    }
    async function menu(name, item) {
      await page.locator('.menubar').getByRole('button', { name, exact: true }).click()
      const button = page.locator('.dropdown').getByRole('button', { name: item, exact: true })
      if (await button.isDisabled()) throw new Error(item + ' unexpectedly disabled')
      await button.click()
    }
    async function context(title) {
      await page.locator('.article-select').filter({ hasText: title }).click({ button: 'right' })
      return page.getByRole('menu', { name: '文章操作', exact: true })
    }
    const cm = page.locator('.source-editor .cm-content')
    await page.getByRole('button', { name: 'MD', exact: true }).click()
    await cm.click()
    await cm.press('Control+End')
    await page.keyboard.insertText(' Undo-redo-test')
    await saved((a) => a.raw.includes('Undo-redo-test'))
    await menu('编辑', '撤销')
    await saved((a) => a.raw === original)
    await menu('编辑', '重做')
    await saved((a) => a.raw.includes('Undo-redo-test'))
    await (await context('回退测试')).getByRole('menuitem', { name: '重命名…', exact: true }).click()
    const rename = page.getByRole('dialog', { name: '重命名文章', exact: true })
    await rename.getByLabel('新文章标题', { exact: true }).fill('已修改文章')
    await rename.getByLabel('Markdown 文件名', { exact: true }).fill('changed-name.md')
    await rename.getByRole('button', { name: '保存名称', exact: true }).click()
    await rename.waitFor({ state: 'hidden' })
    const imageBytes = [...(await fs.readFile(path.join(root, 'assets/icon.png')))]
    const image = await page.evaluate(
      async ({ id, bytes }) => window.winotypo.importImage(id, 'cover.png', new Uint8Array(bytes)),
      { id, bytes: imageBytes },
    )
    const renamed = await read()
    const discarded =
      renamed.raw
        .replace('tags: [A]', 'tags: [Changed]')
        .replace('\n---\n', '\ntop: true\nimage: ' + image + '\n---\n') + '\nLast local edit\n'
    await cm.click()
    await cm.press('Control+A')
    await page.keyboard.insertText(discarded)
    await saved((a) => a.raw === discarded)
    await menu('文章', '回退到仓库版本…')
    const dialog = page.getByRole('dialog', { name: '回退到仓库版本？', exact: true })
    await dialog.waitFor()
    assert.match(await dialog.innerText(), /changed-name.md → one.md/)
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    assert.equal((await read()).raw, discarded)
    await (
      await context('已修改文章')
    )
      .getByRole('menuitem', { name: '回退到仓库版本…', exact: true })
      .click()
    await dialog.waitFor()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].showInactive())
    await pause(350)
    const png = await app.evaluate(async ({ BrowserWindow }) =>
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
      path.join(root, 'docs/revert-v' + (process.env.WINOTYPO_QA_VERSION || '0.6.0') + '.png'),
      Buffer.from(png, 'base64'),
    )
    await dialog.getByRole('button', { name: '确认回退', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    const restored = await saved((a) => a.raw === original && a.state === 'synced')
    assert.equal(restored.filename, 'one.md')
    assert.deepEqual(restored.tags, ['A'])
    assert.equal(restored.pinned, false)
    assert.equal((await cm.locator('.cm-line').allTextContents()).join('\n'), original)
    let popup = await context('回退测试')
    assert.equal(
      await popup.getByRole('menuitem', { name: '回退到仓库版本…', exact: true }).isDisabled(),
      true,
    )
    await page.keyboard.press('Escape')
    const snapshots = await page.evaluate((id) => window.winotypo.history(id), id)
    const contents = await Promise.all(
      snapshots.map((item) => fs.readFile(path.join(data, 'history', id, item.name), 'utf8')),
    )
    const index = contents.indexOf(discarded)
    assert.ok(index >= 0, 'Latest discarded content was not retained')
    await menu('文章', '本地历史')
    const history = page.getByRole('dialog', { name: '本地历史', exact: true })
    await history.locator('.history-list button').nth(index).click()
    await history.waitFor({ state: 'hidden' })
    await saved((a) => a.raw === discarded && a.state === 'modified')
    await page.waitForFunction(() => document.querySelector('.article-cover img')?.naturalWidth > 0)
    assert.deepEqual(
      await fs.readFile(path.join(data, 'workspace', id, image.replace(/^\.\//, ''))),
      Buffer.from(imageBytes),
    )
    await page.locator('.article-select').filter({ hasText: '另一篇文章' }).click()
    await cm.waitFor()
    // The context target can differ from the active tab; reverting it must not replace the active editor.
    popup = await context('已修改文章')
    await popup.getByRole('menuitem', { name: '回退到仓库版本…', exact: true }).click()
    await dialog.getByRole('button', { name: '确认回退', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal((await read()).raw, original)
    assert.equal((await page.evaluate((id) => window.winotypo.readArticle(id), second)).raw, secondRaw)
    assert.match(await cm.innerText(), /Second body/)
    await menu('文件', '新建文章')
    await page.locator('.menubar').getByRole('button', { name: '文章', exact: true }).click()
    assert.equal(
      await page
        .locator('.dropdown')
        .getByRole('button', { name: '回退到仓库版本…', exact: true })
        .isDisabled(),
      true,
    )
    await page.keyboard.press('Escape')
    assert.equal(await fs.readFile(path.join(data, 'repository/posts/one.md'), 'utf8'), original)
    assert.deepEqual(errors, [])
    assert.deepEqual(requests, [])
    const result = {
      sourceUndoRedo: true,
      topMenu: true,
      contextMenu: true,
      cancelPreservesEdits: true,
      restoresContentMetadataAndFilename: true,
      latestHistoryRetained: true,
      historyRecoveryWithImages: true,
      nonActiveArticle: true,
      syncedAndDraftDisabled: true,
      repositoryUnchanged: true,
      rendererErrors: errors,
      externalRequests: requests.length,
      packaged: !!process.env.WINOTYPO_EXECUTABLE,
    }
    await fs.writeFile(path.join(root, '.qa/revert-results.json'), JSON.stringify(result, null, 2))
    console.log(JSON.stringify(result))
  } catch (error) {
    await fs.writeFile(path.join(root, '.qa/revert-failure.txt'), String(error.stack || error))
    throw error
  } finally {
    await app.close()
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
