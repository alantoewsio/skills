// Build and launch (ticket #86): the UAT stage runs the project's declared
// launch config from the Build's worktree, so the user tries what was built,
// and never their own working copy. The config is the project's own
// `.claude/launch.json` (its checkout, which the Build never writes), else a
// launch command saved for the project in the UI, else the worktree's
// `.claude/launch.json`, which the Build may have written and so runs only
// once the user confirms its words. Each is run by its words, never through
// a shell, and only the words the user was shown.

import { join } from 'node:path'

import type { Deps } from './deps.ts'
import { harnessEnv } from './programs.ts'
import { samePath } from './registry.ts'
import type { Entry } from './registry.ts'
import type { StreamEnd, Streamed } from './stream-program.ts'
import type { Launch, LaunchConfig } from './types.ts'

const LINES_KEPT = 500
const LINE_KEPT = 2_000
export const COMMAND_LENGTH = 2_000

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''

// A command line as its words: spaces part them, and single or double
// quotes keep spaces in one. No escapes, no variables, no operators: those
// are a shell's, and there is none. Null when it has no words, a quote is
// left open, or it is more than one line.
export const wordsOf = (line: string): string[] | null => {
  if (/[\r\n]/.test(line) || line.length > COMMAND_LENGTH) {
    return null
  }

  const words: string[] = []
  let word: string | null = null
  let quote: '"' | "'" | null = null

  for (const char of line) {
    if (quote !== null) {
      if (char === quote) {
        quote = null
      } else {
        word = (word ?? '') + char
      }
    } else if (char === '"' || char === "'") {
      quote = char
      word ??= ''
    } else if (/\s/.test(char)) {
      if (word !== null) {
        words.push(word)
        word = null
      }
    } else {
      word = (word ?? '') + char
    }
  }

  if (quote !== null) {
    return null
  }

  if (word !== null) {
    words.push(word)
  }

  return words.length === 0 ? null : words
}

// ---------------------------------------------------------------- the saved command
type Saved = { projects: { path: string; command: string }[] }

const savedPath = (dataDir: string): string => join(dataDir, 'launch-commands.json')

const readSaved = async ({ files, dataDir }: Deps): Promise<Saved> => {
  try {
    const parsed: unknown = JSON.parse(await files.read(savedPath(dataDir)))
    const projects = isObject(parsed) && Array.isArray(parsed.projects) ? parsed.projects : []

    return { projects: projects.flatMap(one => (isObject(one) && typeof one.path === 'string' && isText(one.command) ? [{ path: one.path, command: one.command }] : [])) }
  } catch {
    return { projects: [] }
  }
}

export const savedCommand = async (deps: Deps, entry: Entry): Promise<string | null> =>
  (await readSaved(deps)).projects.find(one => samePath(one.path, entry.path))?.command ?? null

// The launch command a request saves: a command line with words, or null to
// clear it. Undefined when the request is neither.
export const parseCommand = (raw: unknown): { command: string | null } | undefined => {
  if (!isObject(raw) || !('command' in raw)) {
    return undefined
  }

  const { command } = raw

  if (command === null) {
    return { command: null }
  }

  return typeof command === 'string' && wordsOf(command) !== null ? { command: command.trim() } : undefined
}

let last: Promise<unknown> = Promise.resolve()

// Saves run one after another, as the settings' do.
export const saveCommand = (deps: Deps, entry: Entry, command: string | null): Promise<void> => {
  const mine = last.then(async () => {
    const saved = await readSaved(deps)
    const others = saved.projects.filter(one => !samePath(one.path, entry.path))
    const next: Saved = { projects: command === null ? others : [...others, { path: entry.path, command }] }

    await deps.files.write(savedPath(deps.dataDir), `${JSON.stringify(next, null, 2)}\n`)
  })

  last = mine.catch(() => undefined)

  return mine
}

// ---------------------------------------------------------------- the config
// The first configuration of a launch.json that names a program.
const fromLaunchJson = (text: string): Omit<LaunchConfig, 'build'> | null => {
  let parsed: unknown

  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }

  const configurations = isObject(parsed) && Array.isArray(parsed.configurations) ? parsed.configurations : []

  for (const one of configurations) {
    if (!isObject(one) || !isText(one.runtimeExecutable)) {
      continue
    }

    const args = Array.isArray(one.runtimeArgs) ? one.runtimeArgs : []

    if (!args.every(arg => typeof arg === 'string')) {
      continue
    }

    return { source: 'launch.json', name: isText(one.name) ? one.name : one.runtimeExecutable, argv: [one.runtimeExecutable, ...(args as string[])] }
  }

  return null
}

