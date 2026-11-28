import { build } from 'esbuild'
import { spawn } from 'node:child_process'
await build({
  entryPoints: ['scripts/scan.ts'],
  outfile: '.qa/scan.cjs',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['dugite', 'ali-oss', 'ssh2'],
})
const child = spawn(process.execPath, ['.qa/scan.cjs'], { stdio: 'inherit' })
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
