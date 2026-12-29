import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

// Seam 2: /dev-skills-ui in the mod harness. A pretend machine stands in for
// the server (its /_/health and API), its command line (node main.ts start,
// open, forget) and the settings file, so each test checks what the command
// decided: start, restart or only reopen; the address; the port; the token.

type Server = { host: string; port: number; version: string; token: string }

const DATA = '/plugin-data'
const SETTINGS = `${DATA}/ui-settings.json`

const machine = (
  on: On,
  options: { version?: string; running?: Server; settings?: object; foreignPorts?: number[]; isGitRepo?: boolean; node?: string | null; app?: string; isAppFileThere?: boolean; appExitCode?: number } = {},
) => {
  const state = {
    version: options.version ?? '1.4.0',
    server: options.running ?? null as Server | null,
    files: new Map<string, string>(options.settings === undefined ? [] : [[SETTINGS, JSON.stringify(options.settings)]]),
    starts: [] as string[][],
    opened: [] as string[],
    stops: 0,
    registered: [] as string[],
    forgotten: [] as string[],
    appStarts: [] as { argv: string[]; cwd: string | undefined }[],
  }
  const reach = (host: string) => (host === '0.0.0.0' ? '127.0.0.1' : host)
  const settings = () => JSON.parse(state.files.get(SETTINGS) ?? '{}') as { host: string; port: number; token: string }
  const result = (stdout: string, exitCode = 0) => ({
    value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  })

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: DATA } }))
  on('clock.sleep', () => ({ value: undefined }))
  on('fs.read', (_, e) => {
    const path = String(e.path).replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')

    if (path.endsWith('.claude-plugin/plugin.json')) {
      return { value: JSON.stringify({ name: 'dev-skills', version: state.version }) }
    }

    const text = state.files.get(path)

    if (text === undefined) {
      throw new Error(`ENOENT: ${path}`)
    }

    return { value: text }
  })
  on('fs.exists', (_, e) => ({ value: options.isAppFileThere !== false && String(e.path) === `${options.app}\\dev-skills.exe` }))
  on('fs.write', (_, e) => {
    state.files.set(String(e.path).replaceAll('\\', '/').replace(/^[A-Za-z]:/, ''), e.text)

    return { value: undefined }
  })
  on('http.fetch', (_, e) => {
    const url = new URL(e.url)
    const port = Number(url.port)
    const server = state.server
    const answer = (status: number, body: unknown) => ({
      value: { status, ok: status < 300, headers: {}, text: typeof body === 'string' ? body : JSON.stringify(body) },
    })

    if (options.foreignPorts?.includes(port)) {
      return answer(200, '<html>someone else</html>')
    }

    if (server === null || port !== server.port || url.hostname.replace(/^\[|\]$/g, '') !== reach(server.host)) {
      throw new Error('connect ECONNREFUSED')
    }

    if (url.pathname === '/_/health') {
      return answer(200, { app: 'dev-skills-ui', version: server.version, host: server.host, port: server.port })
    }

    if (e.init?.headers?.authorization !== `Bearer ${server.token}`) {
      return answer(401, { error: 'no' })
    }

    if (url.pathname === '/_/api/stop') {
      state.stops += 1
      state.server = null

      return answer(200, { stopping: true })
    }

    if (url.pathname === '/_/api/register') {
      state.registered.push(String(JSON.parse(String(e.init.body)).path))

      return answer(200, { slug: 'app' })
    }

    return answer(404, {})
  })
  on('process.run', (_, e) => {
    const argv = [...e.argv]

    if (argv[0] === 'git') {
      return options.isGitRepo === false ? result('', 128) : result('/work/app\n')
    }

    // The desktop app: where its installer put it, and its start.
    if (argv[0] === 'reg') {
      return options.app === undefined ? result('', 1) : result(`\r\nHKEY_CURRENT_USER\\${argv[2]?.slice(5)}\r\n    InstallLocation    REG_SZ    ${options.app}\\\r\n\r\n`)
    }

    if (argv[0] === 'cmd') {
      state.appStarts.push({ argv, cwd: e.init?.cwd })

      return result('', options.appExitCode ?? 0)
    }

    if (options.node === null) {
      throw new Error('spawn node ENOENT')
    }

    if (argv[1] === '--version') {
      return result(`${options.node ?? 'v24.0.0'}\n`)
    }

    const [, , command, ...rest] = argv
    const flag = (name: string) => rest[rest.indexOf(`--${name}`) + 1] ?? ''

    if (command === 'start') {
      state.starts.push(argv.slice(2))
      const port = Number(flag('port'))

      if (options.foreignPorts?.includes(port)) {
        return result('{"error":"port-taken"}\n', 3)
      }

      state.server = { host: flag('host'), port, version: state.version, token: settings().token }

      return result('{"ok":true}\n')
    }

    if (command === 'open') {
      state.opened.push(rest[0] ?? '')

      return result('{"ok":true}\n')
    }

    if (command === 'forget') {
      state.forgotten.push(flag('path'))

      return result('{"forgotten":"app"}\n')
    }

    return result('', 1)
  })

  return { state, settings }
}

