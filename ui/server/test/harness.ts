// Seam 1: the server's HTTP API with a fake command runner. Tests call the
// API the browser calls; underneath, `gh`, `git` and the tracker doc's
// commands are answered by `answer` and recorded in `ran`.

import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after } from 'node:test'

import { createApp } from '../app.ts'
import type { Deps, Files, RunResult } from '../deps.ts'
import type { SkillRegistry } from '../skills.ts'
import type { StreamEnd, Streamer } from '../stream-program.ts'

export const TOKEN = 'test-token-0123456789abcdef'
export const DATA = '/data'
export const PLUGIN = '/plugin'

export type Answer = (argv: string[], cwd: string) => RunResult | string | undefined

// A harness program a test drives: it prints lines and ends when told to.
export type Program = {
  argv: string[]
  cwd: string
  env: Record<string, string | undefined>
  input: string
  // What the server wrote to it after `input`.
  written: string[]
  // The server ended its input, as it does once a stream-json turn replied.
  isInputEnded: boolean
  print: (...lines: unknown[]) => void
  end: (over?: Partial<StreamEnd>) => void
  isStopped: boolean
}

export type Fake = {
  // The harness programs started, in order.
  programs: Program[]
  url: string
  // `env` only when the server chose the environment itself.
  ran: { argv: string[]; cwd: string; env?: Record<string, string | undefined> }[]
  files: Map<string, string>
  answers: Answer[]
  // Requests carrying the cookie.
  get: (path: string) => Promise<Response>
  post: (path: string, body: unknown) => Promise<Response>
  stopped: () => boolean
  restarts: () => number
  // Moves the server's clock on.
  pass: (minutes: number) => void
  // What main.ts asks before it stops an idle server, in minutes.
  idleMinutes: () => number
  // Whether main.ts would stop it now, by the idle hours in its settings.
  isIdleTooLong: () => Promise<boolean>
  // What main.ts does before the server ends.
  close: () => Promise<void>
}

const normal = (path: string) => path.replaceAll('\\', '/')