const readLaunchJson = (deps: Deps, folder: string): Promise<Omit<LaunchConfig, 'build'> | null> =>
  deps.files.read(join(folder, '.claude', 'launch.json')).then(fromLaunchJson, () => null)

const isSameArgv = (one: readonly string[], other: readonly string[]): boolean => one.length === other.length && one.every((word, at) => word === other[at])

// What Build and launch runs for a Build whose worktree is at `worktree`:
// the project's own launch.json, else its saved command, else the
// worktree's launch.json as the Build left it. `build` gives the worktree's
// words when they differ from what runs, so the user sees what the Build
// declared. Null when there is none of the three.
export const launchConfig = async (deps: Deps, entry: Entry, worktree: string): Promise<LaunchConfig | null> => {
  const fromBuild = await readLaunchJson(deps, worktree)
  const beside = (argv: string[]): string[] | null => (fromBuild === null || isSameArgv(fromBuild.argv, argv) ? null : fromBuild.argv)
  const declared = await readLaunchJson(deps, entry.path)

  if (declared !== null) {
    return { ...declared, build: beside(declared.argv) }
  }

  const command = await savedCommand(deps, entry)
  const argv = command === null ? null : wordsOf(command)

  if (command !== null && argv !== null) {
    return { source: 'settings', name: command, argv, build: beside(argv) }
  }

  return fromBuild === null ? null : { ...fromBuild, source: 'build', build: null }
}

// Why a launch of `config` the user asked for with `argv` must not start:
// the words differ from what was shown (the config changed since), or the
// Build declared them and the user did not confirm. Null when it may start.
export const launchRefusal = (config: LaunchConfig, argv: unknown, isConfirmed: unknown): 'changed' | 'confirm' | null => {
  if (!Array.isArray(argv) || !argv.every(word => typeof word === 'string') || !isSameArgv(argv, config.argv)) {
    return 'changed'
  }

  return config.source === 'build' && isConfirmed !== true ? 'confirm' : null
}

// ---------------------------------------------------------------- the programs
type Running = { launch: Launch; program: Streamed | null; stop?: () => Promise<void> }

// The programs launched, one per Idea of a project at most, kept while the
// server lives: a launch is something to try, not something to resume.
export const createLaunches = (deps: Deps) => {
  const launched = new Map<string, Running>()
  const keyOf = (entry: Entry, idea: number) => `${entry.path.replaceAll('\\', '/').toLowerCase()}#${idea}`
  const now = () => deps.now().toISOString()

  const keep = (launch: Launch, line: string) => {
    launch.lines.push(line.length > LINE_KEPT ? `${line.slice(0, LINE_KEPT)}…` : line)

    if (launch.lines.length > LINES_KEPT) {
      launch.lines.splice(0, launch.lines.length - LINES_KEPT)
    }
  }

  const read = (entry: Entry, idea: number): Launch | null => launched.get(keyOf(entry, idea))?.launch ?? null

  // Starts `config` in `cwd`, unless the Idea's last launch still runs.
  const start = (entry: Entry, idea: number, config: LaunchConfig, cwd: string): Launch => {
    const key = keyOf(entry, idea)
    const before = launched.get(key)

    if (before?.launch.state === 'running') {
      return before.launch
    }

    const launch: Launch = { state: 'running', argv: config.argv, startedAt: now(), endedAt: null, code: null, lines: [] }
    const running: Running = { launch, program: null }
    let isStopped = false

    launched.set(key, running)
    running.program = deps.stream(config.argv, { cwd, env: harnessEnv(deps.env), input: '', onLine: line => keep(launch, line) })
    void running.program.done
      .catch((error: unknown): StreamEnd => ({ code: 1, stderr: error instanceof Error ? error.message : String(error) }))
      .then(end => {
        end.stderr.split(/\r?\n/).filter(line => line.trim() !== '').forEach(line => keep(launch, line))
        launch.state = 'ended'
        launch.endedAt = now()
        launch.code = isStopped ? null : end.code
      })
    running.stop = async () => {
      isStopped = true
      await running.program?.stop()
    }

    return launch
  }

  const stop = async (entry: Entry, idea: number): Promise<Launch | null> => {
    const running = launched.get(keyOf(entry, idea))

    if (running?.launch.state === 'running') {
      await running.stop?.()
    }

    return running?.launch ?? null
  }

  return {
    read,
    start,
    stop,
    isRunning: () => [...launched.values()].some(one => one.launch.state === 'running'),
    close: async () => {
      await Promise.allSettled([...launched.values()].filter(one => one.launch.state === 'running').map(one => one.stop?.()))
    },
  }
}
