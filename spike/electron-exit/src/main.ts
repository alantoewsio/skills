// A minimal app that starts two stand-in harnesses the way the dev-skills UI
// server does. check.mjs starts it, ends it, and looks at what is left.
//
//   app.exe --spike-run=<folder> --spike-mode=<mode>
//
//   guard          through today's realStreamer; the app does nothing on exit
//   busy           as guard, with harnesses that keep starting children
//   stop           the same, and the app stops the harnesses before it quits
//   stop-busy      stop, with busy harnesses
//   bare           control: started directly, as an ordinary child
//   bare-detached  control: started directly, detached as the guard is

import { spawn } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'

import { app, BrowserWindow } from 'electron'

import { harnessEnv } from '../../../ui/server/programs.ts'
import { realStreamer } from '../../../ui/server/stream-program.ts'
import type { Streamed } from '../../../ui/server/stream-program.ts'

const option = (name: string) => app.commandLine.getSwitchValue(name)
const run = option('spike-run')
const mode = option('spike-mode')
const log = (text: string) => appendFileSync(join(run, 'app.log'), `${Date.now()} ${text}\n`)

app.setPath('userData', join(run, 'user-data'))

const standIn = join(process.resourcesPath, 'stand-in-harness.cjs')
const bin = join(process.resourcesPath, 'bin')
const env = { ...harnessEnv(process.env), PATH: `${bin}${delimiter}${process.env.PATH}` }
const running: Streamed[] = []

const startHarness = (name: string, keepStdinOpen: boolean) => {
  if (mode.startsWith('bare')) {
    spawn(join(bin, 'claude.exe'), [standIn, run, name, mode], { cwd: run, env, stdio: 'pipe', windowsHide: true, detached: mode === 'bare-detached' })

    return
  }

  const started = realStreamer(['claude', standIn, run, name, mode], {
    cwd: run,
    env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
    input: 'hello\n',
    keepStdinOpen,
    onLine: line => log(`${name} said ${line}`),
  })

  running.push(started)
  void started.done.then(end => log(`${name} ended ${JSON.stringify(end)}`))
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => log('second-instance'))
  app.on('window-all-closed', () => {
    log('window-all-closed')
    app.quit()
  })
  app.on('quit', (_event, code) => log(`quit ${code}`))

  let isStopped = !mode.startsWith('stop')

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
    startHarness('one', true)
    startHarness('two', false)
    log('started')
  })
} else {
  log('no lock')
  app.quit()
}
