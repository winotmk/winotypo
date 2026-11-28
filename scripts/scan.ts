import path from 'node:path'
import { promises as fs } from 'node:fs'
import { Store } from '../src/main/storage'
import { LibraryService } from '../src/main/library'
import { MediaService } from '../src/main/media'
import { GitService } from '../src/main/git'
import { protectedSyntax, splitMarkdown } from '../src/shared/markdown'
async function main() {
  const store = new Store(path.resolve('data'))
  await store.init()
  const library = new LibraryService(store),
    media = new MediaService(store, library)
  const git = new GitService(store, library, media, (progress) => console.log(progress.message))
  const result = await git.sync()
  const details = await Promise.all(
    result.articles.map(async (item) => {
      const article = await library.read(item.id)
      return {
        filename: article.filename,
        error: article.error ?? null,
        protected: protectedSyntax(splitMarkdown(article.raw).body),
        bytes: Buffer.byteLength(article.raw),
      }
    }),
  )
  const report = {
    at: new Date().toISOString(),
    articles: result.articles.length,
    tags: result.tags,
    categories: result.categories,
    parseErrors: details.filter((item) => item.error),
    protectedArticles: details
      .filter((item) => item.protected)
      .map((item) => ({ filename: item.filename, reason: item.protected })),
    warnings: result.warnings,
  }
  await fs.mkdir('.qa', { recursive: true })
  await fs.writeFile('.qa/library-scan.json', JSON.stringify(report, null, 2))
  console.log(
    JSON.stringify(
      {
        articles: report.articles,
        tags: report.tags.length,
        categories: report.categories.length,
        parseErrors: report.parseErrors.length,
        protectedArticles: report.protectedArticles.length,
        warnings: report.warnings,
      },
      null,
      2,
    ),
  )
}
void main().catch((error) => {
  console.error(String(error))
  process.exitCode = 1
})
