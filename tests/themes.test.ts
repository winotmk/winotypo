import { describe, it, expect, afterEach } from 'vitest'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import postcss from 'postcss'
import { parse as parseJson } from 'jsonc-parser'
import { parse as parseYaml } from 'yaml'
import {
  UI_THEMES,
  normalizeAppearance,
  resolveUiTheme,
  markdownMode,
  normalizeCustomThemes,
} from '../src/shared/themes'
import { Store } from '../src/main/storage'
const require = createRequire(import.meta.url)
const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) {
    if (!path.resolve(root).startsWith(path.join(os.tmpdir(), 'winotypo-test-')))
      throw new Error('Unsafe test cleanup')
    await fs.rm(root, { recursive: true, force: true })
  }
})
describe('open-source appearance presets', () => {
  it('retains exact pinned source files and license notices', async () => {
    const manifest = JSON.parse(await fs.readFile('assets/themes/sources.json', 'utf8'))
    for (const source of manifest.sources) {
      for (const [file, digest] of Object.entries(source.files)) {
        const content = await fs.readFile(path.join('assets/themes/upstream', source.id, file))
        expect(createHash('sha256').update(content).digest('hex')).toBe(digest)
      }
      expect(await fs.readFile('assets/themes/licenses/' + source.id + '.txt', 'utf8')).toContain(
        'Permission is hereby granted',
      )
    }
    expect(await fs.readFile('assets/themes/licenses/font-open-sans-condensed.txt', 'utf8')).toContain(
      'Apache License',
    )
    expect(await fs.readFile('assets/themes/licenses/font-arimo.txt', 'utf8')).toContain(
      'SIL Open Font License',
    )
  })
  it('provides twelve palettes whose app tokens come from upstream roles or the original Winotypo release', async () => {
    expect(UI_THEMES).toHaveLength(12)
    const color = require('color')
    for (const theme of UI_THEMES)
      expect(color(theme.colors['active-tab']).luminosity()).toBeGreaterThan(
        color(theme.colors.tabs).luminosity(),
      )
    const getGithub = require('../assets/themes/upstream/githubUi/src/classic/theme.js')
    const palette = JSON.parse(await fs.readFile('assets/themes/upstream/catppuccin/palette.json', 'utf8'))
    const nord = parseJson(
      await fs.readFile('assets/themes/upstream/nord/themes/nord-color-theme.json', 'utf8'),
    ).colors
    const dracula = parseYaml(await fs.readFile('assets/themes/upstream/dracula/src/dracula.yml', 'utf8'), {
      logLevel: 'silent',
    }).colors
    const solarized = Object.fromEntries(
      [
        ...(await fs.readFile('assets/themes/upstream/solarized/README.md', 'utf8')).matchAll(
          /\$(\w+):\s+(#[\da-f]{6});/g,
        ),
      ].map((m) => [m[1], m[2]]),
    )
    const legacy = JSON.parse(await fs.readFile('assets/themes/legacy.json', 'utf8')).presets
    for (const theme of UI_THEMES) {
      const upstream =
        theme.source === 'githubUi'
          ? getGithub({ style: theme.dark ? 'dark' : 'light', name: theme.name }).colors
          : theme.source === 'catppuccin'
            ? Object.fromEntries(
                Object.entries(palette[theme.dark ? 'mocha' : 'latte'].colors).map(([key, color]) => [
                  key,
                  (color as { hex: string }).hex,
                ]),
              )
            : theme.source === 'solarized'
              ? solarized
              : theme.source === 'radix'
                ? Object.fromEntries(
                    [
                      ...(
                        await fs.readFile(
                          'assets/themes/upstream/radix/src/' + (theme.dark ? 'dark' : 'light') + '.ts',
                          'utf8',
                        )
                      ).matchAll(/\b(\w+\d+):\s*"(#[\da-f]{6})"/g),
                    ].map((m) => [m[1], m[2]]),
                  )
                : theme.source === 'winotypo'
                  ? legacy.find((item: { id: string }) => item.id === theme.id).colors
                  : theme.source === 'nord'
                    ? nord
                    : dracula
      for (const [token, value] of Object.entries(theme.colors)) {
        expect(value).toMatch(/^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i)
        expect(value).toBe(upstream[theme.mapping[token as keyof typeof theme.mapping]])
      }
    }
  })
  it('scopes every imported Markdown rule and removes remote font requests', async () => {
    const css = await fs.readFile('src/renderer/generated/markdown-themes.css', 'utf8')
    const sheet = postcss.parse(css)
    sheet.walkRules((rule) => {
      for (const selector of rule.selectors)
        expect(selector).toMatch(/^\.markdown-scope\[data-markdown-style=/)
    })
    expect(css).not.toMatch(/@import|url\(\s*['"]?https?:/i)
    expect(css).toContain('font-family: Arimo')
  })
  it('migrates legacy modes and resolves system mode without altering document style', () => {
    expect(normalizeAppearance({ theme: 'light' })).toEqual({
      uiTheme: 'github-light',
      markdownStyle: 'github',
      customThemes: [],
    })
    expect(normalizeAppearance({ theme: 'system', markdownStyle: 'sakura' })).toEqual({
      uiTheme: 'system',
      markdownStyle: 'sakura',
      customThemes: [],
    })
    expect(normalizeAppearance({ uiTheme: 'missing', markdownStyle: 'missing' })).toEqual({
      uiTheme: 'github-dark',
      markdownStyle: 'github',
      customThemes: [],
    })
    expect(resolveUiTheme('system', false).id).toBe('github-light')
    expect(resolveUiTheme('system', true).id).toBe('github-dark')
    expect(markdownMode('modest', true)).toBe('light')
    expect(markdownMode('sakura', true)).toBe('dark')
  })
  it('validates custom theme colors and identifiers and retains portable custom presets and sidebar sizes', async () => {
    const custom = {
      id: 'custom:my-theme' as const,
      name: '我的配色',
      base: 'winotypo-dark' as const,
      colors: { side: '#123456', tabs: '#111111', 'active-tab': '#333333' },
      documentColors: true,
    }
    expect(normalizeCustomThemes([custom, custom, { ...custom, id: 'bad-id' }])).toEqual([custom])
    expect(
      normalizeCustomThemes([
        { ...custom, colors: { text: 'url(https://invalid)', side: '#123456', unknown: '#123456' } },
      ])[0].colors,
    ).toEqual({ side: '#123456' })
    expect(normalizeAppearance({ uiTheme: custom.id, customThemes: [custom] }).uiTheme).toBe(custom.id)
    expect(resolveUiTheme(custom.id, false, [custom]).colors.side).toBe('#123456')
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'winotypo-test-custom-'))
    roots.push(root)
    const store = new Store(root)
    await store.init()
    await store.save({
      ...store.settings,
      uiTheme: custom.id,
      customThemes: [custom],
      leftFontSize: 18,
      rightFontSize: 20,
    })
    const reopened = new Store(root)
    await reopened.init()
    expect(reopened.settings.customThemes).toEqual([custom])
    expect(reopened.settings.uiTheme).toBe(custom.id)
    expect(reopened.settings.leftFontSize).toBe(18)
    expect(reopened.settings.rightFontSize).toBe(20)
  })
  it('persists the two independent choices through a portable reload', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'winotypo-test-appearance-'))
    roots.push(root)
    const store = new Store(root)
    await store.init()
    await store.save({ ...store.settings, uiTheme: 'nord', markdownStyle: 'modest' })
    const next = new Store(root)
    await next.init()
    expect(next.settings.uiTheme).toBe('nord')
    expect(next.settings.markdownStyle).toBe('modest')
  })
})
