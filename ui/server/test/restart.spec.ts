import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

import { issue } from './fixture.ts'
import { registryWith, TOKEN } from './harness.ts'
import { install, isRunning } from './real-programs.ts'
import type { SkillRun } from '../types.ts'

// The server as its own process, with stand-in programs that are processes
// too: what is left of a Skill run, and of its harness, once it stops.

const MAIN = fileURLToPath(new URL('../main.ts', import.meta.url))
const STAND_IN = fileURLToPath(new URL('./stand-in-claude.cjs', import.meta.url))
const STAND_IN_CODEX = fileURLToPath(new URL('./stand-in-codex.cjs', import.meta.url))
const HANGING = fileURLToPath(new URL('./hanging-command.cjs', import.meta.url))

const freePort = (): Promise<number> =>
  new Promise(resolve => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo

      probe.close(() => resolve(port))
    })
  })

const until = async <T>(what: string, look: () => Promise<T | null | undefined | false>): Promise<T> => {
  for (let tries = 0; tries < 400; tries += 1) {
    const found = await look().catch(() => null)

    if (found !== null && found !== undefined && found !== false) {
      return found
    }

    await wait(25)
  }

  throw new Error(`timed out waiting for ${what}`)
}

const setUp = async (plan: Record<string, unknown>, harness: 'claude' | 'codex' = 'claude') => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dev-skills-ui-test-')))
  const [bin, project, data] = [join(root, 'bin'), join(root, 'my project'), join(root, 'data')]
  const planFile = join(root, 'plan.json')
  // A listed command, as `git`, that never ends (hanging-command.cjs).
  const hang = join(root, 'hang.pids')
  const servers: ChildProcess[] = []

  after(async () => {
    servers.forEach(one => one.kill('SIGKILL'))
    // What a failing test left behind.
    const left = JSON.parse(await readFile(`${planFile}.pids`, 'utf8').catch(() => '[]')) as number[]

    left.push(...(JSON.parse(await readFile(hang, 'utf8').catch(() => '[]')) as number[]))
    left.filter(isRunning).forEach(pid => process.kill(pid, 'SIGKILL'))
    await wait(100)
    await rm(root, { recursive: true, force: true, maxRetries: 10 })
  })
  await Promise.all([bin, project, data].map(dir => mkdir(dir)))
  await writeFile(planFile, JSON.stringify(plan))
  await install(bin, 'claude', STAND_IN)
  await install(bin, 'codex', STAND_IN_CODEX)
  await install(bin, 'git', HANGING)
  await writeFile(join(bin, 'gh.js'), `console.log(process.argv[2] === 'issue' ? ${JSON.stringify(JSON.stringify(issue({ number: 42, labels: [{ name: 'idea' }, { name: 'idea:new' }] })))} : '[]')`)
  await install(bin, 'gh', join(bin, 'gh.js'))
  await writeFile(join(data, 'ui-settings.json'), JSON.stringify({ token: TOKEN }))
  await writeFile(join(data, 'ui-registry.json'), registryWith({ slug: 'app', path: project }))
  await writeFile(join(data, 'skill-run-settings.json'), JSON.stringify({ machine: { enabled: true, harness } }))

  const serve = async () => {
    const port = await freePort()
    const server = spawn(process.execPath, [MAIN, 'serve', '--data', data, '--host', '127.0.0.1', '--port', String(port)], {
      env: { PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`, SystemRoot: process.env.SystemRoot, STAND_IN: planFile, HANG: hang },
      stdio: 'ignore',
      windowsHide: true,
    })
    const call = async (path: string, body?: unknown) => {
      const answer = await fetch(`http://127.0.0.1:${port}/_/${path}`, {
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
      })

      return (await answer.json()) as Record<string, unknown>
    }

    servers.push(server)
    await until('the server', () => call('health'))

    return { server, call, run: async () => (await call('api/projects/app/ideas/42/run')).run as SkillRun | null }
  }

  return {
    serve,
    planFile,
    hanging: () => until('the listed command', async () => JSON.parse(await readFile(hang, 'utf8')) as number[]),
    pids: () => until('the harness', async () => JSON.parse(await readFile(`${planFile}.pids`, 'utf8')) as number[]),
  }
}

const gone = (pids: readonly number[]) => until('the processes to end', async () => !pids.some(isRunning))

// Windows ends a program without asking, whichever signal is named; what
// the server does on SIGTERM can only be seen elsewhere.
const ENDINGS: [string, (on: Awaited<ReturnType<Awaited<ReturnType<typeof setUp>>['serve']>>) => unknown][] = [
  ['asked to stop', on => on.call('api/stop', {})],
  ['killed outright', on => on.server.kill('SIGKILL')],
  ...(process.platform === 'win32' ? [] : ([['told to end by the system', on => on.server.kill('SIGTERM')]] as [string, (on: { server: ChildProcess }) => unknown][])),
]

for (const [how, end] of ENDINGS) {
  test(`a server ${how} leaves no harness process behind, and the next one goes on with the run`, async () => {
    const { serve, pids, planFile } = await setUp({ isEndless: true })
    const first = await serve()

    await first.call('api/projects/app/runs', { skill: 'check', idea: 42 })
    const harness = await pids()
    const { conversation, id } = await until('the conversation', async () => {
      const run = await first.run()

      return run?.conversation ? run : null
    })

    // Claude itself, and a program it started.
    assert.equal(harness.length, 2)
    assert.deepEqual(harness.map(isRunning), [true, true])
    end(first)
    await until('the server to end', async () => first.server.exitCode !== null || first.server.signalCode !== null)
    await gone(harness)

    const second = await serve()

    assert.equal((await second.run())?.state, 'interrupted')
    await writeFile(planFile, JSON.stringify({ calls: [] }))
    await second.call('api/projects/app/ideas/42/run/retry', { id, round: 1 })
    const ended = await until('the retried turn', async () => {
      const run = await second.run()

      return run?.state === 'working' ? null : run
    })
    const seen = JSON.parse(await readFile(`${planFile}.seen`, 'utf8')) as { args: string[] }

    assert.equal(ended.state, 'finished')
    assert.equal(seen.args[seen.args.indexOf('--resume') + 1], conversation)
  })
}

// Codex asks this server to run its commands, so they are the server's own
// children, not Codex's.
for (const [how, end] of ENDINGS) {
  test(`a server ${how} ends a listed command it ran for Codex, with what that command started`, async () => {
    const { serve, hanging } = await setUp({ calls: [{ tool: 'run', arguments: { argv: ['git', 'branch', '-vv'] } }] }, 'codex')
    const first = await serve()

    await first.call('api/projects/app/runs', { skill: 'check', idea: 42 })
    const command = await hanging()

    assert.deepEqual(command.map(isRunning), [true, true])
    end(first)
    await until('the server to end', async () => first.server.exitCode !== null || first.server.signalCode !== null)
    await gone(command)
  })
}
