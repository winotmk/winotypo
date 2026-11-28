const { _electron: electron } = require('playwright')
const fs = require('fs/promises'), path = require('path'), http = require('http')
const root = path.resolve(__dirname, '..')
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="600" viewBox="0 0 1600 600"><rect width="1600" height="600" fill="#303446"/><circle cx="1230" cy="150" r="76" fill="#e5c890"/><path d="M0 540 300 160 640 560 970 200 1380 600H0" fill="#51576d"/><path d="M350 600 790 220 1160 600M950 600 1350 300 1600 600" fill="#737994"/></svg>'
;(async () => {
  let requests = 0
  const server = http.createServer((request, response) => {
    requests++
    if (request.url !== '/cover.svg') { response.writeHead(404); response.end(); return }
    response.writeHead(200, { 'Content-Type': 'image/svg+xml' }); response.end(svg)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const imageUrl = 'http://127.0.0.1:' + server.address().port + '/cover.svg'
  const data = path.join(root, '.qa', 'cover-data-' + Date.now())
  await fs.mkdir(path.join(data, 'repository/posts'), { recursive: true })
  const original = '---\n# keep this comment\ntitle: 文章标题图\ndate: 2026-10-20\nimage: ' + imageUrl + '\ncustom: keep\ntags: [Markdown]\n---\n\n正文保持原样。\n\n## 写作时，只关心内容\n\n一张标题图，也是一篇文章的开场。\n'
  const originalFile = path.join(data, 'repository/posts/existing.md')
  await fs.writeFile(originalFile, original)
  async function launch() {
    return electron.launch({
      executablePath: process.env.WINOTYPO_EXECUTABLE || path.join(root, 'node_modules/electron/dist/electron.exe'),
      args: process.env.WINOTYPO_EXECUTABLE ? [] : [root],
      env: { ...process.env, WINOTYPO_DATA_DIR: data, WINOTYPO_HEADLESS: '1' },
    })
  }
  let app = await launch()
  const errors = []
  function observe(page) {
    page.setDefaultTimeout(20000)
    page.on('pageerror', (error) => errors.push(error.message))
  }
  async function loaded(page) {
    await page.waitForFunction(() => {
      const image = document.querySelector('.article-cover img')
      return image && image.complete && image.naturalWidth === 1600 && !image.hidden
    })
  }
  try {
    let page = await app.firstWindow(); observe(page)
    await loaded(page)
    if (await page.getByRole('textbox', { name: '标题图链接', exact: true }).inputValue() !== imageUrl)
      throw new Error('Existing image frontmatter was not read')
    const geometry = await page.evaluate(() => {
      const editor = document.querySelector('.editor-scroll'), cover = document.querySelector('.article-cover')
      return { editorWidth: editor.clientWidth, coverWidth: cover.getBoundingClientRect().width, coverLeft: cover.getBoundingClientRect().left, editorLeft: editor.getBoundingClientRect().left }
    })
    if (Math.abs(geometry.editorWidth - geometry.coverWidth) > 2 || Math.abs(geometry.coverLeft - geometry.editorLeft) > 2)
      throw new Error('Cover does not span the editor width')
    const existingId = (await page.evaluate(() => window.winotypo.library())).articles[0].id
    if ((await page.evaluate((id) => window.winotypo.readArticle(id), existingId)).raw !== original)
      throw new Error('Opening a cover rewrote Markdown')
    await page.getByRole('button', { name: 'MD', exact: true }).click()
    await loaded(page)
    await page.getByRole('button', { name: '可视化', exact: true }).click()
    await page.getByRole('button', { name: '新建文章', exact: true }).click()
    await page.waitForFunction(() => document.querySelector('.article-heading-input')?.value === '无标题文章')
    if (await page.locator('.article-cover').count()) throw new Error('An article without image still shows a cover')
    await page.getByRole('textbox', { name: '文章标题', exact: true }).fill('新文章')
    const fileInput = page.getByLabel('选择本地标题图', { exact: true })
    const upload = () => fileInput.setInputFiles({ name: 'cover.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) })
    await upload(); await loaded(page)
    await page.keyboard.press('Control+s')
    await pause(800)
    let draft = (await page.evaluate(() => window.winotypo.library())).articles.find((item) => !item.repoPath)
    const now = new Date(), prefix = String(now.getFullYear()).slice(-2) + String(now.getMonth() + 1).padStart(2, '0') + String(now.getDate()).padStart(2, '0')
    if (draft.filename !== prefix + '_新文章.md') throw new Error('New article filename does not match YYMMDD_title.md')
    draft = await page.evaluate((id) => window.winotypo.readArticle(id), draft.id)
    const localImage = await page.getByRole('textbox', { name: '标题图链接', exact: true }).inputValue()
    if (!localImage.startsWith('./assets/') || !draft.raw.includes('image: ' + localImage))
      throw new Error('Local cover was not saved in frontmatter')
    const bodyBefore = draft.raw.split('\n---\n')[1]
    await page.getByRole('button', { name: '移除标题图', exact: true }).click()
    await page.waitForFunction(() => !document.querySelector('.article-cover'))
    await page.keyboard.press('Control+s'); await pause(800)
    const removed = await page.evaluate((id) => window.winotypo.readArticle(id), draft.id)
    if (/^image:/m.test(removed.raw) || removed.raw.split('\n---\n')[1] !== bodyBefore)
      throw new Error('Removing the cover changed body content or retained image')
    const urlField = page.getByRole('textbox', { name: '标题图链接', exact: true })
    await urlField.fill(imageUrl); await urlField.press('Enter'); await loaded(page)
    await urlField.fill(imageUrl.replace('cover.svg', 'missing.svg')); await urlField.press('Enter')
    await page.getByText('标题图暂时无法显示', { exact: true }).waitFor()
    await upload(); await loaded(page)
    await page.keyboard.press('Control+s'); await pause(800)
    await page.getByRole('textbox', { name: '文章标题', exact: true }).fill('把灵感写成文章')
    await page.keyboard.press('Control+s'); await pause(800)
    await page.locator('.ProseMirror').click()
    await page.keyboard.type('一个舒服的编辑器，让注意力留在文字里。')
    await page.keyboard.press('Control+s'); await pause(800)
    await page.locator('.app-brand').click()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].showInactive())
    await page.mouse.move(10, 20)
    await page.locator('.editor-scroll').evaluate((element) => element.scrollTop = 0)
    await pause(650)
    const png = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage({}, { stayHidden: true, stayAwake: true })).toPNG().toString('base64'))
    await fs.writeFile(path.join(root, 'docs/cover-v0.4.0.png'), Buffer.from(png, 'base64'))
    await app.close()
    await new Promise((resolve) => server.close(resolve))
    app = await launch(); page = await app.firstWindow(); observe(page)
    await page.locator('.article-select').filter({ hasText: '把灵感写成文章' }).click()
    await loaded(page)
    if (await page.getByRole('textbox', { name: '标题图链接', exact: true }).inputValue() !== localImage)
      throw new Error('Local cover was not restored after restart')
    await page.locator('.article-select').filter({ hasText: '文章标题图' }).click()
    await loaded(page)
    if ((await fs.readFile(originalFile, 'utf8')) !== original) throw new Error('Repository article was changed')
    if (errors.length) throw new Error(JSON.stringify(errors))
    const result = { existingCover: true, localCover: true, linkEditing: true, removeCover: true, fullWidth: true, coverInSourceMode: true, restartRestored: true, remoteCacheOffline: true, filenameFormat: 'YYMMDD_title.md', errorPlaceholder: true, repositoryUnchanged: true, rendererErrors: errors, packaged: !!process.env.WINOTYPO_EXECUTABLE }
    await fs.writeFile(path.join(root, '.qa/cover-results.json'), JSON.stringify({ ...result, requests, geometry }, null, 2))
    console.log(JSON.stringify(result))
  } finally { await app.close(); server.close() }
})().catch((error) => { console.error(error.stack); process.exitCode = 1 })
