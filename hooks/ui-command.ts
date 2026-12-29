// /dev-skills-ui: opens the dev-skills UI on the current project. Where the
// desktop app (alantoewsio/dev-skills-ui) is installed, the plain command
// opens that. Otherwise, and for every option, it is the plugin's own UI:
// it starts the server (ui/server/main.ts), or reopens it, and opens the
// browser. One server per
// machine; its settings (address, port, token) and the project registry live
// in the plugin's data folder. register.tsx registers the command; this
// module decides and acts. Functions that take `$` are declarations: the
// hooks loader follows `$` past an import only into a function declaration.

import type { EngineInterface } from 'claude-code'

export const DEFAULT_PORT = 4747
export const LOCALHOST = '127.0.0.1'
export const ANY_ADDRESS = '0.0.0.0'
const SETTINGS = 'ui-settings.json'

export type UiRequest =
  | { kind: 'open'; host: string; port: number | null; notes: string[] }
  | { kind: 'stop'; isRotating: boolean }
  | { kind: 'forget' }
  | { kind: 'usage'; message: string }

export type UiSettings = { host: string; port: number; token: string }

const USAGE = 'Usage: /dev-skills-ui [listen [<ip>]] [port <n>] | stop [rotate] | forget'

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/

// An IPv4 address, or an IPv6 one in its usual forms.
export const isIp = (text: string): boolean =>
  IPV4.test(text) || (/^[0-9a-f:]+$/i.test(text) && text.includes(':') && (text.match(/::/g) ?? []).length <= 1 && text.split(':').length <= 8)

// What the person asked for. `listen` alone is every address; an address
// that isn't one falls back to localhost, with a note saying so.
export const parseUiArgs = (args: string): UiRequest => {
  const words = args.trim().split(/\s+/).filter(Boolean)

  if (words[0] === 'stop') {
    return words.length === 1 || (words.length === 2 && words[1] === 'rotate')
      ? { kind: 'stop', isRotating: words[1] === 'rotate' }
      : { kind: 'usage', message: USAGE }
  }

  if (words[0] === 'forget') {
    return words.length === 1 ? { kind: 'forget' } : { kind: 'usage', message: USAGE }
  }

  let host = LOCALHOST
  let port: number | null = null
  const notes: string[] = []

  for (let at = 0; at < words.length; at += 1) {
    const word = words[at]
    const next = words[at + 1]

    if (word === 'listen') {
      if (next === undefined || next === 'port') {
        host = ANY_ADDRESS
      } else {
        at += 1
        host = isIp(next) ? next : LOCALHOST

        if (!isIp(next)) {
          notes.push(`"${next}" is not an IP address, so the UI listens on localhost only.`)
        }
      }
    } else if (word === 'port' && next !== undefined && /^\d+$/.test(next) && Number(next) >= 1 && Number(next) <= 65535) {
      at += 1
      port = Number(next)
    } else {
      return { kind: 'usage', message: USAGE }
    }
  }

  return { kind: 'open', host, port, notes }
}

// The address to reach a server on from this machine.
const reachable = (host: string): string => (host === ANY_ADDRESS || host === LOCALHOST ? LOCALHOST : host.includes(':') ? `[${host}]` : host)
const shown = (host: string): string => (host === ANY_ADDRESS || host === LOCALHOST ? 'localhost' : host.includes(':') ? `[${host}]` : host)

const firstLine = (text: string): string => text.trim().split(/\r?\n/)[0] ?? ''

