import { listPackage, extractFile } from '@electron/asar'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const { version } = JSON.parse(await fs.readFile('package.json', 'utf8'))
const mac = process.platform === 'darwin'
const root = path.resolve(process.env.WINOTYPO_PACKAGE_DIR || `release/v${version}/win-unpacked`)
const contents = mac ? path.join(root, 'Contents') : root
const resources = path.join(contents, mac ? 'Resources' : 'resources')
const documentation = mac ? resources : root
const archive = path.join(resources, 'app.asar')
const entries = listPackage(archive).map((entry) => entry.replaceAll('\\', '/').replace(/^\//, ''))
const roots = [...new Set(entries.map((entry) => entry.split('/')[0]))].sort()
if (roots.some((entry) => !['assets', 'node_modules', 'out', 'package.json'].includes(entry)))
  throw new Error('Unexpected application files: ' + roots.join(', '))
for (const forbidden of ['test.md', '.env', 'data', 'credentials', '.qa'])
  if (entries.some((entry) => entry === forbidden || entry.startsWith(forbidden + '/')))
    throw new Error('Private workspace data was included: ' + forbidden)
const bundles = entries.filter((entry) => entry.startsWith('out/') && /\.(cjs|js|css|html)$/.test(entry))
for (const file of bundles) {
  const source = await fs.readFile(file)
  if (!source.equals(extractFile(archive, path.normalize(file))))
    throw new Error('Outdated packaged build: ' + file)
}
const gitRoot = path.join(resources, 'app.asar.unpacked/node_modules/dugite/git')
const gitExecutable = path.join(gitRoot, mac ? 'bin/git' : 'cmd/git.exe')
const git = spawnSync(gitExecutable, ['--version'], {
  encoding: 'utf8',
  windowsHide: true,
})
if (git.status !== 0) throw new Error('Bundled Git failed: ' + git.stderr)
const ssh = spawnSync(mac ? '/usr/bin/ssh' : path.join(gitRoot, 'usr/bin/ssh.exe'), ['-V'], {
  encoding: 'utf8',
  windowsHide: true,
})
if (ssh.status !== 0) throw new Error('SSH failed: ' + ssh.stderr)
if (mac) {
  const signature = spawnSync('codesign', ['--verify', '--deep', '--strict', root], { encoding: 'utf8' })
  if (signature.status !== 0) throw new Error('Invalid macOS signature: ' + signature.stderr)
  for (const binary of [path.join(contents, 'MacOS/Winotypo'), gitExecutable]) {
    const architecture = spawnSync('lipo', ['-archs', binary], { encoding: 'utf8' })
    const expected = process.arch === 'arm64' ? 'arm64' : 'x86_64'
    if (architecture.status !== 0 || !architecture.stdout.trim().split(/\s+/).includes(expected))
      throw new Error('Incorrect macOS architecture for ' + binary)
  }
}
await fs.access(path.join(documentation, '使用说明.md'))
await fs.access(path.join(documentation, 'LICENSE'))
for (const file of ['themes.md', 'markdown-compatibility.md', 'winotypo.png'])
  if (!(await fs.readFile('docs/' + file)).equals(await fs.readFile(path.join(documentation, 'docs', file))))
    throw new Error('Missing or outdated documentation: ' + file)
for (const file of [...(await fs.readdir('assets/themes/licenses')), 'sources.json']) {
  const original = file === 'sources.json' ? 'assets/themes/sources.json' : 'assets/themes/licenses/' + file
  if (
    !(await fs.readFile(original)).equals(
      await fs.readFile(path.join(documentation, 'licenses/themes', file)),
    )
  )
    throw new Error('Missing or outdated theme provenance/license: ' + file)
}
console.log(
  JSON.stringify({
    roots,
    verifiedBundles: bundles.length,
    git: git.stdout.trim(),
    ssh: ssh.stderr.trim(),
    privateDataExcluded: true,
    themeLicensesIncluded: true,
  }),
)
