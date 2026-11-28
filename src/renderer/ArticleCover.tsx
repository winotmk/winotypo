import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Image, LoaderCircle, RefreshCw, Upload, X } from 'lucide-react'
import { PropertyField } from './PropertyField'

export function ArticleCover({ id, image, title }: { id: string; image: string; title: string }) {
  const [retry, setRetry] = useState(0)
  const key = id + '\n' + image + '\n' + retry
  const [preview, setPreview] = useState({ key: '', source: '', loaded: false, error: false })
  useEffect(() => {
    let active = true
    setPreview({ key, source: '', loaded: false, error: false })
    void window.winotypo.imageSource(id, image).then(
      (source) => {
        if (active) setPreview({ key, source, loaded: false, error: false })
      },
      () => {
        if (active) setPreview({ key, source: '', loaded: false, error: true })
      },
    )
    return () => {
      active = false
    }
  }, [id, image, key])
  const current = preview.key === key ? preview : null
  return (
    <figure className="article-cover" aria-label="文章标题图">
      {current?.source && !current.error && (
        <img
          src={current.source}
          alt={title + '的标题图'}
          hidden={!current.loaded}
          onLoad={() => setPreview((value) => (value.key === key ? { ...value, loaded: true } : value))}
          onError={() => setPreview((value) => (value.key === key ? { ...value, error: true } : value))}
        />
      )}
      {!current?.loaded && !current?.error && (
        <div className="cover-placeholder">
          <LoaderCircle className="spin" size={18} />
          正在加载标题图…
        </div>
      )}
      {current?.error && (
        <div className="cover-placeholder">
          <Image size={18} />
          <span>标题图暂时无法显示</span>
          <button className="text-button" onClick={() => setRetry((value) => value + 1)}>
            <RefreshCw size={12} />
            重试
          </button>
        </div>
      )}
    </figure>
  )
}

export function CoverImageField({
  id,
  value,
  disabled,
  onChange,
  onError,
}: {
  id: string
  value: string
  disabled: boolean
  onChange(value: string): void
  onError(error: unknown): void
}) {
  const [input, setInput] = useState(value)
  const [uploading, setUploading] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const active = useRef(true)
  useLayoutEffect(() => {
    setInput(value)
  }, [value])
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  function commit() {
    const next = input.trim()
    setInput(next)
    if (next !== value) onChange(next)
  }
  async function select(file: File) {
    setUploading(true)
    try {
      const url = await window.winotypo.importImage(id, file.name, new Uint8Array(await file.arrayBuffer()))
      if (active.current) {
        setInput(url)
        onChange(url)
      }
    } catch (error) {
      if (active.current) onError(error)
    } finally {
      if (active.current) setUploading(false)
    }
  }
  return (
    <PropertyField
      className="cover-field"
      label="标题图"
      icon={<Image size={14} />}
      htmlFor="cover-image-url"
    >
      <input
        id="cover-image-url"
        aria-label="标题图链接"
        value={input}
        disabled={disabled || uploading}
        placeholder="图片链接"
        onChange={(event) => setInput(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            setInput(value)
          }
        }}
      />
      <div className="cover-field-actions">
        <button
          className="text-button"
          disabled={disabled || uploading}
          onClick={() => fileInput.current?.click()}
        >
          {uploading ? <LoaderCircle className="spin" size={12} /> : <Upload size={12} />}
          {uploading ? '正在导入…' : '选择本地图片'}
        </button>
        {(value || input) && (
          <button
            className="icon-button"
            aria-label="移除标题图"
            title="移除标题图"
            disabled={disabled || uploading}
            onClick={() => {
              setInput('')
              onChange('')
            }}
          >
            <X size={13} />
          </button>
        )}
      </div>
      <input
        hidden
        type="file"
        aria-label="选择本地标题图"
        accept=".png,.jpg,.jpeg,.webp,.gif,.svg,.avif,.bmp"
        ref={fileInput}
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) void select(file)
          event.target.value = ''
        }}
      />
    </PropertyField>
  )
}
