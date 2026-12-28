// The dev-skills UI server's command line, run by the /dev-skills-ui mod
// command with the plugin data folder:
//
//   node main.ts start --data <dir> --host <ip> --port <n>
//     starts `serve` in the background and waits until it answers; prints
//     {"ok":true} or {"error":"port-taken"} / {"error":"<why>"}.
//   node main.ts serve --data <dir> --host <ip> --port <n>
//     the server itself, in the foreground; it stops after the idle hours set in
//     Settings (24 unless changed).
//     Stopping it ends every Skill run's harness; the runs stay saved.
//   node main.ts check --data <dir>
//     loads the server and its settings without starting it, so a restart
//     knows the files on disk work before the running server stops.
//   node main.ts open <url>       opens the URL in the default browser.
//   node main.ts forget --data <dir> --path <folder>
//     drops a project from the registry, whether or not the server runs.

import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { dirname, extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp } from './app.ts'
import { realFiles } from './deps.ts'
import { windowsProgram } from './programs.ts'
import { runProgram } from './run-program.ts'
import { realStreamer } from './stream-program.ts'
import { forget, readRegistry, writeRegistry } from './registry.ts'

const MAIN = fileURLToPath(import.meta.url)
const here = dirname(MAIN)
const pluginRoot = join(here, '..', '..')
const clientDir = join(here, '..', 'dist')

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}

const option = (args: string[], name: string): string | undefined => {
  const at = args.indexOf(`--${name}`)

  return at === -1 ? undefined : args[at + 1]
}

const print = (value: unknown) => process.stdout.write(`${JSON.stringify(value)}\n`)

const pluginVersion = (): string => {
  try {
    return (JSON.parse(readFileSync(join(pluginRoot, '.claude-plugin', 'plugin.json'), 'utf8')) as { version?: string }).version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
}

const readToken = (dataDir: string): string => {
  const settings = JSON.parse(readFileSync(join(dataDir, 'ui-settings.json'), 'utf8')) as { token?: unknown }

  if (typeof settings.token !== 'string' || settings.token.length < 16) {
    throw new Error('no token in ui-settings.json')
  }

  return settings.token
}

const asset = async (path: string) => {
  const file = normalize(join(clientDir, path))

  if (!file.startsWith(clientDir + sep)) {
    return null
  }

  try {
    return { body: await readFile(file), type: TYPES[extname(file)] ?? 'application/octet-stream' }
  } catch {
    return null
  }
}

// How long a stop waits for the harnesses to end before the server ends
// anyway, and their guards (guard.ts) with it. /dev-skills-ui waits 3 seconds.
const CLOSE_MS = 2_000

// When the newest of the UI's own files changed: the server's, the hooks
// module it shares, and the built page.
const newestFile = async (): Promise<number> => {
  const server = (await readdir(here)).filter(name => name.endsWith('.ts')).map(name => join(here, name))
  const times = await Promise.all([...server, join(pluginRoot, 'hooks', 'backlog.ts'), join(clientDir, 'index.html')].map(async file => (await stat(file)).mtimeMs))

  return Math.max(...times)
}

const launchServer = (dataDir: string, host: string, port: number) =>
  spawn(process.execPath, [MAIN, 'serve', '--data', dataDir, '--host', host, '--port', String(port)], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  }).unref()

