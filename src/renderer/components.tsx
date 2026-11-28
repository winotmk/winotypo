import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  X,
  Plus,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  FolderOpen,
  LoaderCircle,
  Upload,
  Tag,
  Folder,
  Eye,
  EyeOff,
} from 'lucide-react'
import type { Appearance, Article, PushPlan, Settings, Term } from '../shared/types'
import {
  UI_THEMES,
  MARKDOWN_STYLES,
  THEME_SOURCES,
  resolveUiTheme,
  markdownMode,
  COLOR_LABELS,
  type CustomTheme,
  type ThemeColors,
  type BuiltinThemeId,
  type MarkdownStyle,
  type UiThemeId,
} from '../shared/themes'
import { diffLines } from 'diff'
import { PropertyField } from './PropertyField'

export function ContextMenu({
  point,
  items,
  onClose,
  label = '文章操作',
}: {
  point: { x: number; y: number }
  items: {
    label: string
    icon?: ReactNode
    action(): void
    disabled?: boolean
    danger?: boolean
    shortcut?: string
    separator?: boolean
  }[]
  onClose(): void
  label?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState(point)
  useLayoutEffect(() => {
    const rect = root.current!.getBoundingClientRect()
    setPosition({
      x: Math.max(8, Math.min(point.x, innerWidth - rect.width - 8)),
      y: Math.max(8, Math.min(point.y, innerHeight - rect.height - 8)),
    })
    root.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus()
  }, [point])
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onClose()
    }
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', dismiss)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', dismiss)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])
  return (
    <div
      ref={root}
      className="article-context-menu"
      role="menu"
      aria-label={label}
      style={{ left: position.x, top: position.y }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
        e.preventDefault()
        const buttons = Array.from(
          root.current!.querySelectorAll<HTMLButtonElement>('button:not([disabled])'),
        )
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
        const next =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? buttons.length - 1
              : (index + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length
        buttons[next]?.focus()
      }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          role="menuitem"
          disabled={item.disabled}
          className={(item.danger ? 'error-text ' : '') + (item.separator ? 'menu-section-start' : '')}
          onClick={item.action}
        >
          {item.icon}
          <span>{item.label}</span>
          {item.shortcut && <kbd>{item.shortcut}</kbd>}
        </button>
      ))}
    </div>
  )
}

export function Modal({
  title,
  children,
  onClose,
  wide = false,
  busy = false,
}: {
  title: string
  children: ReactNode
  onClose(): void
  wide?: boolean
  busy?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus()
    return () => previous?.focus()
  }, [])
  return (
    <div
      className="modal-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div
        className={'modal ' + (wide ? 'wide' : '')}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={ref}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !busy) onClose()
          if (e.key === 'Tab') {
            const targets = Array.from(
              ref.current!.querySelectorAll<HTMLElement>(
                'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,a[href]',
              ),
            ).filter((node) => node.offsetParent !== null)
            if (e.shiftKey && document.activeElement === targets[0]) {
              e.preventDefault()
              targets.at(-1)?.focus()
            } else if (!e.shiftKey && document.activeElement === targets.at(-1)) {
              e.preventDefault()
              targets[0]?.focus()
            }
          }
        }}
      >
        <header className="modal-heading">
          <h2>{title}</h2>
          <button className="icon-button" aria-label="关闭" onClick={onClose} disabled={busy}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}

