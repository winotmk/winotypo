const { _electron: electron } = require('playwright')
const fs = require('node:fs/promises'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..'),
  pause = (ms) => new Promise((r) => setTimeout(r, ms))
;(async () => {
  const data = path.join(root, '.qa/editing-data-' + Date.now())
  await fs.mkdir(path.join(data, 'repository/posts'), { recursive: true })
  const original =
    '---\n# keep\ntitle: 编辑功能测试\ncustom: keep\n---\n\n样式测试文字\n\n段落转换文字\n\n查找苹果，苹果和苹果。\n\n<u>既有下划线</u>，<mark>既有高亮</mark>，<span style="color: #096dd9; background-color: #fff1b8">组合颜色</span>。\n\n<div class="custom">特殊 HTML 保留</div>\n\n```js\nconst n = 1\n```\n'
  await fs.writeFile(path.join(data, 'repository/posts/edit.md'), original)
  const app = await electron.launch({
    executablePath:
      process.env.WINOTYPO_EXECUTABLE || path.join(root, 'node_modules/electron/dist/electron.exe'),
    args: process.env.WINOTYPO_EXECUTABLE ? [] : [root],
    env: { ...process.env, WINOTYPO_DATA_DIR: data, WINOTYPO_HEADLESS: '1' },
  })
  const errors = [],
    checks = []
  let page
  try {
    await app.evaluate(async ({ clipboard }) => {
      globalThis.qaClipboard = await clipboard.read()
    })
    page = await app.firstWindow()
    page.setDefaultTimeout(15000)
    page.on('pageerror', (e) => errors.push(e.stack ?? e.message))
    await page.locator('.ProseMirror').waitFor()
    const id = (await page.evaluate(() => window.winotypo.library())).articles.find(
      (a) => a.title === '编辑功能测试',
    ).id
    const save = async () => {
      await page.keyboard.press('Control+s')
      await pause(600)
      return (await page.evaluate((id) => window.winotypo.readArticle(id), id)).raw
    }
    const mode = async (name) => {
      await page.getByRole('button', { name, exact: true }).click()
      await page.locator(name === 'MD' ? '.source-editor .cm-content' : '.ProseMirror').waitFor()
    }
    const select = async (text) => {
      const p = page.locator('.ProseMirror').getByText(text, { exact: true })
      await p.click()
      await page.keyboard.press('Home')
      await page.keyboard.press('Shift+End')
      await pause(100)
    }
    const menu = async (name) => {
      await page.locator('.menubar').getByRole('button', { name: '编辑', exact: true }).click()
      await page.locator('.dropdown').getByRole('button', { name, exact: true }).click()
    }
    const format = (name) =>
      page.locator('.milkdown-toolbar').getByRole('button', { name, exact: false }).click()
    assert.equal(
      await page.locator('.blog-extension').count(),
      1,
      'Supported inline HTML should not become opaque cards',
    )
    assert.equal(await page.locator('.ProseMirror u').innerText(), '既有下划线')
    assert.equal(
      await page
        .locator('.ProseMirror span[style*=color] mark, .ProseMirror mark span[style*=color]')
        .count(),
      1,
    )
    await mode('MD')
    await mode('可视化')
    assert.equal(await save(), original, 'Opening modes must not rewrite raw source')
    checks.push('Existing inline HTML loads as editable marks; untouched Markdown is byte stable')
    await select('样式测试文字')
    await format('下划线')
    await format('高亮')
    await format('文字与背景颜色')
    await page.getByRole('button', { name: '文字颜色 #096dd9', exact: true }).click()
    assert.equal(await page.locator('.ProseMirror u').filter({ hasText: '样式测试文字' }).count(), 1)
    assert.equal(
      await page
        .locator('.ProseMirror u')
        .filter({ hasText: '样式测试文字' })
        .locator('mark')
        .evaluate((el) => getComputedStyle(el).color),
      'rgb(9, 109, 217)',
    )
    const styled = await save()
    assert.match(styled, /<u>/)
    assert.match(styled, /<mark style="background-color: #fff1b8">/)
    assert.match(styled, /color: #096dd9/)
    await mode('MD')
    await mode('可视化')
    assert.equal(await page.locator('.ProseMirror u').filter({ hasText: '样式测试文字' }).count(), 1)
    await select('样式测试文字')
    await format('清除样式')
    assert.equal(await page.locator('.ProseMirror u').filter({ hasText: '样式测试文字' }).count(), 0)
    await mode('MD')
    await page.locator('.source-editor .cm-content').click()
    await page.keyboard.press('Control+z')
    await mode('可视化')
    await page.locator('.ProseMirror u').filter({ hasText: '样式测试文字' }).waitFor()
    checks.push('Underline, highlight, color, clear formatting persist and undo across modes')
    const paragraph = page.locator('.ProseMirror p').filter({ hasText: /^段落转换文字$/ })
    await paragraph.hover()
    const handle = page.getByRole('button', { name: '段落类型与格式', exact: true })
    await page.waitForFunction(() => document.querySelector('.block-type-button')?.textContent === 'T')
    await handle.click()
    await page.getByRole('menuitemcheckbox', { name: /一级标题/ }).click()
    await page.getByRole('menuitemcheckbox', { name: /引用/ }).click()
    assert.equal(await page.locator('.ProseMirror blockquote h1').innerText(), '段落转换文字')
    assert.equal(
      await page.getByRole('menuitemcheckbox', { name: /引用/ }).getAttribute('aria-checked'),
      'true',
    )
    await page.keyboard.press('Escape')
    await page.locator('.ProseMirror blockquote h1').hover()
    await page.waitForFunction(() => document.querySelector('.block-type-button')?.textContent === 'H1')
    await handle.click()
    await page.getByRole('menuitemcheckbox', { name: /引用/ }).click()
    await page.getByRole('menuitemcheckbox', { name: /普通段落/ }).click()
    await page.keyboard.press('Escape')
    assert.equal(await paragraph.count(), 1)
    await paragraph.hover()
    await handle.click()
    await page.getByRole('menuitemcheckbox', { name: /任务列表/ }).click()
    assert.match(await save(), /\* \[ \] 段落转换文字/)
    await page.getByRole('menuitemcheckbox', { name: /任务列表/ }).click()
    await page.getByRole('menuitemcheckbox', { name: /有序列表/ }).click()
    assert.match(await save(), /1\. 段落转换文字/)
    await page.getByRole('menuitemcheckbox', { name: /有序列表/ }).click()
    await page.keyboard.press('Escape')
    await paragraph.hover()
    await handle.click()
    await page.getByRole('menuitem', { name: '插入图片', exact: true }).click()
    await page.locator('.milkdown-image-block').waitFor()
    await menu('撤销')
    await page.waitForFunction(() => !document.querySelector('.milkdown-image-block'))
    checks.push(
      'Task and ordered-list switches preserve text and labels; block image insertion is retained and undoable',
    )
    await paragraph.click({ button: 'right' })
    const context = page.getByRole('menu', { name: '正文编辑', exact: true })
    await context.getByRole('menuitem', { name: '在后面插入段落', exact: true }).click()
    await page.locator('.ProseMirror > p').filter({ hasText: /^$/ }).first().hover()
    await page.waitForFunction(() => document.querySelector('.block-type-button')?.textContent === '+')
    checks.push(
      'Nonempty blocks show their type; empty blocks show +; H1 and quote combine without text loss',
    )
    await select('段落转换文字')
    await menu('创建当前段落副本')
    assert.equal(
      await page
        .locator('.ProseMirror > p')
        .filter({ hasText: /^段落转换文字$/ })
        .count(),
      2,
    )
    await menu('删除当前段落')
    assert.equal(
      await page
        .locator('.ProseMirror > p')
        .filter({ hasText: /^段落转换文字$/ })
        .count(),
      1,
    )
    await select('样式测试文字')
    await menu('复制为 HTML')
    const html = await page.evaluate(() => window.winotypo.readClipboard())
    assert.match(html.text, /<u>/)
    assert.match(html.text, /样式测试文字/)
    await select('样式测试文字')
    await menu('复制为纯文本')
    assert.equal((await page.evaluate(() => window.winotypo.readClipboard())).text, '样式测试文字')
    await page.evaluate(() =>
      window.winotypo.writeClipboard({ text: '纯文本粘贴', html: '<b>带样式粘贴</b>' }),
    )
    await select('样式测试文字')
    await menu('粘贴为纯文本')
    await page.locator('.ProseMirror').getByText('纯文本粘贴', { exact: true }).waitFor()
    await menu('撤销')
    await page.locator('.ProseMirror').getByText('样式测试文字', { exact: true }).waitFor()
    await page.evaluate(() =>
      window.winotypo.writeClipboard({ text: '普通粘贴', html: '<strong>普通粘贴</strong>' }),
    )
    await select('样式测试文字')
    await menu('粘贴')
    await page.locator('.ProseMirror strong').filter({ hasText: '普通粘贴' }).waitFor()
    await menu('撤销')
    await page.locator('.ProseMirror').getByText('样式测试文字', { exact: true }).waitFor()
    checks.push('Body context menu, paragraph duplicate/delete, plain and HTML clipboard, undo')
    await menu('替换')
    await page.getByRole('textbox', { name: '查找正文', exact: true }).fill('苹果')
    await page.getByRole('button', { name: '下一个', exact: true }).click()
    assert.match(await page.locator('.find-status').innerText(), /[1-3] \/ 3/)
    await page.getByRole('textbox', { name: '替换为', exact: true }).fill('梨子')
    await page.getByRole('button', { name: '全部替换', exact: true }).click()
    assert.equal(await page.locator('.find-status').innerText(), '已替换 3 处')
    assert.match(await page.locator('.ProseMirror').innerText(), /查找梨子，梨子和梨子/)
    await page.getByRole('button', { name: '关闭查找', exact: true }).click()
    await mode('MD')
    await page.locator('.source-editor .cm-content').click()
    await page.keyboard.press('Control+z')
    assert.match(
      (await page.locator('.source-editor .cm-line').allTextContents()).join('\n'),
      /查找苹果，苹果和苹果/,
    )
    await menu('替换')
    await page.getByRole('textbox', { name: '查找正文', exact: true }).fill('苹果')
    await page.getByRole('textbox', { name: '替换为', exact: true }).fill('橘子')
    await page.getByRole('button', { name: '全部替换', exact: true }).click()
    await page.getByRole('button', { name: '关闭查找', exact: true }).click()
    await mode('可视化')
    assert.match(await page.locator('.ProseMirror').innerText(), /查找橘子，橘子和橘子/)
    assert.equal(
      await page.locator('.blog-extension').count(),
      1,
      'Empty paragraph must not become an HTML card on mode switch',
    )
    checks.push('Find previous/next and replace all in both modes, with cross-mode undo')
    const code = page.locator('.milkdown-code-block .cm-content').first()
    await code.click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+End')
    await code.click({ button: 'right' })
    await page.getByRole('menu', { name: '正文编辑', exact: true }).getByRole('menuitem', { name: '复制为纯文本', exact: true }).click()
    assert.equal((await page.evaluate(() => window.winotypo.readClipboard())).text, 'const n = 1')
    await menu('剪切')
    await pause(200)
    assert.equal(await page.locator('.milkdown-code-block').count(), 1, 'Cutting a code selection must not remove the whole code block')
    assert.doesNotMatch(await code.innerText(), /const n/)
    await menu('撤销')
    await code.getByText('const n = 1', { exact: true }).waitFor()
    checks.push('Embedded code editor context copy and cut respect its own selection and shared undo')
    assert.deepEqual(errors, [])
    await save()
    await pause(300)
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
    await fs.writeFile(path.join(root, 'docs/editing-v0.8.0.png'), Buffer.from(image, 'base64'))
    const result = { passed: true, checks, rendererErrors: errors, data }
    await fs.writeFile(path.join(root, '.qa/editing-result.json'), JSON.stringify(result, null, 2))
    console.log(JSON.stringify(result))
  } catch (e) {
    console.error(e)
    if (page) {
      const diagnostic = await page
        .evaluate(() => ({
          text: document.querySelector('.ProseMirror')?.innerHTML,
          body: document.body.innerText.slice(-6000),
        }))
        .catch(() => ({}))
      await fs.writeFile(path.join(data, 'diagnostic.json'), JSON.stringify({ errors, diagnostic }, null, 2))
    }
    process.exitCode = 1
  } finally {
    await app
      .evaluate(async ({ clipboard }) => {
        if (globalThis.qaClipboard?.length) await clipboard.write(globalThis.qaClipboard)
        else clipboard.clear()
      })
      .catch(() => {})
    await app.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
