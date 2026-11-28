const { _electron: electron } = require('playwright')
const fs = require('node:fs/promises'),
  path = require('node:path'),
  http = require('node:http'),
  assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..'),
  pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
;(async () => {
  const server = http.createServer((request, response) => {
    const icon = request.url === '/icon.svg'
    response.writeHead(200, { 'Content-Type': 'image/svg+xml' })
    response.end(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${icon ? 16 : 560}" height="${icon ? 16 : 180}"><rect width="100%" height="100%" fill="#51576d"/><circle cx="80" cy="80" r="50" fill="#e5c890"/></svg>`,
    )
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + server.address().port
  const data = path.join(root, '.qa', 'workflow-data-' + Date.now())
  await fs.mkdir(path.join(data, 'repository/posts'), { recursive: true })
  const raw = `---\ntitle: 图文测试\ndate: 2026-10-20\nslug: 260301_博客内容总结\ntop: true\nweight: 1\ncategories: [工具, 随笔]\ntags: [Markdown]\ncustom: keep\n---\n\n### IOS-MoeMemos\nhttps://github.com/mudkipme/MoeMemos\n![first](${base}/one.svg)\n此客户端直接上架 iOS 商店，搜索即可下载。\n![second](${base}/two.svg)\n第二张图片之后的说明。\n\n行内 ![icon](${base}/icon.svg) 图标保留。\n\n最后一段。\n`
  const file = path.join(data, 'repository/posts/mixed.md')
  await fs.writeFile(file, raw)
  await fs.writeFile(
    path.join(data, 'repository/posts/other.md'),
    '---\ntitle: 另一篇\ndate: 2026-10-19\ncategories: [工具]\n---\n\nAnother article.\n',
  )
  await fs.writeFile(
    path.join(data, 'repository/posts/none.md'),
    '---\ntitle: 未分类文章\ndate: 2026-10-18\n---\n\nNo category.\n',
  )
  const app = await electron.launch({
    executablePath:
      process.env.WINOTYPO_EXECUTABLE || path.join(root, 'node_modules/electron/dist/electron.exe'),
    args: process.env.WINOTYPO_EXECUTABLE ? [] : [root],
    env: { ...process.env, WINOTYPO_DATA_DIR: data, WINOTYPO_HEADLESS: '1' },
  })
  const errors = []
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.locator('.ProseMirror').waitFor()
    const initial = await page.evaluate(() => window.winotypo.library())
    const id = initial.articles.find((a) => a.title === '图文测试').id
    const read = (articleId) => page.evaluate((id) => window.winotypo.readArticle(id), articleId || id)
    const cmText = async () => (await page.locator('.source-editor .cm-line').allTextContents()).join('\n')
    const mode = async (name) => {
      await page.getByRole('button', { name, exact: true }).click()
      await page.locator(name === 'MD' ? '.source-editor .cm-content' : '.ProseMirror').waitFor()
    }
    async function saved(check) {
      for (let i = 0; i < 100; i++) {
        const article = await read()
        if (check(article)) return article
        await pause(100)
      }
      throw new Error('Unexpected saved article state')
    }
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('.milkdown-image-block img')].filter((img) => img.naturalWidth === 560)
          .length === 2,
    )
    assert.equal(await page.locator('.milkdown-image-inline').count(), 1)
    const geometry = await page.evaluate(() => {
      const image = document.querySelector('.milkdown-image-block').getBoundingClientRect()
      const caption = [...document.querySelectorAll('.ProseMirror p')]
        .find((p) => p.textContent.includes('此客户端'))
        .getBoundingClientRect()
      return {
        imageBottom: image.bottom,
        textTop: caption.top,
        textLeft: caption.left,
        imageLeft: image.left,
      }
    })
    assert.ok(geometry.textTop >= geometry.imageBottom + 6, JSON.stringify(geometry))
    const address = page.locator('.published-address a')
    assert.match(await address.innerText(), /260301_博客内容总结/)
    assert.match(await address.getAttribute('href'), /%E5%8D%9A/)
    await mode('MD')
    await mode('可视化')
    await page.keyboard.press('Control+s')
    assert.equal((await read()).raw, raw, 'Opening or changing modes rewrote the original Markdown')
    const toggle = page.getByRole('switch', { name: '按分类显示', exact: true })
    await toggle.click()
    assert.equal(await page.locator('.article-category').count(), 3)
    const tools = page
      .locator('.article-category')
      .filter({ has: page.locator('summary > span', { hasText: /^工具$/ }) })
    assert.equal(await tools.locator('.article-select').count(), 2)
    await tools.locator('summary').click()
    await toggle.click()
    await toggle.click()
    assert.equal(await tools.getAttribute('open'), null)
    await page.getByRole('button', { name: '搜索文章', exact: true }).click()
    const search = page.getByRole('textbox', { name: '搜索文章内容与标签', exact: true })
    await search.fill('另一篇')
    await page.locator('.article-select').filter({ hasText: '另一篇' }).waitFor()
    await search.fill('')
    assert.equal(await tools.getAttribute('open'), null)
    await page.reload()
    await page.locator('.ProseMirror').waitFor()
    assert.equal(await toggle.getAttribute('aria-checked'), 'true')
    assert.equal(await tools.getAttribute('open'), null)
    await toggle.click()
    const tail = page.locator('.ProseMirror > p').last()
    await tail.click()
    await tail.press('End')
    await page.keyboard.insertText(' VISUAL_A')
    // Switch immediately, before Milkdown's normal 200 ms change notification.
    await mode('MD')
    assert.match(await cmText(), /VISUAL_A/)
    await page.keyboard.press('Control+z')
    await page.waitForFunction(
      () => !document.querySelector('.source-editor').textContent.includes('VISUAL_A'),
    )
    assert.equal(await cmText(), raw)
    await page.keyboard.press('Control+Shift+z')
    await page.waitForFunction(() =>
      document.querySelector('.source-editor').textContent.includes('VISUAL_A'),
    )
    const cm = page.locator('.source-editor .cm-content')
    await cm.click()
    await cm.press('Control+End')
    await page.keyboard.insertText(' SOURCE_B')
    await mode('可视化')
    await page.keyboard.press('Control+z')
    await page.waitForFunction(
      () =>
        !document.querySelector('.ProseMirror').textContent.includes('SOURCE_B') &&
        document.querySelector('.ProseMirror').textContent.includes('VISUAL_A'),
    )
    await page.keyboard.press('Control+z')
    await page.waitForFunction(() => !document.querySelector('.ProseMirror').textContent.includes('VISUAL_A'))
    await page.keyboard.press('Control+Shift+z')
    await page.waitForFunction(() => document.querySelector('.ProseMirror').textContent.includes('VISUAL_A'))
    await mode('MD')
    await page.keyboard.press('Control+Shift+z')
    await page.waitForFunction(() =>
      document.querySelector('.source-editor').textContent.includes('SOURCE_B'),
    )
    await page.locator('.article-select').filter({ hasText: '另一篇' }).click()
    await page.locator('.article-select').filter({ hasText: '图文测试' }).click()
    await cm.waitFor()
    await cm.click()
    await page.keyboard.press('Control+z')
    await page.waitForFunction(
      () =>
        !document.querySelector('.source-editor').textContent.includes('SOURCE_B') &&
        document.querySelector('.source-editor').textContent.includes('VISUAL_A'),
    )
    const nativeHistory = async (redo) =>
      app.evaluate(({ BrowserWindow }, redo) => {
        const window = BrowserWindow.getAllWindows()[0]
        window.showInactive()
        window.webContents.focus()
        const modifiers = redo ? ['control', 'shift'] : ['control']
        window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Z', modifiers })
        window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Z', modifiers })
      }, redo)
    await nativeHistory(true)
    await page.waitForFunction(() =>
      document.querySelector('.source-editor').textContent.includes('SOURCE_B'),
    )
    await nativeHistory(false)
    await page.waitForFunction(
      () =>
        !document.querySelector('.source-editor').textContent.includes('SOURCE_B') &&
        document.querySelector('.source-editor').textContent.includes('VISUAL_A'),
    )
    await mode('可视化')
    const latest = page.locator('.ProseMirror > p').last()
    await latest.click()
    await latest.press('End')
    await page.keyboard.insertText(' IMMEDIATE_C')
    await page.keyboard.press('Control+z')
    await page.waitForFunction(
      () => !document.querySelector('.ProseMirror').textContent.includes('IMMEDIATE_C'),
    )
    await latest.click()
    await latest.press('End')
    await page.keyboard.insertText(' METADATA_D')
    await page.getByRole('textbox', { name: '文章日期', exact: true }).fill('2026-10-21')
    const undoMenu = async () => {
      await page.locator('.menubar').getByRole('button', { name: '编辑', exact: true }).click()
      await page.locator('.dropdown').getByRole('button', { name: '撤销', exact: true }).click()
    }
    await undoMenu()
    await page.waitForFunction(() => document.querySelector('#article-date').value === '2026-10-20')
    assert.equal(
      await page.getByRole('textbox', { name: '文章日期', exact: true }).inputValue(),
      '2026-10-20',
    )
    assert.match(await page.locator('.ProseMirror').innerText(), /METADATA_D/)
    await undoMenu()
    await page.waitForFunction(
      () => !document.querySelector('.ProseMirror').textContent.includes('METADATA_D'),
    )
    const dateField = page.getByRole('textbox', { name: '文章日期', exact: true })
    await dateField.click()
    await dateField.press('Control+A')
    await page.keyboard.insertText('2026-10-22')
    await nativeHistory(false)
    await page.waitForFunction(() => document.querySelector('#article-date').value === '2026-10-20')
    await page.keyboard.press('Control+s')
    await saved((a) => a.raw.includes('VISUAL_A') && !a.raw.includes('SOURCE_B'))
    await toggle.click()
    if ((await tools.getAttribute('open')) === null) await tools.locator('summary').click()
    await page.locator('.editor-scroll').evaluate((el) => (el.scrollTop = 0))
    await page.mouse.move(5, 35)
    await pause(500)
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
    await fs.writeFile(path.join(root, 'docs/workflow-v' + (process.env.WINOTYPO_QA_VERSION || '0.7.0') + '.png'), Buffer.from(png, 'base64'))
    await toggle.click()
    await page.getByRole('button', { name: '新建文章', exact: true }).click()
    await page.waitForFunction(() => document.querySelector('.article-heading-input')?.value === '无标题文章')
    await page.getByRole('textbox', { name: '文章标题', exact: true }).fill('待清理草稿')
    await page.keyboard.press('Control+s')
    await page.locator('.article-select').filter({ hasText: '待清理草稿' }).waitFor()
    await pause(500)
    const draft = (await page.evaluate(() => window.winotypo.library())).articles.find(
      (a) => a.title === '待清理草稿',
    )
    async function context(title) {
      await page.locator('.article-select').filter({ hasText: title }).click({ button: 'right' })
      return page.getByRole('menu', { name: '文章操作', exact: true })
    }
    await (await context('待清理草稿')).getByRole('menuitem', { name: '移入回收站…', exact: true }).click()
    await page
      .getByRole('dialog', { name: '删除这篇文章？', exact: true })
      .getByRole('button', { name: '移入回收站', exact: true })
      .click()
    await (await context('待清理草稿')).getByRole('menuitem', { name: '彻底删除…', exact: true }).click()
    const purge = page.getByRole('dialog', { name: '彻底删除本地副本？', exact: true })
    await purge.getByRole('button', { name: '取消', exact: true }).click()
    assert.equal((await read(draft.id)).state, 'deleted')
    await (await context('待清理草稿')).getByRole('menuitem', { name: '彻底删除…', exact: true }).click()
    await purge.getByRole('button', { name: '彻底删除', exact: true }).click()
    await purge.waitFor({ state: 'hidden' })
    assert.ok(!(await page.evaluate(() => window.winotypo.library())).articles.some((a) => a.id === draft.id))
    await page.getByRole('button', { name: '全部', exact: true }).click()
    await (await context('图文测试')).getByRole('menuitem', { name: '移入回收站…', exact: true }).click()
    await page
      .getByRole('dialog', { name: '删除这篇文章？', exact: true })
      .getByRole('button', { name: '移入回收站', exact: true })
      .click()
    const pending = await context('图文测试')
    assert.equal(await pending.getByRole('menuitem', { name: '彻底删除…', exact: true }).count(), 0)
    await pending.getByRole('menuitem', { name: '推送删除…', exact: true }).click()
    await page.getByRole('dialog', { name: '选择本次推送的文章', exact: true }).waitFor()
    assert.equal(await page.locator('.push-selection input:checked').count(), 1)
    assert.equal(await fs.readFile(file, 'utf8'), raw)
    assert.deepEqual(errors, [])
    const result = {
      groupedLibrary: true,
      groupingAndCollapsePersist: true,
      searchExpandsGroups: true,
      chineseUrlDisplay: true,
      actualUrlEncoded: true,
      standaloneImageSpacing: true,
      inlineIconsPreserved: true,
      openingDoesNotRewrite: true,
      immediateModeSwitchRetainsText: true,
      crossModeUndoRedo: true,
      tabUndoHistory: true,
      immediateVisualUndo: true,
      nativeUndoRedo: true,
      metadataAndBodyUndoOrder: true,
      focusedInputNativeUndo: true,
      localTrashPurgeAndCancel: true,
      remoteDeleteRequiresPush: true,
      repositoryUnchanged: true,
      rendererErrors: errors,
      geometry,
      packaged: !!process.env.WINOTYPO_EXECUTABLE,
    }
    await fs.writeFile(path.join(root, '.qa/workflow-results.json'), JSON.stringify(result, null, 2))
    console.log(JSON.stringify(result))
  } catch (error) {
    await fs.writeFile(path.join(root, '.qa/workflow-failure.txt'), error.stack || String(error))
    throw error
  } finally {
    await app.close()
    await new Promise((resolve) => server.close(resolve))
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