const newToken = (): string => {
  const bytes = new Uint8Array(24)

  globalThis.crypto.getRandomValues(bytes)

  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

type Running = { version: string; host: string; port: number }

type Context = { dataDir: string; main: string; version: string }

async function readSettings($: EngineInterface, dataDir: string): Promise<UiSettings | null> {
  try {
    const parsed = JSON.parse(await $.fs.read(`${dataDir}/${SETTINGS}`)) as Partial<UiSettings>

    return typeof parsed.token === 'string' && typeof parsed.port === 'number'
      ? { host: typeof parsed.host === 'string' ? parsed.host : LOCALHOST, port: parsed.port, token: parsed.token }
      : null
  } catch {
    return null
  }
}

async function writeSettings($: EngineInterface, dataDir: string, settings: UiSettings): Promise<void> {
  await $.fs.write(`${dataDir}/${SETTINGS}`, `${JSON.stringify(settings, null, 2)}\n`)
}

// The server the settings name, when it is up and is ours.
async function probe($: EngineInterface, settings: UiSettings | null): Promise<Running | null> {
  if (settings === null) {
    return null
  }

  try {
    const answer = await $.http.fetch(`http://${reachable(settings.host)}:${settings.port}/_/health`)
    const body = JSON.parse(answer.text) as Partial<Running> & { app?: string }

    return answer.ok && body.app === 'dev-skills-ui' && typeof body.version === 'string'
      ? { version: body.version, host: String(body.host), port: Number(body.port) }
      : null
  } catch {
    return null
  }
}

async function call($: EngineInterface, settings: UiSettings, path: string, body: unknown): Promise<unknown> {
  const answer = await $.http.fetch(`http://${reachable(settings.host)}:${settings.port}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${settings.token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

  if (!answer.ok) {
    throw new Error(`${path} answered ${answer.status}`)
  }

  return JSON.parse(answer.text) as unknown
}

async function stopServer($: EngineInterface, settings: UiSettings): Promise<void> {
  await call($, settings, '/_/api/stop', {}).catch(() => undefined)

  for (let tries = 0; tries < 20; tries += 1) {
    if ((await probe($, settings)) === null) {
      return
    }

    await $.clock.sleep(150)
  }
}

async function node($: EngineInterface, context: Context, args: string[]): Promise<{ ok: boolean; output: Record<string, unknown> }> {
  const { exitCode, stdout, stderr } = await $.process.run(['node', context.main, ...args], { timeoutMs: 30_000 })
  let output: Record<string, unknown> = {}

  try {
    output = JSON.parse(firstLine(stdout)) as Record<string, unknown>
  } catch {
    output = { error: firstLine(stderr) || firstLine(stdout) || `exit code ${exitCode}` }
  }

  return { ok: exitCode === 0 && output.error === undefined, output }
}

// The server is TypeScript that Node runs as it is. Node does that without a
// flag from 22.18, and from 23.6 on the 23 line.
const canRunServer = (version: string): boolean => {
  const [major = 0, minor = 0] = version.split('.').map(Number)

  return major === 22 ? minor >= 18 : major === 23 ? minor >= 6 : major > 23
}

// Why this machine's Node can't run the server, or null when it can. Asked
// first, because an old Node's own error names only a line inside Node.
async function nodeProblem($: EngineInterface): Promise<string | null> {
  const needs = 'The dev-skills UI needs Node.js 22.18 or newer (on 23, 23.6)'
  const next = 'restart Claude Code, then run /dev-skills-ui again.'
  let version: string | undefined

  try {
    const { exitCode, stdout } = await $.process.run(['node', '--version'], { timeoutMs: 10_000 })

    version = exitCode === 0 ? /^v(\d+\.\d+\.\d+)/.exec(stdout.trim())?.[1] : undefined
  } catch {
    version = undefined
  }

  if (version === undefined) {
    return `${needs}, and \`node\` could not be run. Install Node.js, ${next}`
  }

  return canRunServer(version) ? null : `${needs}, and this machine has ${version}. Upgrade Node.js, ${next}`
}

async function openProject(
  $: EngineInterface,
  context: Context,
  request: Extract<UiRequest, { kind: 'open' }>,
): Promise<string> {
  const { dataDir } = context
  const saved = await readSettings($, dataDir)
  const port = request.port ?? saved?.port ?? DEFAULT_PORT
  const host = request.host
  const isLocal = host === LOCALHOST
  const running = await probe($, saved)
  const isSame = running !== null && running.host === host && running.port === port && running.version === context.version
  const lines = [...request.notes]
  let settings: UiSettings

  if (isSame && saved !== null) {
    settings = saved
  } else {
    const problem = await nodeProblem($)

    if (problem !== null) {
      return problem
    }

    if (running !== null && saved !== null) {
      await stopServer($, saved)
    }

    // Off localhost, or back from it, a token seen on a network never
    // outlives that exposure.
    settings = { host, port, token: isLocal && saved !== null && saved.host === LOCALHOST ? saved.token : newToken() }
    await writeSettings($, dataDir, settings)

    const started = await node($, context, ['start', '--data', dataDir, '--host', host, '--port', String(port)])

    if (!started.ok) {
      // Remember the address that last worked, not the one that failed.
      if (running !== null && saved !== null) {
        // The old server was stopped for this restart: bring it back as it was.
        await writeSettings($, dataDir, saved)
        await node($, context, ['start', '--data', dataDir, '--host', saved.host, '--port', String(saved.port)])
      } else {
        await writeSettings($, dataDir, { ...settings, host: saved?.host ?? LOCALHOST, port: saved?.port ?? DEFAULT_PORT })
      }

      return started.output.error === 'port-taken'
        ? `Port ${port} is taken by another program, so the dev-skills UI didn't start. Pick another with /dev-skills-ui port <n>.`
        : `The dev-skills UI didn't start: ${String(started.output.error)}`
    }

    lines.push(running === null ? `Started the dev-skills UI on ${shown(host)}:${port}.` : `Restarted the dev-skills UI on ${shown(host)}:${port}.`)
  }

  if (!isLocal) {
    lines.push(
      `Warning: it listens on ${host === ANY_ADDRESS ? 'every address' : host} with no TLS, so the access token crosses the network in the clear. Anyone who gets that token can also start an agent on this machine, through Skill runs.${isSame ? '' : ' It has a new token, and every browser must open the new link.'}`,
    )
  }

  const root = await $.process.run(['git', 'rev-parse', '--show-toplevel'], { timeoutMs: 10_000 })

  if (root.exitCode !== 0) {
    return [...lines, 'This folder is not in a git repository, so there is no project to open.'].join('\n')
  }

  const { slug } = (await call($, settings, '/_/api/register', { path: root.stdout.trim() })) as { slug: string }
  const page = `http://${shown(host)}:${port}/${slug}/`
  const opened = await node($, context, ['open', `${page}?token=${settings.token}`])

  lines.push(opened.ok ? `Opened ${page} in your browser.` : `Open ${page}?token=${settings.token} in your browser.`)

  return lines.join('\n')
}

// The desktop app's program, where its installer says it put it; null when
// the app is not installed. The key is the installer's AppId, and Windows
// is the only system the app has an installer for.
const APP_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\dev-skills-ui_is1'

async function findApp($: EngineInterface): Promise<string | null> {
  try {
    const { exitCode, stdout } = await $.process.run(['reg', 'query', APP_KEY, '/v', 'InstallLocation'], { timeoutMs: 10_000 })
    const folder = exitCode === 0 ? /InstallLocation\s+REG_SZ\s+(.+)/.exec(stdout)?.[1]?.trim() : undefined

    if (folder === undefined) {
      return null
    }

    const program = `${folder.replace(/[\\/]+$/, '')}\\dev-skills.exe`

    return (await $.fs.exists(program)) ? program : null
  } catch {
    return null
  }
}

// Opens the app on this folder's project. An app that is open already takes
// the folder and shows it in its own window.
async function openApp($: EngineInterface, program: string): Promise<string> {
  const root = await $.process.run(['git', 'rev-parse', '--show-toplevel'], { timeoutMs: 10_000 })
  const folder = root.exitCode === 0 ? root.stdout.trim() : null
  // `start` returns at once and leaves the app running. The folder goes as
  // the working directory, so cmd never reads its name.
  const started = await $.process.run(
    ['cmd', '/c', 'start', '', program, ...(folder === null ? [] : ['.'])],
    folder === null ? { timeoutMs: 10_000 } : { cwd: folder, timeoutMs: 10_000 },
  )

  if (started.exitCode !== 0) {
    return `The dev-skills UI app didn't start: ${firstLine(started.stderr) || `exit code ${started.exitCode}`}`
  }

  return folder === null
    ? 'Opened the dev-skills UI app. This folder is not in a git repository, so there is no project to open.'
    : 'Opened this project in the dev-skills UI app.'
}

// What the command prints: display-only, so the token in a fallback link
// never reaches the model.
export async function runUiCommand($: EngineInterface, args: string): Promise<string> {
  const request = parseUiArgs(args)

  if (request.kind === 'usage') {
    return request.message
  }

  // The plain command goes to the app when it is installed. An option asks
  // for the plugin's own UI, which is the one that has them.
  if (request.kind === 'open' && request.host === LOCALHOST && request.port === null) {
    const program = await findApp($)

    if (program !== null) {
      return openApp($, program)
    }
  }

  const env = await $.process.hookEnv()
  const dataDir = env.CLAUDE_PLUGIN_DATA ?? ''
  const { version } = JSON.parse(await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`)) as { version?: string }
  const context: Context = { dataDir, main: `${$.plugin.root}/ui/server/main.ts`, version: version ?? '0.0.0' }

  if (request.kind === 'forget') {
    const problem = await nodeProblem($)

    if (problem !== null) {
      return problem
    }

    const root = await $.process.run(['git', 'rev-parse', '--show-toplevel'], { timeoutMs: 10_000 })
    const path = root.exitCode === 0 ? root.stdout.trim() : ''
    const forgotten = await node($, context, ['forget', '--data', dataDir, '--path', path])

    return forgotten.ok && typeof forgotten.output.forgotten === 'string'
      ? `Forgot /${forgotten.output.forgotten}/. Run /dev-skills-ui here to add it again.`
      : 'This project is not in the dev-skills UI.'
  }

  const saved = await readSettings($, dataDir)

  if (request.kind === 'stop') {
    const running = await probe($, saved)

    if (running !== null && saved !== null) {
      await stopServer($, saved)
    }

    if (request.isRotating) {
      await writeSettings($, dataDir, { host: saved?.host ?? LOCALHOST, port: saved?.port ?? DEFAULT_PORT, token: newToken() })

      return `${running === null ? 'The dev-skills UI was not running.' : 'Stopped the dev-skills UI.'} Issued a new token: browsers that had the old one must open the UI again.`
    }

    return running === null ? 'The dev-skills UI was not running.' : 'Stopped the dev-skills UI.'
  }

  return openProject($, context, request)
}
