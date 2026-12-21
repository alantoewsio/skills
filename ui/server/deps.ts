// What the server reaches outside itself: commands (`gh`, `git`, the tracker
// doc's own) and files. Tests hand in fakes; main.ts hands in the real ones.

import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, isAbsolute, join } from 'node:path'

// `isNotFound`: there is no such program on this machine.
export type RunResult = { code: number; stdout: string; stderr: string; isNotFound?: boolean }

// Runs a command by its argument vector, never through a shell. `env`
// replaces the server's own environment.
export type Runner = (argv: readonly string[], options: { cwd: string; env?: Deps['env'] }) => Promise<RunResult>

export type Files = {
  read: (path: string) => Promise<string>
  write: (path: string, text: string) => Promise<void>
  exists: (path: string) => Promise<boolean>
  // Every file under a folder, as full paths.
  list: (dir: string) => Promise<string[]>
  tempDir: () => Promise<string>
  remove: (path: string) => Promise<void>
}

export type Deps = {
  run: Runner
  files: Files
  // The environment the server was started with.
  env: Record<string, string | undefined>
  // Where the registry and settings live: the plugin's data folder.
  dataDir: string
  token: string
  version: string
  now: () => Date
  host: string
  port: number
  // Called by POST /_/api/stop, after the answer is sent.
  stop: () => void
  // A built client file by its path under the client folder, or null.
  asset: (path: string) => Promise<{ body: Buffer | string; type: string } | null>
}

const runOnce: Runner = ([command = '', ...args], { cwd, env }) =>
  new Promise(resolve => {
    execFile(
      command,
      args,
      { cwd, env: env ?? process.env, maxBuffer: 64 * 1024 * 1024, windowsHide: true, timeout: 120_000, encoding: 'utf8' },
      (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 1

        resolve({
          code,
          stdout,
          stderr: stderr || (error !== null && code !== 0 ? error.message : ''),
          ...(error?.code === 'ENOENT' ? { isNotFound: true } : {}),
        })
      },
    )
  })

// What an npm-installed program starts on Windows. There npm puts a .cmd
// shim on the PATH, which only a shell can run, so this reads the shim for
// the program or script behind it. Null when there is no such shim.
const behindShim = async (command: string, env: Deps['env']): Promise<string[] | null> => {
  const path = Object.entries(env).find(([name]) => name.toUpperCase() === 'PATH')?.[1] ?? ''

  for (const dir of path.split(delimiter).filter(isAbsolute)) {
    const shim = await readFile(join(dir, `${command}.cmd`), 'utf8').catch(() => '')
    const target = shim.match(/"%(?:~dp0|dp0%)\\([^"%]+)"\s+%\*/)?.[1]

    if (target !== undefined) {
      return /\.[cm]?js$/i.test(target) ? [process.execPath, join(dir, target)] : [join(dir, target)]
    }
  }

  return null
}

export const realRunner: Runner = async (argv, options) => {
  const [command = '', ...args] = argv
  const result = await runOnce(argv, options)

  if (!result.isNotFound || process.platform !== 'win32' || !/^[\w-]+$/.test(command)) {
    return result
  }

  const program = await behindShim(command, options.env ?? process.env)

  return program === null ? result : runOnce([...program, ...args], options)
}

const listAll = async (dir: string): Promise<string[]> => {
  const entries = await readdir(dir, { withFileTypes: true })
  const nested = await Promise.all(
    entries.map(entry => (entry.isDirectory() ? listAll(join(dir, entry.name)) : [join(dir, entry.name)])),
  )

  return nested.flat()
}

export const realFiles: Files = {
  read: path => readFile(path, 'utf8'),
  write: async (path, text) => {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, text, 'utf8')
  },
  exists: async path => {
    try {
      await stat(path)

      return true
    } catch {
      return false
    }
  },
  list: async dir => {
    try {
      return await listAll(dir)
    } catch {
      return []
    }
  },
  tempDir: () => mkdtemp(join(tmpdir(), 'dev-skills-ui-')),
  remove: path => rm(path, { recursive: true, force: true }),
}
