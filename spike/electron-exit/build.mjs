// Bundles the app and packages it, unpacked, for the architectures named
// (default: x64 and arm64).
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { packager } from '@electron/packager'
import { build } from 'esbuild'

const ELECTRON = '45.8.2'
const KOFFI = '3.5.1'
const here = import.meta.dirname
const arches = process.argv.length > 2 ? process.argv.slice(2) : ['x64', 'arm64']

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

// The same, with the job object in place of the guard.
const toJob = {
  name: 'job',
  setup: ({ onResolve }) => onResolve({ filter: /\/guarded\.ts$/ }, () => ({ path: join(here, 'src/in-job.ts') })),
}

// Each architecture gets its own folder: koffi's native file differs.
for (const arch of arches) {
const app = join(here, 'app', arch)

rmSync(app, { recursive: true, force: true })
mkdirSync(app, { recursive: true })
await build({
  entryPoints: { 'streamer-guard': join(here, 'src/streamer.ts'), main: join(here, 'src/main.ts'), guard: join(here, 'src/guard-entry.ts') },
  outdir: app,
  bundle: true,
  tsconfigRaw: {},
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['electron', './streamer-*.js'],
  plugins: [toBuiltGuard],
})
await build({
  entryPoints: { 'streamer-job': join(here, 'src/streamer.ts') },
  outdir: app,
  bundle: true,
  tsconfigRaw: {},
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['koffi'],
  plugins: [toJob],
})
writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'electron-exit-spike', productName: 'electron-exit-spike', version: '0.0.0', type: 'module', main: 'main.js', dependencies: { koffi: KOFFI } }))
// Without scripts: the native file comes ready made, as a package of its own.
execFileSync(process.execPath, [join(process.execPath, '../node_modules/npm/bin/npm-cli.js'), 'install', '--ignore-scripts', '--no-audit', '--no-fund', '--os=win32', `--cpu=${arch}`], { cwd: app, stdio: 'inherit' })

console.log(
  await packager({
    dir: app,
    out: join(here, 'out'),
    name: 'electron-exit-spike',
    platform: 'win32',
    arch,
    electronVersion: ELECTRON,
    // Windows loads a native file only from a real folder.
    asar: { unpackDir: 'node_modules' },
    overwrite: true,
    prune: false,
    extraResource: [...['harness', 'nesting', 'echo'].map(name => join(here, `stand-in-${name}.cjs`)), join(here, 'bin')],
  }),
)
}