// The fake starts with `answers` (the first that answers wins), any files,
// a gh/git that answers everything else with empty success, and no codex.
export const fake = async (
  options: { answers?: Answer[]; files?: Record<string, string>; dataDir?: string; now?: string; token?: string; env?: Record<string, string>; stream?: Streamer; pluginRoot?: string; skills?: SkillRegistry; isOutdated?: boolean; restartProblem?: string } = {},
): Promise<Fake> => {
  const files = new Map(Object.entries(options.files ?? {}).map(([path, text]) => [normal(path), text]))
  const ran: Fake['ran'] = []
  const programs: Program[] = []
  const answers = [...(options.answers ?? [])]
  let isStopped = false
  let restarts = 0
  let passed = 0
  let temps = 0

  const memory: Files = {
    read: async path => {
      const text = files.get(normal(path))

      if (text === undefined) {
        throw new Error(`ENOENT ${path}`)
      }

      return text
    },
    write: async (path, text) => {
      files.set(normal(path), text)
    },
    // Bytes are kept as one character each.
    readBytes: async path => {
      const text = files.get(normal(path))

      if (text === undefined) {
        throw new Error(`ENOENT ${path}`)
      }

      return Buffer.from(text, 'latin1')
    },
    writeBytes: async (path, bytes) => {
      files.set(normal(path), bytes.toString('latin1'))
    },
    // A folder exists when any file is under it, or it is marked with a
    // `.keep` file.
    exists: async path => {
      const want = normal(path).replace(/\/+$/, '')

      return [...files.keys()].some(file => file === want || file.startsWith(`${want}/`))
    },
    list: async dir => [...files.keys()].filter(file => file.startsWith(`${normal(dir)}/`)),
    tempDir: async () => {
      temps += 1

      return `/tmp/t${temps}`
    },
    remove: async path => {
      for (const file of [...files.keys()]) {
        if (file.startsWith(`${normal(path)}/`)) {
          files.delete(file)
        }
      }
    },
  }

  const stream: Streamer = (argv, { cwd, env, input, onLine }) => {
    let settle: (end: StreamEnd) => void = () => undefined
    const done = new Promise<StreamEnd>(resolve => {
      settle = resolve
    })
    const program: Program = {
      argv: [...argv],
      cwd: normal(cwd),
      env,
      input,
      written: [],
      isInputEnded: false,
      print: (...lines) => lines.forEach(line => onLine(typeof line === 'string' ? line : JSON.stringify(line))),
      end: over => settle({ code: 0, stderr: '', ...over }),
      isStopped: false,
    }

    programs.push(program)

    return {
      done,
      stop: async () => {
        program.isStopped = true
        settle({ code: 1, stderr: '' })
        await done
      },
      write: text => {
        program.written.push(text)
      },
      endInput: () => {
        program.isInputEnded = true
      },
    }
  }

  const deps: Deps = {
    stream: options.stream ?? stream,
    pluginRoot: options.pluginRoot ?? PLUGIN,
    run: async (argv, { cwd, env }) => {
      ran.push({ argv: [...argv], cwd: normal(cwd), ...(env === undefined ? {} : { env }) })

      // A machine without Codex, unless a test says otherwise.
      for (const answer of [...answers, when(['codex'], notFound)]) {
        const result = answer([...argv], normal(cwd))

        if (result !== undefined) {
          return typeof result === 'string' ? { code: 0, stdout: result, stderr: '' } : result
        }
      }

      return { code: 0, stdout: '', stderr: '' }
    },
    files: memory,
    env: options.env ?? {},
    dataDir: options.dataDir ?? DATA,
    token: options.token ?? TOKEN,
    version: '9.9.9',
    now: () => new Date(Date.parse(options.now ?? '2026-12-17T12:00:00Z') + passed),
    host: '127.0.0.1',
    port: 4747,
    stop: () => {
      isStopped = true
    },
    restart: async () => {
      restarts += 1

      return options.restartProblem ?? null
    },
    instance: 'server-1',
    isOutdated: async () => options.isOutdated ?? false,
    asset: async path => (path === 'index.html' ? { body: '<!doctype html><div id="root"></div>', type: 'text/html' } : null),
  }

  const app = createApp(deps, options.skills)
  const server = createServer((request, response) => void app.handle(request, response))

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  after(() => server.close())

  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const cookie = `dev_skills_ui=${encodeURIComponent(TOKEN)}`

  return {
    url,
    ran,
    programs,
    files,
    answers,
    get: path => fetch(`${url}${path}`, { headers: { cookie } }),
    post: (path, body) =>
      fetch(`${url}${path}`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    stopped: () => isStopped,
    restarts: () => restarts,
    pass: minutes => {
      passed += minutes * 60_000
    },
    idleMinutes: () => app.idleMs() / 60_000,
    isIdleTooLong: app.isIdleTooLong,
    close: app.close,
  }
}

// What the runner answers for a program that isn't on the machine.
export const notFound: RunResult = { code: 1, stdout: '', stderr: 'spawn ENOENT', isNotFound: true }

export const fail = (stderr: string): RunResult => ({ code: 1, stdout: '', stderr })

// Answers one command, by the start of its argument vector.
export const when =
  (prefix: string[], output: RunResult | string | ((argv: string[]) => RunResult | string)): Answer =>
  argv =>
    prefix.every((word, index) => argv[index] === word) ? (typeof output === 'function' ? output(argv) : output) : undefined

// A registered project at /repo/<name>, as the registry file holds it.
export const registryWith = (...entries: { slug: string; path: string; owner?: string; repo?: string; url?: string; lastUsedAt?: string; defaultBranch?: string }[]) =>
  JSON.stringify({
    projects: entries.map(entry => ({
      owner: 'acme',
      repo: entry.slug,
      url: `https://github.com/acme/${entry.slug}`,
      defaultBranch: 'main',
      lastUsedAt: '2026-12-01T00:00:00Z',
      ...entry,
    })),
  })