const run = async ($: Engine, args = '') => {
  await $.session.start({ cwd: '/work/app', surface: 'terminal', isInteractive: true })
  const { text } = await $.command.run({
    command: 'dev-skills-ui',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 120 },
  })

  return text ?? ''
}

const tokenOf = (url: string | undefined) => new URL(url ?? 'http://x/').searchParams.get('token')

test('with no server running it starts one on localhost:4747 and opens the project', async ($, on) => {
  const { state, settings } = machine(on)
  const text = await run($)

  expect(state.starts).toEqual([['start', '--data', DATA, '--host', '127.0.0.1', '--port', '4747']])
  expect(state.registered).toEqual(['/work/app'])
  expect(state.opened.length).toBe(1)
  expect(state.opened[0]).toMatch(/^http:\/\/localhost:4747\/app\/\?token=[0-9a-f]{48}$/)
  expect(tokenOf(state.opened[0])).toBe(settings().token)
  expect(text).toMatch(/Started the dev-skills UI on localhost:4747/)
  expect(text).toMatch(/Opened http:\/\/localhost:4747\/app\/ in your browser/)
  // The token stays out of the transcript when the browser opened.
  expect(text).not.toMatch(/token=/)
  expect(text).not.toMatch(/no TLS|start an agent/)
})

test('run again with the same options it only reopens the tab', async ($, on) => {
  const token = 'a'.repeat(48)
  const { state } = machine(on, {
    settings: { host: '127.0.0.1', port: 4747, token },
    running: { host: '127.0.0.1', port: 4747, version: '1.4.0', token },
  })
  const text = await run($)

  expect(state.starts).toEqual([])
  expect(state.stops).toBe(0)
  expect(state.opened).toEqual([`http://localhost:4747/app/?token=${token}`])
  expect(text).not.toMatch(/Started|Restarted/)
})

test('a newer plugin version restarts the server', async ($, on) => {
  const token = 'a'.repeat(48)
  const { state } = machine(on, {
    version: '1.5.0',
    settings: { host: '127.0.0.1', port: 4747, token },
    running: { host: '127.0.0.1', port: 4747, version: '1.4.0', token },
  })
  const text = await run($)

  expect(state.stops).toBe(1)
  expect(state.starts.length).toBe(1)
  expect(state.server?.version).toBe('1.5.0')
  expect(text).toMatch(/Restarted the dev-skills UI/)
})

test('listen binds every address, with a new token and a no-TLS warning', async ($, on) => {
  const token = 'a'.repeat(48)
  const { state, settings } = machine(on, {
    settings: { host: '127.0.0.1', port: 4747, token },
    running: { host: '127.0.0.1', port: 4747, version: '1.4.0', token },
  })
  const text = await run($, 'listen')

  expect(state.stops).toBe(1)
  expect(state.starts).toEqual([['start', '--data', DATA, '--host', '0.0.0.0', '--port', '4747']])
  expect(settings().token).not.toBe(token)
  expect(text).toMatch(/every address with no TLS/)
  expect(text).toMatch(/Anyone who gets that token can also start an agent on this machine/)
})

