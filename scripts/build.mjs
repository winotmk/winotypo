import { build } from 'esbuild'
import { build as viteBuild } from 'vite'
await import('./build-themes.mjs')
const shared = { bundle: true, platform: 'node', format: 'cjs', target: 'node24', sourcemap: true }
await build({
  ...shared,
  entryPoints: ['src/main/index.ts'],
  outfile: 'out/main/index.cjs',
  external: ['electron', 'dugite', 'ali-oss', 'ssh2'],
})
await build({
  ...shared,
  entryPoints: ['src/preload/index.ts'],
  outfile: 'out/preload/index.cjs',
  external: ['electron'],
})
await viteBuild()
