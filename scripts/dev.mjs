import { context } from 'esbuild'
import { createServer } from 'vite'
import { spawn } from 'node:child_process'
import electron from 'electron'
await import('./build-themes.mjs')
const shared = { bundle: true, platform: 'node', format: 'cjs', target: 'node24', sourcemap: true }
const main = await context({
  ...shared,
  entryPoints: ['src/main/index.ts'],
  outfile: 'out/main/index.cjs',
  external: ['electron', 'dugite', 'ali-oss', 'ssh2'],
})
const preload = await context({
  ...shared,
  entryPoints: ['src/preload/index.ts'],
  outfile: 'out/preload/index.cjs',
  external: ['electron'],
})
await main.watch()
await preload.watch()
const server = await createServer()
await server.listen()
const child = spawn(electron, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: 'http://127.0.0.1:5173' },
})
async function close() {
  child.kill()
  await main.dispose()
  await preload.dispose()
  await server.close()
  process.exit()
}
process.on('SIGINT', close)
process.on('SIGTERM', close)
child.on('exit', close)