test('listen <ip> binds that address', async ($, on) => {
  const { state } = machine(on)
  const text = await run($, 'listen 192.168.1.5')

  expect(state.starts[0]).toEqual(['start', '--data', DATA, '--host', '192.168.1.5', '--port', '4747'])
  expect(state.opened[0]).toMatch(/^http:\/\/192\.168\.1\.5:4747\/app\//)
  expect(text).toMatch(/192\.168\.1\.5 with no TLS/)
})

test('an address that is not one falls back to localhost and says why', async ($, on) => {
  const { state } = machine(on)
  const text = await run($, 'listen not-an-ip')

  expect(state.starts[0]).toEqual(['start', '--data', DATA, '--host', '127.0.0.1', '--port', '4747'])
  expect(text).toMatch(/"not-an-ip" is not an IP address, so the UI listens on localhost only/)
  expect(text).not.toMatch(/no TLS/)
})

test('back on localhost after listening on a network, the token is new again', async ($, on) => {
  const token = 'a'.repeat(48)
  const { settings } = machine(on, {
    settings: { host: '0.0.0.0', port: 4747, token },
    running: { host: '0.0.0.0', port: 4747, version: '1.4.0', token },
  })

  await run($)

  expect(settings().host).toBe('127.0.0.1')
  expect(settings().token).not.toBe(token)
})

test('port <n> starts there, and later runs reuse it', async ($, on) => {
  const { state, settings } = machine(on)

  await run($, 'port 5000')
  expect(state.starts[0]).toEqual(['start', '--data', DATA, '--host', '127.0.0.1', '--port', '5000'])
  expect(settings().port).toBe(5000)

  await run($)
  expect(state.starts.length).toBe(1)
  expect(state.opened[1]).toMatch(/^http:\/\/localhost:5000\/app\//)
})

test('a port taken by something else is reported and nothing starts', async ($, on) => {
  const { state, settings } = machine(on, { foreignPorts: [4747] })
  const text = await run($)

  expect(text).toBe("Port 4747 is taken by another program, so the dev-skills UI didn't start. Pick another with /dev-skills-ui port <n>.")
  expect(state.server).toBe(null)
  expect(state.opened).toEqual([])
  expect(settings().port).toBe(4747)
})

test('a taken port asked for is not remembered', async ($, on) => {
  const { settings } = machine(on, { foreignPorts: [5000] })

  expect(await run($, 'port 5000')).toMatch(/^Port 5000 is taken/)
  expect(settings().port).toBe(4747)
})

for (const old of ['v22.11.0', 'v22.17.1', 'v23.5.0', 'v20.19.0']) {
  test(`Node ${old} can't run the server: it says so and starts nothing`, async ($, on) => {
    const { state } = machine(on, { node: old })

    expect(await run($)).toBe(
      `The dev-skills UI needs Node.js 22.18 or newer (on 23, 23.6), and this machine has ${old.slice(1)}. Upgrade Node.js, restart Claude Code, then run /dev-skills-ui again.`,
    )
    expect(state.starts).toEqual([])
    expect(state.opened).toEqual([])
    expect(state.files.size).toBe(0)
  })
}

for (const enough of ['v22.18.0', 'v23.6.0', 'v24.0.0']) {
  test(`Node ${enough} starts the server`, async ($, on) => {
    const { state } = machine(on, { node: enough })

    expect(await run($)).toMatch(/^Started the dev-skills UI/)
    expect(state.starts.length).toBe(1)
  })
}

test('with no Node on the PATH it says so and starts nothing', async ($, on) => {
  const { state } = machine(on, { node: null })

  expect(await run($)).toMatch(/^The dev-skills UI needs Node\.js 22\.18 or newer \(on 23, 23\.6\), and `node` could not be run\./)
  expect(state.files.size).toBe(0)
})

test('a Node too old for a restart leaves the running server up', async ($, on) => {
  const token = 'a'.repeat(48)
  const { state } = machine(on, {
    node: 'v22.11.0',
    settings: { host: '127.0.0.1', port: 4747, token },
    running: { host: '127.0.0.1', port: 4747, version: '1.4.0', token },
  })

  expect(await run($, 'port 5000')).toMatch(/needs Node\.js 22\.18 or newer/)
  expect(state.stops).toBe(0)
  expect(state.server?.port).toBe(4747)
})

test('forget on a Node too old names the Node, not the project', async ($, on) => {
  const { state } = machine(on, { node: 'v22.11.0' })

  expect(await run($, 'forget')).toMatch(/needs Node\.js 22\.18 or newer/)
  expect(state.forgotten).toEqual([])
})

test('stop stops the server', async ($, on) => {
  const token = 'a'.repeat(48)
  const { state, settings } = machine(on, {
    settings: { host: '127.0.0.1', port: 4747, token },
    running: { host: '127.0.0.1', port: 4747, version: '1.4.0', token },
  })

  expect(await run($, 'stop')).toBe('Stopped the dev-skills UI.')
  expect(state.server).toBe(null)
  expect(settings().token).toBe(token)
  expect(await run($, 'stop')).toBe('The dev-skills UI was not running.')
})

test('stop rotate stops it and issues a new token, so the old cookie is useless', async ($, on) => {
  const token = 'a'.repeat(48)
  const { state, settings } = machine(on, {
    settings: { host: '127.0.0.1', port: 4747, token },
    running: { host: '127.0.0.1', port: 4747, version: '1.4.0', token },
  })

  expect(await run($, 'stop rotate')).toMatch(/^Stopped the dev-skills UI\. Issued a new token/)
  expect(state.server).toBe(null)
  expect(settings().token).not.toBe(token)

  await run($)
  expect(state.server?.token).toBe(settings().token)
  expect(tokenOf(state.opened[0])).toBe(settings().token)
})

test('forget drops the current project from the registry', async ($, on) => {
  const { state } = machine(on)

  expect(await run($, 'forget')).toBe('Forgot /app/. Run /dev-skills-ui here to add it again.')
  expect(state.forgotten).toEqual(['/work/app'])
})

test('anything else prints the usage and runs nothing', async ($, on) => {
  const { state } = machine(on)

  expect(await run($, 'port eighty')).toMatch(/^Usage: \/dev-skills-ui/)
  expect(await run($, 'stop now')).toMatch(/^Usage/)
  expect(state.starts).toEqual([])
})

// The desktop app, where it is installed.
const APP = 'C:\\Users\\me\\AppData\\Local\\Programs\\dev-skills UI'
const startOf = (folder: string | undefined) => ({ argv: ['cmd', '/c', 'start', '', `${APP}\\dev-skills.exe`, ...(folder === undefined ? [] : ['.'])], cwd: folder })

test('with the app installed it opens the app on the project, and no server or browser', async ($, on) => {
  const { state } = machine(on, { app: APP })

  expect(await run($)).toBe('Opened this project in the dev-skills UI app.')
  expect(state.appStarts).toEqual([startOf('/work/app')])
  expect(state.starts).toEqual([])
  expect(state.opened).toEqual([])
  expect(state.files.size).toBe(0)
})

test('with the app installed and no Node it still opens the app', async ($, on) => {
  const { state } = machine(on, { app: APP, node: null })

  expect(await run($)).toBe('Opened this project in the dev-skills UI app.')
  expect(state.appStarts.length).toBe(1)
})

test('outside a git repository it opens the app with no project, and says why', async ($, on) => {
  const { state } = machine(on, { app: APP, isGitRepo: false })

  expect(await run($)).toBe('Opened the dev-skills UI app. This folder is not in a git repository, so there is no project to open.')
  expect(state.appStarts).toEqual([startOf(undefined)])
})

test('an app that was removed by hand counts as not installed', async ($, on) => {
  const { state } = machine(on, { app: APP, isAppFileThere: false })

  expect(await run($)).toMatch(/Opened http:\/\/localhost:4747\/app\/ in your browser/)
  expect(state.appStarts).toEqual([])
})

test('an app that fails to start is reported', async ($, on) => {
  machine(on, { app: APP, appExitCode: 1 })

  expect(await run($)).toBe("The dev-skills UI app didn't start: exit code 1")
})

test('an option still goes to the plugin\'s own UI with the app installed', async ($, on) => {
  const { state } = machine(on, { app: APP })

  expect(await run($, 'port 5000')).toMatch(/Started the dev-skills UI on localhost:5000/)
  expect(await run($, 'stop')).toBe('Stopped the dev-skills UI.')
  expect(state.appStarts).toEqual([])
})