const serve = (dataDir: string, host: string, port: number) => {
  const startedAt = Date.now()
  let isStopping = false
  let willRestart = false
  const server = createServer()
  const app = createApp({
    run: runProgram,
    stream: realStreamer,
    pluginRoot,
    files: realFiles,
    env: process.env,
    dataDir,
    token: readToken(dataDir),
    version: pluginVersion(),
    now: () => new Date(),
    host,
    port,
    stop: () => void stop(),
    restart,
    instance: randomUUID(),
    isOutdated: async () => (await newestFile()) > startedAt,
    asset,
  })

  // The harnesses end first: a new server can't start while this one holds
  // the port, so it never meets a harness of the old one.
  const stop = async (isRestart = false) => {
    // The latest request decides whether a new server follows.
    willRestart = isRestart

    if (isStopping) {
      return
    }

    isStopping = true
    await Promise.race([app.close(), new Promise(resolve => setTimeout(resolve, CLOSE_MS))])
    server.close(() => {
      // The port is free from here on.
      if (willRestart) {
        launchServer(dataDir, host, port)
      }

      process.exit(0)
    })
    server.closeAllConnections()
  }

  // The new files are tried first: if they can't start, this server stays.
  async function restart(): Promise<string | null> {
    const tried = await runProgram([process.execPath, MAIN, 'check', '--data', dataDir], { cwd: here })

    if (tried.code !== 0) {
      const lines = tried.stderr.split(/\r?\n/).filter(line => line.trim() !== '')

      return `The new server can't start, so this one is still running: ${(lines.find(line => /Error\b/.test(line)) ?? lines[0] ?? `exit code ${tried.code}`).trim()}`
    }

    // The answer reaches the page first.
    setTimeout(() => void stop(true), 50)

    return null
  }

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => void stop())
  }

  server.on('request', (request, response) => void app.handle(request, response))
  server.listen(port, host)
  setInterval(() => {
    void app.isIdleTooLong().then(async isTooLong => {
      if (isTooLong) {
        await stop()
      }
    })
  }, 60_000).unref()
}

// Whether something already listens there: our own server answers /_/health.
const isPortFree = (host: string, port: number): Promise<boolean> =>
  new Promise(resolve => {
    const probe = createNetServer()

    probe.once('error', () => resolve(false))
    probe.listen(port, host, () => probe.close(() => resolve(true)))
  })

const health = async (host: string, port: number): Promise<boolean> => {
  try {
    const answer = await fetch(`http://${host === '0.0.0.0' ? '127.0.0.1' : host === '::' ? '[::1]' : host.includes(':') ? `[${host}]` : host}:${port}/_/health`)

    return answer.ok
  } catch {
    return false
  }
}

const start = async (dataDir: string, host: string, port: number) => {
  if (!(await isPortFree(host, port))) {
    print({ error: 'port-taken' })
    process.exitCode = 3

    return
  }

  launchServer(dataDir, host, port)

  for (let tries = 0; tries < 50; tries += 1) {
    if (await health(host, port)) {
      print({ ok: true })

      return
    }

    await new Promise(resolve => setTimeout(resolve, 200))
  }

  print({ error: 'The server did not answer within 10 seconds.' })
  process.exitCode = 1
}

// The default browser, by the platform's own opener (no shell).
const open = (url: string) => {
  const [command, ...args] =
    process.platform === 'win32'
      ? [windowsProgram(process.env, 'rundll32.exe'), 'url.dll,FileProtocolHandler', url]
      : process.platform === 'darwin'
        ? ['open', url]
        : ['xdg-open', url]

  spawn(command as string, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref()
  print({ ok: true })
}

const main = async () => {
  const [command = '', ...args] = process.argv.slice(2)
  const dataDir = option(args, 'data') ?? ''
  const host = option(args, 'host') ?? '127.0.0.1'
  const port = Number(option(args, 'port') ?? 4747)

  switch (command) {
    case 'serve':
      return serve(dataDir, host, port)
    case 'start':
      return start(dataDir, host, port)
    case 'check':
      readToken(dataDir)

      return print({ ok: true })
    case 'open':
      return open(args[0] ?? '')
    case 'forget': {
      const next = forget(await readRegistry(realFiles, dataDir), option(args, 'path') ?? '')

      await writeRegistry(realFiles, dataDir, next.registry)

      return print({ forgotten: next.forgotten?.slug ?? null })
    }
    default:
      print({ error: `unknown command ${command}` })
      process.exitCode = 2
  }
}

await main()
