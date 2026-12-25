// A minimal app that starts two stand-in harnesses the way the dev-skills UI
// server does. check.mjs starts it, ends it, and looks at what is left.
//
//   app.exe --spike-run=<folder> --spike-mode=<mode> --spike-with=<guard|job>
//
// `--spike-with` picks what ends the harnesses with the app: today's guard, or
// a job object (in-job.ts). The modes:
//
//   guard          through today's realStreamer; the app does nothing on exit
//   busy           as guard, with harnesses that keep starting children
//   stop           the same, and the app stops the harnesses before it quits
//   stop-busy      stop, with busy harnesses
//   stop-one       stops only the first harness once the file `stop-one` is there
//   nesting        with harnesses that use a job object of their own
//   echo           one program that says what reached it
//   codex          the real `codex app-server`, greeted and given no turn
//   bare           control: started directly, as an ordinary child
//   bare-detached  control: started directly, detached as the guard is

import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'

import { app, BrowserWindow } from 'electron'

import type { Streamed } from '../../../ui/server/stream-program.ts'

const option = (name: string) => app.commandLine.getSwitchValue(name)
const run = option('spike-run')
const mode = option('spike-mode')
const isInJob = option('spike-with') === 'job'
// Bundled twice by build.mjs, once with each.
const { harnessEnv, realStreamer }: typeof import('./streamer.ts') = await import(isInJob ? './streamer-job.js' : './streamer-guard.js')
const log = (text: string) => appendFileSync(join(run, 'app.log'), `${Date.now()} ${text}\n`)

app.setPath('userData', join(run, 'user-data'))

const standIn = join(process.resourcesPath, mode === 'nesting' ? 'stand-in-nesting.cjs' : 'stand-in-harness.cjs')
const koffi = join(process.resourcesPath, 'app.asar.unpacked/node_modules/koffi')
const bin = join(process.resourcesPath, 'bin')
const env = { ...harnessEnv(process.env), PATH: `${bin}${delimiter}${process.env.PATH}` }
// Only the guard is this app's exe, and needs it.
const started = isInJob ? env : { ...env, ELECTRON_RUN_AS_NODE: '1' }
const running: Streamed[] = []

const startHarness = (name: string, keepStdinOpen: boolean) => {
  if (mode.startsWith('bare')) {
    spawn(join(bin, 'claude.exe'), [standIn, run, name, mode], { cwd: run, env, stdio: 'pipe', windowsHide: true, detached: mode === 'bare-detached' })

    return
  }

  const streamed = realStreamer(['claude', standIn, run, name, mode, koffi], {
    cwd: run,
    env: started,
    input: 'hello\n',
    keepStdinOpen,
    onLine: line => log(`${name} said ${line}`),
  })

  running.push(streamed)
  void streamed.done.then(end => log(`${name} ended ${JSON.stringify(end)}`))
}

// What a program has to be given and give back, whatever it runs under.
const echo = async () => {
  const missing = await realStreamer([join(run, 'no-such.exe')], { cwd: run, env: started, input: '', onLine: () => undefined }).done
  const lines: string[] = []
  const end = await realStreamer(['claude', join(process.resourcesPath, 'stand-in-echo.cjs'), 'a b', 'q"uote', 'back\\', 'tr ail\\\\', '', 'é %PATH% &'], {
    cwd: run,
    env: { ...started, SPIKE_TEXT: 'ünï =;"' },
    input: 'é input\n'.repeat(300_000),
    onLine: line => lines.push(line),
  }).done

  writeFileSync(join(run, 'echo.json'), JSON.stringify({ end, count: lines.length, first: lines[0], last: JSON.parse(lines.at(-1) ?? 'null'), missing }))
}

const greetCodex = () => {
  const codex = realStreamer([process.env.SPIKE_CODEX ?? '', 'app-server'], {
    cwd: run,
    // A folder of its own: the user's settings and sign-in are not touched.
    env: { ...started, CODEX_HOME: run },
    input: `${JSON.stringify({ id: 1, method: 'initialize', params: { clientInfo: { name: 'electron-exit-spike', version: '0.0.0' } } })}\n`,
    keepStdinOpen: true,
    onLine: line => log(`codex said ${line.slice(0, 300)}`),
  })

  running.push(codex)
  void codex.done.then(end => log(`codex ended ${JSON.stringify(end)}`))
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => log('second-instance'))
  app.on('window-all-closed', () => {
    log('window-all-closed')
    app.quit()
  })
  app.on('quit', (_event, code) => log(`quit ${code}`))

  let isStopped = mode !== 'stop' && mode !== 'stop-busy'

  app.on('before-quit', event => {
    if (!isStopped) {
      event.preventDefault()
      void Promise.all(running.map(one => one.stop())).then(() => {
        isStopped = true
        log('stopped')
        app.quit()
      })
    }
  })

  // Not awaited at the top level: Electron is ready only once this module has run.
  void app.whenReady().then(async () => {
    const window = new BrowserWindow({ width: 360, height: 160, show: false, title: 'electron-exit spike' })

    window.on('close', () => log('window close'))
    await window.loadURL('data:text/html,<title>electron-exit spike</title>Spike for issue 125. It closes itself.')
    window.showInactive()
    log(`versions ${JSON.stringify({ electron: process.versions.electron, node: process.versions.node, arch: process.arch, isPackaged: app.isPackaged })}`)
    if (mode === 'echo') {
      await echo()
    } else if (mode === 'codex') {
      greetCodex()
    } else {
      startHarness('one', true)
      startHarness('two', false)
    }

    if (mode === 'stop-one') {
      const timer = setInterval(() => {
        if (existsSync(join(run, 'stop-one'))) {
          clearInterval(timer)
          void running[0]?.stop().then(() => log('one-is-stopped'))
        }
      }, 50)
    }

    log('started')
  })
} else {
  log('no lock')
  app.quit()
}
