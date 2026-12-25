// Starts the packaged app, ends it in one way, and lists what is left.
//
//   node check.mjs <x64|arm64|node> <guard|job> [<repeats>] [<scenario> ...]
//
// Several of these can run side by side: each run has a folder, a Chromium
// profile and PIDs of its own. With `node` as the first it is plain-server.ts on this Node.js instead, to compare.
//
// Every process of a run has the run's folder in its command line. They are
// recorded by PID and creation time while the app works, and looked up again
// after it was ended. What a run leaves is ended by PID.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const here = import.meta.dirname
const [arch = process.arch, using = 'job', repeats = '5', ...only] = process.argv.slice(2)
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
  if (/stand-in-\w+\.cjs/.test(line)) return 'harness'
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

const endSameExe = (main, all) => all.filter(one => /^(app|guard)/.test(one.role)).sort((a, b) => a.made - b.made).forEach(one => terminate(one.pid))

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
  'kill-same-exe': { mode: 'guard', end: (main, all) => endSameExe(main, all), leaves: [] },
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
  // The same while the harnesses keep starting children.
  'kill-same-exe-busy': { mode: 'busy', isEarly: true, after: 500, end: (main, all, args, run) => endSameExe(main, processesOf(run).map(one => ({ ...one, role: roleOf(one.line, one.pid === main) }))), leaves: [] },
  'kill-tree-busy': { mode: 'busy', isEarly: true, after: 500, end: main => taskkill('/F', '/T', '/PID', String(main)), leaves: [] },
  // One harness is stopped and its child with it; the other goes on, until the window is closed.
  'stop-one': {
    mode: 'stop-one',
    end: async (main, all, args, run, log) => {
      writeFileSync(join(run, 'stop-one'), '')
      if (!(await until(() => log().includes('one-is-stopped'), 5000))) throw new Error('it was not stopped')
      await wait(500)
      const [one, two] = ['one', 'two'].map(name => Object.values(JSON.parse(readFileSync(join(run, `${name}.json`), 'utf8'))).filter(value => typeof value === 'number'))
      const pidsOf = ([harness, , child]) => [harness, child].map(isRunning)
      if (pidsOf(one).includes(true) || pidsOf(two).includes(false) || !isRunning(main)) throw new Error(`one: ${pidsOf(one)}, two: ${pidsOf(two)}`)
      closeWindow(main)
    },
    leaves: [],
  },
  // Harnesses with a job object of their own, and a child that asks to break away.
  nesting: {
    mode: 'nesting',
    children: 2,
    end: (main, all, args, run) => {
      console.log(`       ${readFileSync(join(run, 'one.json'), 'utf8')}`)
      killMain(main)
    },
    leaves: [],
  },
  // What reaches a program and what comes back.
  echo: {
    mode: 'echo',
    isOther: true,
    end: (main, all, args, run) => {
      const { missing, ...said } = JSON.parse(readFileSync(join(run, 'echo.json'), 'utf8'))
      const input = 'é input\n'.repeat(300_000)
      const wanted = {
        end: { code: 7, stderr: 'something on stderr' },
        count: 200_001,
        first: 'line 0 é',
        last: { args: ['a b', 'q"uote', 'back\\', 'tr ail\\\\', '', 'é %PATH% &'], cwd: run, env: 'ünï =;"', stdin: `${Buffer.byteLength(input)} ${createHash('sha256').update(input).digest('hex')}` },
      }
      console.log(`       a program that is missing: ${JSON.stringify(missing)}`)
      closeWindow(main)
      assert.deepEqual(said, wanted)
    },
    leaves: [],
  },
  // The real codex, by SPIKE_CODEX, with an empty CODEX_HOME.
  codex: {
    mode: 'codex',
    isOther: true,
    after: 2500,
    end: async (main, all, args, run, log) => {
      const tree = JSON.parse(powershell(`$all = Get-CimInstance Win32_Process; $found = @($all | Where-Object { $_.ParentProcessId -eq ${main} -and $_.CommandLine -notmatch '--type=' }); for ($i = 0; $i -lt $found.Count; $i++) { $id = $found[$i].ProcessId; $found += @($all | Where-Object { $_.ParentProcessId -eq $id }) }; ConvertTo-Json -Compress -InputObject @($found | ForEach-Object { [pscustomobject]@{ pid = $_.ProcessId; name = $_.Name } })`))
      console.log(`       started ${tree.map(one => one.name)}; ${log().match(/codex said .*/)?.[0]}`)
      if (!tree.some(one => /codex/i.test(one.name))) throw new Error('codex was not running')
      killMain(main)
      if (!(await until(() => tree.every(one => !isRunning(one.pid)), 3000))) {
        const left = tree.filter(one => isRunning(one.pid))
        left.forEach(one => terminate(one.pid))
        throw new Error(`left ${left.map(one => one.name)}`)
      }
    },
    leaves: [],
  },
  'control-bare': { mode: 'bare', end: killMain, leaves: ['child'] },
  'control-detached': { mode: 'bare-detached', end: killMain, leaves: ['harness', 'child'] },
}