export function TermEditor({
  label,
  selected,
  pool,
  onChange,
  disabled = false,
}: {
  label: string
  selected: string[]
  pool: Term[]
  onChange(values: string[]): void
  disabled?: boolean
}) {
  const [adding, setAdding] = useState(false),
    [input, setInput] = useState('')
  function add(name: string) {
    name = name.trim()
    if (!name) return
    if (!selected.includes(name)) onChange([...selected, name])
    setInput('')
    setAdding(false)
  }
  return (
    <PropertyField
      className="term-editor"
      label={label}
      icon={label === '分类' ? <Folder size={14} /> : <Tag size={14} />}
    >
      <div className="selected-terms">
        {!selected.length && <span className="muted empty-term">未设置</span>}
        {selected.map((term) => (
          <span className="selected-term" key={term}>
            {term}
            <button
              aria-label={'移除' + label + ' ' + term}
              onClick={() => onChange(selected.filter((value) => value !== term))}
              disabled={disabled}
            >
              <X size={11} />
            </button>
          </span>
        ))}
        <button
          className="add-term"
          aria-label={'添加' + label}
          onClick={() => setAdding(!adding)}
          disabled={disabled}
        >
          <Plus size={13} />
        </button>
      </div>
      {adding && (
        <div className="term-input">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              add(input)
            }}
          >
            <input
              autoFocus
              aria-label={'新' + label}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={'输入' + label + '，按 Enter'}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setAdding(false)
              }}
            />
            <button className="icon-button" aria-label={'确认添加' + label} type="submit">
              <Check size={14} />
            </button>
          </form>
          {input && (
            <div className="term-suggestions">
              {pool
                .filter(
                  (term) =>
                    term.name.toLowerCase().includes(input.toLowerCase()) && !selected.includes(term.name),
                )
                .slice(0, 8)
                .map((term) => (
                  <button key={term.name} onClick={() => add(term.name)}>
                    {term.name}
                    <span>{term.count}</span>
                  </button>
                ))}
            </div>
          )}
        </div>
      )}
    </PropertyField>
  )
}

export function TermCloud({
  label,
  terms,
  selected,
  onToggle,
  kind,
}: {
  label: string
  terms: Term[]
  selected: string[]
  onToggle(name: string): void
  kind: 'tags' | 'categories'
}) {
  return (
    <section className="term-cloud">
      <h3>
        {kind === 'tags' ? <Tag size={15} /> : <Folder size={15} />}
        <span>{label}</span>
        <span className="term-total">{terms.length}</span>
      </h3>
      <div className="cloud-items">
        {terms.map((term) => (
          <button
            key={term.name}
            className={selected.includes(term.name) ? 'is-selected' : ''}
            aria-pressed={selected.includes(term.name)}
            aria-label={`${term.name}，${term.count} 篇文章${selected.includes(term.name) ? '，当前文章已使用' : ''}`}
            title={term.count + ' 篇文章'}
            onClick={() => onToggle(term.name)}
          >
            {term.name}
            <span>{term.count}</span>
          </button>
        ))}
        {!terms.length && <p className="muted small">还没有{kind === 'tags' ? '标签' : '分类'}</p>}
      </div>
    </section>
  )
}

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange(value: string): void
}) {
  const [input, setInput] = useState(value)
  useLayoutEffect(() => setInput(value), [value])
  return (
    <label className="custom-color-field">
      <span>{label}</span>
      <div>
        <input
          type="color"
          aria-label={label + '取色'}
          value={
            value.length === 4
              ? '#' + [...value.slice(1)].map((char) => char + char).join('')
              : value.slice(0, 7)
          }
          onChange={(e) => onChange(e.target.value)}
        />
        <input
          aria-label={label + '色值'}
          value={input}
          spellCheck={false}
          onChange={(e) => {
            setInput(e.target.value)
            if (/^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(e.target.value)) onChange(e.target.value)
          }}
          onBlur={() => setInput(value)}
        />
      </div>
    </label>
  )
}

