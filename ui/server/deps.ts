// What the server reaches outside itself: commands (`gh`, `git`, the tracker
// doc's own) and files. Tests hand in fakes; main.ts hands in the real ones.

import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import type { Env } from './programs.ts'
import { runProgram } from './run-program.ts'
import type { RunResult } from './run-program.ts'
import type { Streamer } from './stream-program.ts'

export type { RunResult }

// Runs a command by its argument vector, never through a shell. `env`
// replaces the server's own environment.
export type Runner = (argv: readonly string[], options: { cwd: string; env?: Env }) => Promise<RunResult>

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
  // Runs a program that prints as it works and can be stopped.
  stream: Streamer
  files: Files
  // The environment the server was started with.
  env: Env
  // Where the registry and settings live: the plugin's data folder.
  dataDir: string
  // The plugin this server belongs to, whose skills it runs.
  pluginRoot: string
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

export const realRunner: Runner = (argv, options) => runProgram(argv, options)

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