const once = async (name, index) => {
  const { mode, isEarly = false, isOther = false, children = 1, after = 0, step = 25, end, leaves } = SCENARIOS[name]
  const delay = after + (index % 10) * step
  const run = join(here, 'runs', `${arch}-${using}-${name}-${index}-${process.pid}`)
  mkdirSync(run, { recursive: true })
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const args = [...(isPlain ? [join(here, 'src/plain-server.ts')] : []), `--spike-run=${run}`, `--spike-mode=${mode}`, `--spike-with=${using}`]
  const app = spawn(exe, args, { cwd: here, env, detached: true, stdio: 'ignore' })
  const exited = new Promise(resolve => app.on('exit', (code, signal) => resolve(signal ?? code)))
  const log = () => (existsSync(join(run, 'app.log')) ? readFileSync(join(run, 'app.log'), 'utf8') : '')
  const isUp = () => log().includes(' started') && (isEarly || isOther || ['one', 'two'].every(which => existsSync(join(run, `${which}.beat`))))

  let recorded = []
  try {
    if (!(await until(isUp, 30_000))) throw new Error(`the app did not start: ${log()}`)
    if (isEarly || isOther) {
      await wait(delay)
    } else {
      recorded = processesOf(run).map(one => ({ ...one, role: roleOf(one.line, one.pid === app.pid) }))
      const missing = ['app', ...(mode.startsWith('bare') || using === 'job' ? [] : ['guard']), 'harness', 'child'].filter(role => recorded.filter(one => one.role === role).length !== ({ app: 1, child: 2 * children }[role] ?? 2))
      if (missing.length > 0) throw new Error(`not all recorded (${missing}): ${count(recorded.map(one => one.role))}`)
      const leaked = ['one', 'two'].flatMap(which => JSON.parse(readFileSync(join(run, `${which}.json`), 'utf8')).electronEnv)
      if (leaked.length > 0) throw new Error(`the harness was given ${leaked}`)
    }

    await end(app.pid, recorded, args, run, log)
    const ended = Date.now()
    // On an overloaded machine a killed process can take long to go.
    const code = await Promise.race([exited, wait(90_000, 'still running')])
    const exitTook = Date.now() - ended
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
    console.log(`${isRight ? 'ok  ' : 'FAIL'} ${arch} ${using} ${name} #${index}: recorded ${count(recorded.map(one => one.role))}; left ${count(left.map(one => one.role))}${strange.length > 0 ? ` (${strange.length} new)` : ''}; app exit ${code}${exitTook > 2000 ? ` after ${exitTook} ms` : ''}; ${isEarly ? `ended ${delay} ms after the start` : leaves.length > 0 ? '' : `gone after ${took} ms`}${events ? `; ${events}` : ''}`)
    if (index === 0) console.log(`       ${log().match(/versions (.*)/)?.[1]}`)
    return isRight
  } finally {
    // A harness that lives on starts more while it is looked for.
    let rest = processesOf(run)
    for (let round = 0; rest.length > 0 && round < 10; round += 1) {
      for (const one of rest) terminate(one.pid)
      await wait(200)
      rest = processesOf(run)
    }
    if (rest.length > 0) console.log(`NOT CLEANED UP: ${rest.map(one => one.pid)}`)
    try {
      rmSync(run, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    } catch (error) {
      console.log(`       the folder stays: ${error.code}`)
    }
  }
}

let failed = 0

for (const name of only.length > 0 ? only : Object.keys(SCENARIOS)) {
  let clean = 0
  for (let index = 0; index < Number(repeats); index += 1) {
    try {
      if (await once(name, index)) clean += 1
    } catch (error) {
      console.log(`FAIL ${arch} ${using} ${name} #${index}: ${error.message}`)
    }
  }
  console.log(`== ${arch} ${using} ${name}: ${clean} of ${repeats} right`)
  failed += Number(repeats) - clean
}
console.log(`${failed} failed`)
process.exitCode = failed > 0 ? 1 : 0