export function SettingsModal({
  settings,
  publicKey,
  dataDirectory,
  dataPath,
  onSave,
  onClose,
  onPublicKey,
  onError,
  initialTab = 'repository',
  systemDark,
  onPreview,
}: {
  settings: Settings
  publicKey: string
  dataDirectory: string
  dataPath: string
  onSave(value: Settings): Promise<void>
  onClose(): void
  onPublicKey(value: string): void
  onError(error: unknown): void
  initialTab?: string
  systemDark: boolean
  onPreview(value: Appearance | null): void
}) {
  const [value, setValue] = useState<Settings>(structuredClone(settings)),
    [tab, setTab] = useState(initialTab),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [visible, setVisible] = useState(false)
  useEffect(() => {
    onPreview({
      uiTheme: value.uiTheme,
      customThemes: value.customThemes,
      markdownStyle: value.markdownStyle,
      fontSize: value.fontSize,
      leftFontSize: value.leftFontSize,
      rightFontSize: value.rightFontSize,
      contentWidth: value.contentWidth,
      customCss: value.customCss,
    })
  }, [
    value.uiTheme,
    value.customThemes,
    value.markdownStyle,
    value.fontSize,
    value.leftFontSize,
    value.rightFontSize,
    value.contentWidth,
    value.customCss,
    onPreview,
  ])
  useEffect(() => () => onPreview(null), [onPreview])
  const selectedTheme = resolveUiTheme(value.uiTheme, systemDark, value.customThemes)
  const selectedCustom = value.customThemes.find((item) => item.id === value.uiTheme)
  const customEditor = useRef<HTMLElement>(null)
  useEffect(() => {
    if (tab === 'appearance' && selectedCustom) customEditor.current?.scrollIntoView({ block: 'start' })
  }, [tab, selectedCustom?.id])
  function editCustom(patch: Partial<CustomTheme>) {
    setValue((previous) => ({
      ...previous,
      customThemes: previous.customThemes.map((item) =>
        item.id === previous.uiTheme ? { ...item, ...patch } : item,
      ),
    }))
  }
  function cloneTheme() {
    const theme: CustomTheme = {
      id: `custom:${crypto.randomUUID()}`,
      name: selectedTheme.name + ' · 自定义',
      base: selectedTheme.base,
      colors: { ...selectedCustom?.colors },
      documentColors: selectedTheme.documentColors,
    }
    setValue((previous) => ({
      ...previous,
      uiTheme: theme.id,
      customThemes: [...previous.customThemes, theme],
    }))
  }
  const change = <K extends keyof Settings>(key: K, next: Settings[K]) =>
    setValue((prev) => ({ ...prev, [key]: next }))
  const oss = (key: keyof Settings['oss'], next: string) =>
    setValue((prev) => ({ ...prev, oss: { ...prev.oss, [key]: next } }))
  async function operation(job: () => Promise<void>) {
    setBusy(true)
    try {
      await job()
    } catch (error) {
      onError(error)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="设置" wide busy={busy} onClose={onClose}>
      <div className="settings-tabs">
        {[
          ['repository', '文章仓库'],
          ['oss', '图片图床'],
          ['appearance', '外观'],
          ['portable', '便携数据'],
        ].map(([id, label]) => (
          <button className={tab === id ? 'active' : ''} key={id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="settings-content">
        {tab === 'repository' && (
          <>
            <p className="muted">只连接 Blog-Posts 文章仓库。推送后的自动流程由 GitHub 完成。</p>
            <div className="form-grid">
              <label>
                GitHub 仓库
                <input
                  value={value.repository}
                  onChange={(e) => change('repository', e.target.value)}
                  placeholder="winotmk/Blog-Posts"
                />
              </label>
              <label>
                分支
                <input value={value.branch} onChange={(e) => change('branch', e.target.value)} />
              </label>
              <label>
                文章目录
                <input
                  value={value.postsDirectory}
                  onChange={(e) => change('postsDirectory', e.target.value)}
                />
              </label>
              <label>
                Git 用户名
                <input value={value.authorName} onChange={(e) => change('authorName', e.target.value)} />
              </label>
              <label className="span-two">
                Git 邮箱
                <input
                  type="email"
                  value={value.authorEmail}
                  onChange={(e) => change('authorEmail', e.target.value)}
                />
              </label>
            </div>
            <section className="settings-section">
              <h3>
                <KeyRound size={15} />
                专用 SSH key
              </h3>
              <p className="muted small">私钥随 data 目录迁移。将下面的公钥添加到你的 GitHub 账号即可。</p>
              {publicKey && <textarea readOnly aria-label="SSH 公钥" value={publicKey} rows={3} />}
              <div className="button-row">
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => operation(async () => onPublicKey(await window.winotypo.generateKey()))}
                >
                  {publicKey ? '显示现有公钥' : '生成专用 SSH key'}
                </button>
                {publicKey && (
                  <button className="secondary" onClick={() => void navigator.clipboard.writeText(publicKey)}>
                    <Copy size={13} />
                    复制公钥
                  </button>
                )}
                <button
                  className="secondary"
                  disabled={busy || !publicKey}
                  onClick={() => operation(async () => setMessage(await window.winotypo.testConnection()))}
                >
                  测试连接
                </button>
                <button
                  className="text-button"
                  onClick={() => void window.winotypo.openExternal('https://github.com/settings/ssh/new')}
                >
                  <ExternalLink size={13} />
                  GitHub SSH 设置
                </button>
              </div>
            </section>
          </>
        )}
        {tab === 'oss' && (
          <>
            <p className="muted">新图片保存在本地，只有确认推送后才上传。不扫描整个图床。</p>
            <div className="form-grid">
              <label>
                Region
                <input value={value.oss.region} onChange={(e) => oss('region', e.target.value)} />
              </label>
              <label>
                Bucket
                <input value={value.oss.bucket} onChange={(e) => oss('bucket', e.target.value)} />
              </label>
              <label className="span-two">
                公开访问域名
                <input value={value.oss.domain} onChange={(e) => oss('domain', e.target.value)} />
              </label>
              <label className="span-two">
                对象前缀
                <input value={value.oss.prefix} onChange={(e) => oss('prefix', e.target.value)} />
              </label>
              <label className="span-two">
                Access Key ID
                <input
                  autoComplete="off"
                  value={value.oss.accessKeyId}
                  onChange={(e) => oss('accessKeyId', e.target.value)}
                />
              </label>
              <label className="span-two">
                Access Key Secret
                <div className="password-field">
                  <input
                    autoComplete="off"
                    type={visible ? 'text' : 'password'}
                    value={value.oss.accessKeySecret}
                    onChange={(e) => oss('accessKeySecret', e.target.value)}
                  />
                  <button
                    className="icon-button"
                    aria-label={visible ? '隐藏密钥' : '显示密钥'}
                    onClick={() => setVisible(!visible)}
                  >
                    {visible ? <EyeOff /> : <Eye />}
                  </button>
                </div>
              </label>
            </div>
          </>
        )}
        {tab === 'appearance' && (
          <>
            <fieldset className="theme-presets">
              <legend>UI 配色预设</legend>
              <div className="theme-preset-grid" role="radiogroup" aria-label="UI 配色预设">
                {UI_THEMES.map((theme) => (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={value.uiTheme === theme.id}
                    className={'theme-preset ' + (value.uiTheme === theme.id ? 'selected' : '')}
                    key={theme.id}
                    onClick={() => change('uiTheme', theme.id as UiThemeId)}
                  >
                    <span className="preset-colors">
                      {['paper', 'side', 'selection', 'accent', 'text'].map((token) => (
                        <i
                          key={token}
                          style={{ background: theme.colors[token as keyof typeof theme.colors] }}
                        />
                      ))}
                    </span>
                    <span>{theme.name}</span>
                    <small>
                      {theme.dark ? '深色' : '浅色'} ·{' '}
                      {theme.source === 'winotypo'
                        ? '最初版本'
                        : theme.source === 'radix'
                          ? 'Radix UI'
                          : theme.source === 'solarized'
                            ? 'Solarized'
                            : 'MIT'}
                    </small>
                  </button>
                ))}
              </div>
              <label className="system-theme">
                <input
                  type="checkbox"
                  checked={value.uiTheme === 'system'}
                  onChange={(e) =>
                    change('uiTheme', e.target.checked ? 'system' : (selectedTheme.id as UiThemeId))
                  }
                />
                跟随系统，使用 GitHub 明暗配色
              </label>
              {THEME_SOURCES[selectedTheme.source] ? (
                <button
                  className="text-button"
                  onClick={() => void window.winotypo.openExternal(THEME_SOURCES[selectedTheme.source])}
                >
                  <ExternalLink size={12} />
                  当前配色来源
                </button>
              ) : (
                <p className="muted small">Winotypo 最初版本配色</p>
              )}
              <button className="secondary clone-theme" onClick={cloneTheme}>
                另存为我的预设
              </button>
            </fieldset>
            {value.customThemes.length > 0 && (
              <fieldset className="theme-presets">
                <legend>我的预设</legend>
                <div className="theme-preset-grid" role="radiogroup" aria-label="我的配色预设">
                  {value.customThemes.map((custom) => {
                    const theme = resolveUiTheme(custom.id, systemDark, value.customThemes)
                    return (
                      <button
                        key={custom.id}
                        className={'theme-preset ' + (custom.id === value.uiTheme ? 'selected' : '')}
                        type="button"
                        role="radio"
                        aria-checked={custom.id === value.uiTheme}
                        onClick={() => change('uiTheme', custom.id)}
                      >
                        <span className="preset-colors">
                          {['paper', 'side', 'tabs', 'active-tab', 'accent'].map((token) => (
                            <i key={token} style={{ background: theme.colors[token as keyof ThemeColors] }} />
                          ))}
                        </span>
                        <span>{custom.name}</span>
                        <small>自定义</small>
                      </button>
                    )
                  })}
                </div>
              </fieldset>
            )}
            {selectedCustom && (
              <section className="custom-theme-editor" ref={customEditor}>
                <div className="form-grid">
                  <label>
                    预设名称
                    <input
                      aria-label="自定义预设名称"
                      maxLength={60}
                      value={selectedCustom.name}
                      onChange={(e) => editCustom({ name: e.target.value })}
                    />
                  </label>
                  <label>
                    基础配色
                    <select
                      aria-label="自定义基础配色"
                      value={selectedCustom.base}
                      onChange={(e) => editCustom({ base: e.target.value as BuiltinThemeId })}
                    >
                      {UI_THEMES.map((theme) => (
                        <option value={theme.id} key={theme.id}>
                          {theme.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="system-theme">
                  <input
                    type="checkbox"
                    checked={selectedCustom.documentColors}
                    onChange={(e) => editCustom({ documentColors: e.target.checked })}
                  />
                  正文配色也使用此预设
                </label>
                <div className="custom-color-grid">
                  {Object.entries(COLOR_LABELS).map(([token, label]) => (
                    <ColorField
                      key={selectedCustom.id + token}
                      label={label}
                      value={selectedTheme.colors[token as keyof ThemeColors]}
                      onChange={(color) =>
                        editCustom({ colors: { ...selectedCustom.colors, [token]: color } })
                      }
                    />
                  ))}
                </div>
                <div className="custom-theme-actions">
                  <button className="text-button" onClick={() => editCustom({ colors: {} })}>
                    恢复基础配色
                  </button>
                  <button
                    className="text-button danger-text"
                    onClick={() =>
                      setValue((previous) => ({
                        ...previous,
                        uiTheme: selectedCustom.base,
                        customThemes: previous.customThemes.filter((item) => item.id !== selectedCustom.id),
                      }))
                    }
                  >
                    删除此预设
                  </button>
                </div>
              </section>
            )}
            <div className="form-grid">
              <label>
                Markdown 正文样式
                <select
                  aria-label="Markdown 正文样式"
                  value={value.markdownStyle}
                  onChange={(e) => change('markdownStyle', e.target.value as MarkdownStyle)}
                >
                  {MARKDOWN_STYLES.map((style) => (
                    <option value={style.id} key={style.id}>
                      {style.name}
                      {style.id === 'modest' ? ' · 浅色纸张' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <div className="markdown-source">
                <p className="muted small">
                  {MARKDOWN_STYLES.find((style) => style.id === value.markdownStyle)?.description}
                </p>
                <button
                  className="text-button"
                  onClick={() =>
                    void window.winotypo.openExternal(
                      MARKDOWN_STYLES.find((style) => style.id === value.markdownStyle)!.source,
                    )
                  }
                >
                  <ExternalLink size={12} />
                  样式来源
                </button>
              </div>
              <div
                className="markdown-preview markdown-scope span-two"
                data-markdown-style={value.markdownStyle}
                data-markdown-mode={markdownMode(value.markdownStyle, selectedTheme.dark)}
              >
                <div className="ProseMirror">
                  <h3>写作时，只关心内容</h3>
                  <p>
                    中文与 English 排版，<strong>粗体</strong>、<em>斜体</em>与 <code>Markdown</code>。
                  </p>
                  <blockquote>
                    <p>一个舒服的阅读节奏。</p>
                  </blockquote>
                </div>
              </div>
              <label>
                正文字号 · {value.fontSize}px
                <input
                  type="range"
                  min="12"
                  max="24"
                  value={value.fontSize}
                  onChange={(e) => change('fontSize', Number(e.target.value))}
                />
              </label>
              <label>
                左侧栏字号 · {value.leftFontSize}px
                <input
                  aria-label="左侧栏字号"
                  type="range"
                  min="11"
                  max="22"
                  value={value.leftFontSize}
                  onChange={(e) => change('leftFontSize', Number(e.target.value))}
                />
              </label>
              <label>
                右侧栏字号 · {value.rightFontSize}px
                <input
                  aria-label="右侧栏字号"
                  type="range"
                  min="11"
                  max="22"
                  value={value.rightFontSize}
                  onChange={(e) => change('rightFontSize', Number(e.target.value))}
                />
              </label>
              <label>
                正文宽度 · {value.contentWidth}px
                <input
                  type="range"
                  min="500"
                  max="1200"
                  step="20"
                  value={value.contentWidth}
                  onChange={(e) => change('contentWidth', Number(e.target.value))}
                />
              </label>
              <label className="span-two">
                自定义样式 CSS（可选，可覆盖预设）
                <textarea
                  rows={7}
                  value={value.customCss}
                  onChange={(e) => change('customCss', e.target.value)}
                  placeholder=".rich-editor { ... }"
                />
              </label>
            </div>
            <p className="muted small">
              UI 配色和正文排版独立保存。当前为实时预览，取消后恢复原设置；切换样式不会修改文章。
            </p>
          </>
        )}
        {tab === 'portable' && (
          <>
            <p>草稿、图片、认证和布局保存在这个目录，启动时相对于程序位置解析。</p>
            <pre className="data-path">{dataPath}</pre>
            <p className="muted small">当前实际位置：{dataDirectory}</p>
            <button className="secondary" onClick={() => void window.winotypo.openDataDirectory()}>
              <FolderOpen size={14} />
              打开数据目录
            </button>
            <p className="muted">
              默认 ./data
              会随程序目录移动，无需重新设置。迁移时先关闭软件，再复制整个文件夹；不同系统使用对应程序包。若通过环境变量指定绝对路径，该路径保持固定。
            </p>
          </>
        )}
        {message && <p className="success-message">{message}</p>}
      </div>
      <footer className="modal-footer">
        <button className="secondary" onClick={onClose} disabled={busy}>
          取消
        </button>
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            operation(async () => {
              await onSave(value)
              onClose()
            })
          }
        >
          {busy ? <LoaderCircle className="spin" size={14} /> : null}保存设置
        </button>
      </footer>
    </Modal>
  )
}

export function PushReview({
  plan,
  busy,
  onConfirm,
  onClose,
}: {
  plan: PushPlan
  busy: boolean
  onConfirm(): void
  onClose(): void
}) {
  const [selected, setSelected] = useState(0),
    file = plan.files[selected]
  return (
    <Modal title="推送到 Blog-Posts" wide onClose={onClose} busy={busy}>
      <p className="muted">本次确认只包含下面列出的文章和图片。</p>
      <div className="push-summary">
        <span>
          {plan.repository} / {plan.branch}
        </span>
        <span>
          {plan.files.length} 个文件 · {plan.images.length} 张新图片
        </span>
      </div>
      <div className="push-review">
        <div className="push-files">
          {plan.files.map((file, index) => (
            <button
              className={index === selected ? 'active' : ''}
              onClick={() => setSelected(index)}
              key={file.id}
            >
              <span className={'file-kind ' + file.kind}>
                {file.kind === 'add'
                  ? '+'
                  : file.kind === 'delete'
                    ? '−'
                    : file.kind === 'rename'
                      ? 'R'
                      : 'M'}
              </span>
              <span>
                {file.title}
                <small className="push-file-path">
                  {file.previousPath ? file.previousPath + ' → ' : ''}
                  {file.path}
                </small>
              </span>
            </button>
          ))}
        </div>
        <div className="diff-view">
          {file &&
            diffLines(file.before, file.after).map((part, index) => (
              <pre key={index} className={part.added ? 'added' : part.removed ? 'removed' : ''}>
                {part.value}
              </pre>
            ))}
        </div>
      </div>
      <div className="commit-message">
        <span className="field-label">提交信息</span>
        <code>{plan.commitMessage}</code>
      </div>
      {plan.images.length > 0 && (
        <p className="muted small">确认后先上传引用的新图片，再推送 Markdown。图片失败时不会推送文章。</p>
      )}
      <footer className="modal-footer">
        <button className="secondary" disabled={busy} onClick={onClose}>
          返回编辑
        </button>
        <button className="primary" disabled={busy} onClick={onConfirm}>
          {busy ? <LoaderCircle className="spin" size={14} /> : <Upload size={14} />}确认推送
        </button>
      </footer>
    </Modal>
  )
}
