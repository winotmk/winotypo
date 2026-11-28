// Explicitly run to update vendored sources. Normal builds never access the network.
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { parse as parseJson } from 'jsonc-parser'
import { parse as parseYaml } from 'yaml'

const require = createRequire(import.meta.url)
const directory = path.resolve('assets/themes/upstream')
const sources = {
  githubUi: [
    'primer/github-vscode-theme',
    'cd78e5e4e7bcf132a6f428ae0f32264bb1b729cf',
    'LICENSE',
    ['src/classic/theme.js', 'src/classic/process.js', 'src/classic/primer.js', 'src/classic/colors.json'],
  ],
  catppuccin: ['catppuccin/palette', '07d02aa110ef9eb7e7427afca5c73ba9cf7f8ebd', 'LICENSE', ['palette.json']],
  nord: [
    'nordtheme/visual-studio-code',
    '8ead09822c02d0d49d0f764104505e5a34d3689f',
    'license',
    ['themes/nord-color-theme.json'],
  ],
  dracula: [
    'dracula/visual-studio-code',
    'b50e62e320906d5f57a8bf05fd6ddf23b890d6dd',
    'LICENSE',
    ['src/dracula.yml'],
  ],
  githubMarkdown: [
    'sindresorhus/github-markdown-css',
    '7f38dcb9054bc5d860fac65291f5c98fef47932c',
    'license',
    ['github-markdown-light.css', 'github-markdown-dark.css'],
  ],
  sakura: [
    'oxalorg/sakura',
    '1eab9fd871abc74ec74d1a6f18ee56148f5a4b8f',
    'LICENSE.txt',
    ['css/sakura.css', 'css/sakura-dark.css'],
  ],
  modest: ['markdowncss/modest', 'f16599c66745808b363f0797d4e89a7d3e7c6e73', 'LICENSE', ['css/modest.css']],
  solarized: ['altercation/solarized', '62f656a02f93c5190a8753159e34b385588d5ff3', 'LICENSE', ['README.md']],
  radix: [
    'radix-ui/colors',
    'dbdb85470547c7d34b9001f48fddb08ded335979',
    'LICENSE',
    ['src/light.ts', 'src/dark.ts'],
  ],
}
const manifest = []
await fs.mkdir('assets/themes/licenses', { recursive: true })
for (const [id, [repository, commit, licenseFile, files]] of Object.entries(sources)) {
  const localFiles = {}
  for (const file of [licenseFile, ...files]) {
    const url = `https://raw.githubusercontent.com/${repository}/${commit}/${file}`
    const destination = path.join(directory, id, file)
    const response = process.argv.includes('--offline') ? null : await fetch(url)
    if (response && !response.ok) throw new Error(`${response.status}: ${url}`)
    const content = response ? await response.text() : await fs.readFile(destination, 'utf8')
    await fs.mkdir(path.dirname(destination), { recursive: true })
    await fs.writeFile(destination, content)
    if (file === licenseFile) {
      if (!content.includes('MIT') && !content.includes('Permission is hereby granted'))
        throw new Error('Review unexpected license: ' + repository)
      await fs.writeFile(`assets/themes/licenses/${id}.txt`, content)
    }
    localFiles[file] = createHash('sha256').update(content).digest('hex')
  }
  manifest.push({ id, repository, commit, license: 'MIT', licenseFile, files: localFiles })
}
await fs.writeFile(path.join(directory, 'githubUi', 'package.json'), '{"type":"commonjs"}\n')
const getTheme = require(path.join(directory, 'githubUi/src/classic/theme.js'))
const palette = JSON.parse(await fs.readFile(path.join(directory, 'catppuccin/palette.json'), 'utf8'))
const nord = parseJson(await fs.readFile(path.join(directory, 'nord/themes/nord-color-theme.json'), 'utf8'))
const dracula = parseYaml(await fs.readFile(path.join(directory, 'dracula/src/dracula.yml'), 'utf8'), {
  logLevel: 'silent',
})
const presets = []
function fromWorkbench(id, name, dark, source, colors) {
  const first = (...keys) => {
    const key = keys.find((key) => colors[key])
    if (!key) throw new Error(name + ': missing color ' + keys.join(', '))
    return { key, value: colors[key] }
  }
  const mapping = {
    paper: first('editor.background'),
    chrome: first('titleBar.activeBackground', 'sideBar.background', 'editor.background'),
    side: first('sideBar.background', 'editor.background'),
    panel: first('editorWidget.background', 'sideBar.background', 'editor.background'),
    text: first('editor.foreground', 'foreground'),
    muted: first('descriptionForeground', 'foreground', 'editor.foreground'),
    line: first('panel.border', 'editorGroup.border', 'sideBar.border'),
    hover: first('list.hoverBackground', 'list.activeSelectionBackground'),
    selection: first('list.activeSelectionBackground', 'editor.selectionBackground'),
    success: first('gitDecoration.addedResourceForeground', 'terminal.ansiGreen'),
    button: first('button.background'),
    'button-text': first('button.foreground'),
    red: first('errorForeground', 'editorError.foreground', 'terminal.ansiRed'),
    accent: first('textLink.foreground', 'progressBar.background', 'focusBorder'),
    'selection-text': first('list.activeSelectionForeground', 'editor.foreground'),
    tabs: dark ? first('editor.background') : first('sideBar.background', 'editor.background'),
    'active-tab': dark
      ? first('editorWidget.background', 'titleBar.activeBackground')
      : first('editor.background'),
  }
  if (dark) {
    const color = require('color')
    const backgrounds = [
      'editor.background',
      'sideBar.background',
      'editorWidget.background',
      'titleBar.activeBackground',
      'tab.activeBackground',
      'editorGroupHeader.tabsBackground',
      'activityBar.background',
    ]
      .filter((key) => colors[key])
      .sort((a, b) => color(colors[a]).luminosity() - color(colors[b]).luminosity())
    mapping.tabs = { key: backgrounds[0], value: colors[backgrounds[0]] }
    mapping['active-tab'] = { key: backgrounds.at(-1), value: colors[backgrounds.at(-1)] }
  }
  presets.push({
    id,
    name,
    dark,
    source,
    colors: Object.fromEntries(Object.entries(mapping).map(([key, item]) => [key, item.value])),
    mapping: Object.fromEntries(Object.entries(mapping).map(([key, item]) => [key, item.key])),
  })
}
fromWorkbench(
  'github-light',
  'GitHub Light',
  false,
  'githubUi',
  getTheme({ style: 'light', name: 'GitHub Light' }).colors,
)
fromWorkbench(
  'github-dark',
  'GitHub Dark',
  true,
  'githubUi',
  getTheme({ style: 'dark', name: 'GitHub Dark' }).colors,
)
for (const flavor of ['latte', 'mocha']) {
  const p = palette[flavor]
  const mapping = {
    paper: 'base',
    chrome: 'mantle',
    side: 'mantle',
    panel: 'surface0',
    text: 'text',
    muted: 'subtext0',
    line: 'surface2',
    hover: 'surface1',
    selection: 'surface2',
    'selection-text': 'text',
    success: 'green',
    button: 'blue',
    'button-text': 'base',
    red: 'red',
    accent: 'blue',
    tabs: p.dark ? 'crust' : 'surface0',
    'active-tab': 'base',
  }
  presets.push({
    id: 'catppuccin-' + flavor,
    name: 'Catppuccin ' + p.name,
    dark: p.dark,
    source: 'catppuccin',
    colors: Object.fromEntries(Object.entries(mapping).map(([key, token]) => [key, p.colors[token].hex])),
    mapping,
  })
}
fromWorkbench('nord', 'Nord', true, 'nord', nord.colors)
fromWorkbench('dracula', 'Dracula', true, 'dracula', dracula.colors)
function fromPalette(id, name, dark, source, palette, mapping) {
  presets.push({
    id,
    name,
    dark,
    source,
    mapping,
    colors: Object.fromEntries(
      Object.entries(mapping).map(([key, role]) => {
        if (!palette[role]) throw new Error(id + ': missing ' + role)
        return [key, palette[role]]
      }),
    ),
  })
}
const solarized = Object.fromEntries(
  [
    ...(await fs.readFile(path.join(directory, 'solarized/README.md'), 'utf8')).matchAll(
      /\$(\w+):\s+(#[\da-f]{6});/g,
    ),
  ].map((m) => [m[1], m[2]]),
)
for (const dark of [false, true])
  fromPalette(
    'solarized-' + (dark ? 'dark' : 'light'),
    'Solarized ' + (dark ? 'Dark' : 'Light'),
    dark,
    'solarized',
    solarized,
    {
      paper: dark ? 'base03' : 'base3',
      chrome: dark ? 'base02' : 'base2',
      side: dark ? 'base02' : 'base2',
      panel: dark ? 'base02' : 'base2',
      text: dark ? 'base1' : 'base01',
      muted: dark ? 'base0' : 'base00',
      line: dark ? 'base01' : 'base1',
      hover: dark ? 'base01' : 'base2',
      selection: dark ? 'base01' : 'base2',
      'selection-text': dark ? 'base3' : 'base03',
      success: 'green',
      button: 'blue',
      'button-text': 'base3',
      red: 'red',
      accent: 'blue',
      tabs: dark ? 'base03' : 'base2',
      'active-tab': dark ? 'base02' : 'base3',
    },
  )
for (const dark of [false, true]) {
  const contents = await fs.readFile(
    path.join(directory, 'radix/src/' + (dark ? 'dark' : 'light') + '.ts'),
    'utf8',
  )
  const palette = Object.fromEntries(
    [...contents.matchAll(/\b(\w+\d+):\s*"(#[\da-f]{6})"/g)].map((m) => [m[1], m[2]]),
  )
  // Light/dark files use the same scale keys (gray1, indigo9, etc.).
  fromPalette(
    'radix-' + (dark ? 'dark' : 'light'),
    'Radix Indigo ' + (dark ? 'Dark' : 'Light'),
    dark,
    'radix',
    palette,
    {
      paper: 'gray1',
      chrome: 'gray2',
      side: 'gray2',
      panel: 'gray3',
      text: 'gray12',
      muted: 'gray11',
      line: 'gray7',
      hover: 'gray4',
      selection: 'indigo4',
      'selection-text': 'indigo12',
      success: 'green11',
      button: 'indigo9',
      'button-text': dark ? 'gray12' : 'gray1',
      red: 'red11',
      accent: 'indigo11',
      tabs: dark ? 'gray1' : 'gray4',
      'active-tab': dark ? 'gray3' : 'gray1',
    },
  )
}
presets.push(...JSON.parse(await fs.readFile('assets/themes/legacy.json', 'utf8')).presets)
await fs.mkdir('src/shared/generated', { recursive: true })
await fs.writeFile('src/shared/generated/ui-themes.json', JSON.stringify(presets, null, 2) + '\n')
for (const font of ['open-sans-condensed', 'arimo']) {
  const fontLicense = 'assets/themes/licenses/font-' + font + '.txt'
  const content =
    font === 'open-sans-condensed'
      ? process.argv.includes('--offline')
        ? await fs.readFile(fontLicense, 'utf8')
        : await (
            await fetch(
              'https://raw.githubusercontent.com/google/fonts/09fe88e80988f324709ccf93cf3e29bc3dd90652/apache/opensanscondensed/LICENSE.txt',
            )
          ).text()
      : await fs.readFile(`node_modules/@fontsource/${font}/LICENSE`, 'utf8')
  if (!content.includes('Apache License') && !content.includes('SIL Open Font License'))
    throw new Error('Review font license: ' + font)
  await fs.writeFile(`assets/themes/licenses/font-${font}.txt`, content)
}
await fs.writeFile(
  'assets/themes/sources.json',
  JSON.stringify(
    {
      sources: manifest,
      originalWinotypo: JSON.parse(await fs.readFile('assets/themes/legacy.json', 'utf8')),
      fonts: [
        {
          package: '@fontsource/open-sans-condensed',
          version: '4.5.5',
          license: 'Apache-2.0 (font)',
          source:
            'https://github.com/google/fonts/tree/09fe88e80988f324709ccf93cf3e29bc3dd90652/apache/opensanscondensed',
          licenseFile: 'font-open-sans-condensed.txt',
        },
        {
          package: '@fontsource/arimo',
          version: '5.3.0',
          license: 'OFL-1.1 (font)',
          source: 'https://github.com/googlefonts/arimo',
          licenseFile: 'font-arimo.txt',
        },
      ],
    },
    null,
    2,
  ) + '\n',
)
console.log(
  'Vendored ' +
    manifest.length +
    ' pinned MIT sources; generated ' +
    presets.length +
    ' UI presets and retained font licenses.',
)
