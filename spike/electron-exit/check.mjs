// Starts the packaged app, ends it in one way, and lists what is left.
//
//   node check.mjs <x64|arm64|node> [<repeats>] [<scenario> ...]
//
// With `node` it is plain-server.ts on this Node.js instead, to compare.
//
// Every process of a run has the run's folder in its command line. They are
// recorded by PID and creation time while the app works, and looked up again
// after it was ended. What a run leaves is ended by PID.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const here = import.meta.dirname
const [arch = process.arch, repeats = '5', ...only] = process.argv.slice(2)
const isPlain = arch === 'node'
const exe = isPlain ? process.execPath : join(here, 'out', `electron-exit-spike-win32-${arch}`, 'electron-exit-spike.exe')
const system = file => join(process.env.SystemRoot, 'System32', file)

const powershell = script =>
  execFileSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'), ['-NoProfile', '-Command', script], { encoding: 'utf8', windowsHide: true })

// Every process with `run` in its command line, this check's own left out.
const processesOf = run => {
  const found = powershell(
    `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${run}') -and $_.ProcessId -ne $PID } | ForEach-Object { [pscustomobject]@{ pid = $_.ProcessId; parent = $_.ParentProcessId; made = $_.CreationDate.Ticks; line = $_.CommandLine } } | ConvertTo-Json -Compress`,
  ).trim()

  return found === '' ? [] : [JSON.parse(found)].flat().filter(one => one.pid !== process.pid)
}

const roleOf = (line, isMain) => {
  if (isMain) return 'app'
  if (/guard\.[jt]s/.test(line)) return 'guard'
  if (line.includes('the-harness-child')) return 'child'
  if (line.includes('--type=')) return `app-${line.match(/--type=([\w-]+)/)[1]}`
  if (line.includes('stand-in-harness.cjs')) return 'harness'
  return 'other'
}

const isRunning = pid => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const terminate = pid => {
  try {
    process.kill(pid, 'SIGKILL')
  } catch {
    // Gone already.
  }
}
const until = async (isTrue, ms) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (isTrue()) return true
    await wait(20)
  }
  return isTrue()
}
const count = roles => Object.entries(Object.groupBy(roles, role => role)).map(([role, all]) => `${role} ${all.length}`).join(', ') || 'none'

const taskkill = (...args) => spawnSync(system('taskkill.exe'), args, { encoding: 'utf8', windowsHide: true })
// As a click on the X does, this sends the window WM_CLOSE.
const closeWindow = main => {
  const sent = powershell(`(Get-Process -Id ${main}).CloseMainWindow()`).trim()
  if (sent !== 'True') throw new Error(`the window could not be closed: ${sent}`)
}
const killMain = main => {
  const { status, stderr } = taskkill('/F', '/PID', String(main))
  if (status !== 0) throw new Error(stderr)
}

// `leaves` is what has to be left, by role; the controls have to leave some.
const SCENARIOS = {
  close: { mode: 'guard', end: closeWindow, leaves: [] },
  'close-stop': { mode: 'stop', end: closeWindow, leaves: [] },
  kill: { mode: 'guard', end: killMain, leaves: [] },
  // While the guards and harnesses are still starting.
  'kill-early': { mode: 'guard', isEarly: true, end: terminate, leaves: [] },
  // In the milliseconds in which the guards are created.
  'kill-at-spawn': { mode: 'guard', isEarly: true, step: 2, end: terminate, leaves: [] },
  // While the harnesses keep starting children.
  'kill-busy': { mode: 'busy', isEarly: true, after: 1000, end: terminate, leaves: [] },
  'close-busy': { mode: 'busy', isEarly: true, after: 500, end: closeWindow, leaves: [] },
  'close-stop-busy': { mode: 'stop-busy', isEarly: true, after: 500, end: closeWindow, leaves: [] },
  'kill-tree': { mode: 'guard', end: main => taskkill('/F', '/T', '/PID', String(main)), leaves: [] },
  // Every process of the app's own exe, the guards included, and no harness.
  'kill-same-exe': { mode: 'guard', end: (main, all) => all.filter(one => /^(app|guard)/.test(one.role)).sort((a, b) => a.made - b.made).forEach(one => terminate(one.pid)), leaves: [] },
  // A second start ends by itself and disturbs nothing, then the first is killed.
  'second-start': {
    mode: 'guard',
    end: (main, all, args) => {
      const second = spawnSync(exe, args, { timeout: 15_000 })
      const alive = all.filter(one => isRunning(one.pid)).length
      if (second.status !== 0 || alive !== all.length) throw new Error(`the second start: exit ${second.status}, ${alive} of ${all.length} alive`)
      killMain(main)
    },
    leaves: [],
  },
  'control-bare': { mode: 'bare', end: killMain, leaves: ['child'] },
  'control-detached': { mode: 'bare-detached', end: killMain, leaves: ['harness', 'child'] },
}

