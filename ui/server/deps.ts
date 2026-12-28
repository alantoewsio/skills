// What the server reaches outside itself: commands (`gh`, `git`, the tracker
// doc's own) and files. Tests hand in fakes; main.ts hands in the real ones.

import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import type { Env } from './programs.ts'
import type { RunResult } from './run-program.ts'
import type { Streamer } from './stream-program.ts'

export type { RunResult }

// Runs a command by its argument vector, never through a shell. `env`
// replaces the server's own environment.
export type Runner = (argv: readonly string[], options: { cwd: string; env?: Env }) => Promise<RunResult>

export type Files = {
  read: (path: string) => Promise<string>
  // All or nothing: a server killed meanwhile leaves the old file.
  write: (path: string, text: string) => Promise<void>
  // The same for a file's bytes, such as an attachment.
  readBytes: (path: string) => Promise<Buffer>
  writeBytes: (path: string, bytes: Buffer) => Promise<void>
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
  // Replaces this server with a new one at the same address, from the files
  // on disk. Null once that is under way; else why it can't, and this
  // server goes on.
  restart: () => Promise<string | null>
  // Names this server process, so a page can tell its successor from it.
  instance: string
  // Whether the UI's own files changed since this server started.
  isOutdated: () => Promise<boolean>
  // A built client file by its path under the client folder, or null.
  asset: (path: string) => Promise<{ body: Buffer | string; type: string } | null>
}

const listAll = async (dir: string): Promise<string[]> => {
  const entries = await readdir(dir, { withFileTypes: true })
  const nested = await Promise.all(
    entries.map(entry => (entry.isDirectory() ? listAll(join(dir, entry.name)) : [join(dir, entry.name)])),
  )

  return nested.flat()
}

// Windows refuses to replace a file while another program, such as a virus
// scanner, has it open. That is over in a moment.
const replace = async (from: string, to: string, tries = 10): Promise<void> => {
  try {
    await rename(from, to)
  } catch (error) {
    if (tries === 0 || !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')) {
      throw error
    }

    await new Promise(resolve => setTimeout(resolve, 20))

    return replace(from, to, tries - 1)
  }
}

let writes = 0

const writeWhole = async (path: string, content: string | Buffer): Promise<void> => {
  await mkdir(dirname(path), { recursive: true })
  writes += 1
  const next = `${path}.${process.pid}-${writes}.tmp`

  try {
    await writeFile(next, content)
    await replace(next, path)
  } finally {
    await rm(next, { force: true })
  }
}

export const realFiles: Files = {
  read: path => readFile(path, 'utf8'),
  write: (path, text) => writeWhole(path, text),
  readBytes: path => readFile(path),
  writeBytes: (path, bytes) => writeWhole(path, bytes),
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
