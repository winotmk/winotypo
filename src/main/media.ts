import { promises as fs } from 'node:fs'
import path from 'node:path'
import OSS from 'ali-oss'
import { imageUrls } from '../shared/markdown'
import { atomicWrite, exists, hash, inside, json, Store } from './storage'
import type { LibraryService } from './library'

export interface LocalImage {
  articleId: string
  url: string
  file: string
  name: string
  bytes: number
  sha: string
}
const imageExtensions = /\.(png|jpe?g|webp|gif|svg|avif|bmp)$/i
export class MediaService {
  private pending = new Map<string, Promise<string>>()
  constructor(
    readonly store: Store,
    readonly library: LibraryService,
  ) {}
  assetUrl(file: string) {
    return (
      'winotypo://asset/' +
      Buffer.from(path.relative(this.store.root, file).replaceAll('\\', '/')).toString('base64url')
    )
  }
  resolveAsset(token: string) {
    const relative = Buffer.from(token, 'base64url').toString('utf8')
    if (!/^cache\/images\/[\w.-]+$/.test(relative) && !/^workspace\/[\w-]+\/assets\/[\w.-]+$/.test(relative))
      throw new Error('图片路径无效。')
    if (!imageExtensions.test(relative)) throw new Error('不支持的图片格式。')
    return inside(this.store.root, relative)
  }
  async import(id: string, name: string, bytes: Uint8Array) {
    await this.library.read(id)
    if (bytes.length > 50 * 1024 * 1024) throw new Error('单张图片请控制在 50 MB 以内。')
    const extension = path.extname(name).toLowerCase()
    if (!imageExtensions.test(extension))
      throw new Error('请选择 PNG、JPEG、WebP、GIF、SVG、AVIF 或 BMP 图片。')
    const filename = hash(bytes) + extension
    await atomicWrite(path.join(this.library.folder(id), 'assets', filename), bytes)
    return './assets/' + filename
  }
  async localImages(id: string, raw: string): Promise<LocalImage[]> {
    const result: LocalImage[] = []
    for (const url of imageUrls(raw)) {
      if (!/^(\.\/)?assets\//.test(url)) continue
      const relative = decodeURIComponent(url).replace(/^\.\//, '')
      const file = inside(this.library.folder(id), relative)
      if (!imageExtensions.test(file) || !(await exists(file)))
        throw new Error('文章引用的本地图片不存在：' + url)
      const content = await fs.readFile(file)
      result.push({
        articleId: id,
        url,
        file,
        name: path.basename(file),
        bytes: content.length,
        sha: hash(content),
      })
    }
    return result
  }
  async source(id: string, url: string): Promise<string> {
    if (/^(\.\/)?assets\//.test(url)) {
      const file = inside(this.library.folder(id), decodeURIComponent(url).replace(/^\.\//, ''))
      if (!(await exists(file))) throw new Error('本地图片不存在。')
      return this.assetUrl(file)
    }
    if (!/^https?:\/\//i.test(url)) return url
    const existing = this.pending.get(url)
    if (existing) return existing
    const operation = (async () => {
      const extension = (new URL(url).pathname.match(imageExtensions)?.[0] ?? '.png').toLowerCase()
      const file = path.join(this.store.root, 'cache', 'images', hash(url) + extension)
      if (!(await exists(file))) {
        const response = await fetch(url, { signal: AbortSignal.timeout(20_000) })
        if (!response.ok) throw new Error('图片下载失败：' + response.status)
        if (Number(response.headers.get('content-length')) > 50 * 1024 * 1024)
          throw new Error('图片过大，未缓存。')
        const bytes = new Uint8Array(await response.arrayBuffer())
        if (bytes.length > 50 * 1024 * 1024) throw new Error('图片过大，未缓存。')
        await atomicWrite(file, bytes)
      }
      return this.assetUrl(file)
    })()
    this.pending.set(url, operation)
    try {
      return await operation
    } finally {
      this.pending.delete(url)
    }
  }
  async upload(image: LocalImage) {
    const config = this.store.settings.oss
    if (!config.accessKeyId || !config.accessKeySecret || !config.bucket || !config.domain)
      throw new Error('有待上传图片，请先在设置中填写 OSS 图床配置。')
    const url = new URL(config.domain)
    if (!['http:', 'https:'].includes(url.protocol))
      throw new Error('图床域名必须以 http:// 或 https:// 开头。')
    const receiptsFile = path.join(this.store.root, 'publish', 'uploaded-images.json')
    const receipts = await json<Record<string, string>>(receiptsFile, {})
    const receiptKey = hash(
      config.region + '|' + config.bucket + '|' + config.domain + '|' + config.prefix + '|' + image.sha,
    )
    if (receipts[receiptKey]) return receipts[receiptKey]
    if (hash(await fs.readFile(image.file)) !== image.sha)
      throw new Error('图片在确认后发生变化，请重新检查推送清单。')
    const client = new OSS({
      region: config.region,
      bucket: config.bucket,
      accessKeyId: config.accessKeyId,
      accessKeySecret: config.accessKeySecret,
      secure: true,
      timeout: 60_000,
    })
    const prefix = config.prefix.replace(/^\/+|\/+$/g, '')
    const key = (prefix ? prefix + '/' : '') + image.sha + path.extname(image.name).toLowerCase()
    await client
      .put(key, image.file, { headers: { 'x-oss-forbid-overwrite': 'true', 'x-oss-meta-sha256': image.sha } })
      .catch(async (error) => {
        if ((error as { status?: number }).status !== 409) throw error
        const head = await client.head(key)
        if ((head.res.headers as Record<string, string>)['x-oss-meta-sha256'] !== image.sha)
          throw new Error('图床中存在同名的不同图片，请修改图床前缀。')
      })
    const publicUrl =
      config.domain.replace(/\/+$/, '') + '/' + key.split('/').map(encodeURIComponent).join('/')
    receipts[receiptKey] = publicUrl
    await atomicWrite(receiptsFile, JSON.stringify(receipts, null, 2))
    return publicUrl
  }
}