const once = async (name, index) => {
  const { mode, isEarly = false, after = 0, step = 25, end, leaves } = SCENARIOS[name]
  const delay = after + (index % 10) * step
  const run = join(here, 'runs', `${arch}-${name}-${index}-${process.pid}`)
  mkdirSync(run, { recursive: true })
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const args = [...(isPlain ? [join(here, 'src/plain-server.ts')] : []), `--spike-run=${run}`, `--spike-mode=${mode}`]
  const app = spawn(exe, args, { cwd: here, env, detached: true, stdio: 'ignore' })
  const exited = new Promise(resolve => app.on('exit', (code, signal) => resolve(signal ?? code)))
  const log = () => (existsSync(join(run, 'app.log')) ? readFileSync(join(run, 'app.log'), 'utf8') : '')
  const isUp = () => log().includes(' started') && (isEarly || ['one', 'two'].every(which => existsSync(join(run, `${which}.beat`))))

  let recorded = []
  try {
    if (!(await until(isUp, 30_000))) throw new Error(`the app did not start: ${log()}`)
    if (isEarly) {
      await wait(delay)
    } else {
      recorded = processesOf(run).map(one => ({ ...one, role: roleOf(one.line, one.pid === app.pid) }))
      const missing = ['app', ...(mode.startsWith('bare') ? [] : ['guard']), 'harness', 'child'].filter(role => recorded.filter(one => one.role === role).length !== (role === 'app' ? 1 : 2))
      if (missing.length > 0) throw new Error(`not all recorded (${missing}): ${count(recorded.map(one => one.role))}`)
      const leaked = ['one', 'two'].flatMap(which => JSON.parse(readFileSync(join(run, `${which}.json`), 'utf8')).electronEnv)
      if (leaked.length > 0) throw new Error(`the harness was given ${leaked}`)
    }

    end(app.pid, recorded, args)
    const ended = Date.now()
    const code = await Promise.race([exited, wait(10_000, 'still running')])
    await until(() => recorded.every(one => !isRunning(one.pid)), isEarly ? 0 : leaves.length > 0 ? 3000 : 5000)
    const took = Date.now() - ended
    // What is on its way out gets time, and so does what was still starting.
    await wait(isEarly ? 3000 : 500)
    const left = processesOf(run).map(one => ({ ...one, role: roleOf(one.line, one.pid === app.pid) }))
    // Is it only slow, and what does it wait for?
    if (left.some(one => one.role !== 'child') && isEarly) {
      await wait(5000)
      for (const one of left) {
        const threads = isRunning(one.pid) ? powershell(`(Get-Process -Id ${one.pid}).Threads | ForEach-Object { "$($_.ThreadState)/$(if ($_.ThreadState -eq 'Wait') { $_.WaitReason })" }`).trim().split(/\r?\n/) : ['gone by then']
        console.log(`       left ${one.role} ${one.pid} after 8 s more: ${count(threads)}`)
      }
    }
    const known = new Set(recorded.map(one => `${one.pid} ${one.made}`))
    const strange = left.filter(one => !isEarly && !known.has(`${one.pid} ${one.made}`))
    const roles = [...new Set(left.map(one => one.role))].sort()
    const isRight = roles.join() === [...leaves].sort().join() && code !== 'still running'
    const events = log().split('\n').map(line => line.split(' ').slice(1).join(' ')).filter(line => /^(window|quit|stopped|second)/.test(line)).join(' > ')
    console.log(`${isRight ? 'ok  ' : 'FAIL'} ${arch} ${name} #${index}: recorded ${count(recorded.map(one => one.role))}; left ${count(left.map(one => one.role))}${strange.length > 0 ? ` (${strange.length} new)` : ''}; app exit ${code}; ${isEarly ? `ended ${delay} ms after the start` : leaves.length > 0 ? '' : `gone after ${took} ms`}${events ? `; ${events}` : ''}`)
    if (index === 0) console.log(`       ${log().match(/versions (.*)/)?.[1]}`)
    return isRight
  } finally {
    for (const one of processesOf(run)) terminate(one.pid)
    await wait(200)
    const rest = processesOf(run)
    if (rest.length > 0) console.log(`NOT CLEANED UP: ${rest.map(one => one.pid)}`)
    rmSync(run, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}

let failed = 0
for (const name of only.length > 0 ? only : Object.keys(SCENARIOS)) {
  for (let index = 0; index < Number(repeats); index += 1) {
    try {
      if (!(await once(name, index))) failed += 1
    } catch (error) {
      failed += 1
      console.log(`FAIL ${arch} ${name} #${index}: ${error.message}`)
    }
  }
}
console.log(`${failed} failed`)
process.exitCode = failed > 0 ? 1 : 0
