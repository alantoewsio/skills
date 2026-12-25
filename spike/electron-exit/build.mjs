// Bundles the app and packages it, unpacked, for the architectures named
// (default: x64 and arm64).
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { packager } from '@electron/packager'
import { build } from 'esbuild'

export const ELECTRON = '45.8.2'
const here = import.meta.dirname
const app = join(here, 'app')
const arches = process.argv.length > 2 ? process.argv.slice(2) : ['x64', 'arm64']

rmSync(app, { recursive: true, force: true })
mkdirSync(join(here, 'bin'), { recursive: true })
// The harness has to be a program that isn't this app, as claude.exe is.
copyFileSync(process.execPath, join(here, 'bin', 'claude.exe'))

// Today's code, unchanged, but for the name of the guard's file.
const toBuiltGuard = {
  name: 'built-guard',
  setup: ({ onLoad }) =>
    onLoad({ filter: /[\\/]server[\\/]guarded\.ts$/ }, async ({ path }) => {
      const text = await (await import('node:fs/promises')).readFile(path, 'utf8')
      const contents = text.replace("new URL('./guard.ts'", "new URL('./guard.js'")
      if (contents === text) throw new Error('guarded.ts no longer names guard.ts')
      return { contents, loader: 'ts' }
    }),
}

await build({
  entryPoints: { main: join(here, 'src/main.ts'), guard: join(here, 'src/guard-entry.ts') },
  outdir: app,
  bundle: true,
  tsconfigRaw: {},
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['electron'],
  plugins: [toBuiltGuard],
})
writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'electron-exit-spike', productName: 'electron-exit-spike', version: '0.0.0', type: 'module', main: 'main.js' }))

console.log(
  await packager({
    dir: app,
    out: join(here, 'out'),
    name: 'electron-exit-spike',
    platform: 'win32',
    arch: arches,
    electronVersion: ELECTRON,
    asar: true,
    overwrite: true,
    prune: false,
    extraResource: [join(here, 'stand-in-harness.cjs'), join(here, 'bin')],
  }),
)
