// Build and launch (Idea #8, ticket #86): from the UAT stage the user runs
// the project's declared launch config from the Build's worktree, sees what
// it prints, and stops it. Nothing real is launched: the fake streamer
// stands in for the program.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { when } from './harness.ts'
import type { Fake } from './harness.ts'
import { read, result, runOf, server, settled, start } from './run-driver.ts'
import type { LaunchView, SkillRun } from '../types.ts'

const PR_URL = 'https://github.com/acme/app/pull/90'
const DONE = { message: 'Built, and pull request #90 is open.', evidence: [], isFinished: true, questions: [] }
const OPEN_PR = [
  when(['git', 'branch', '--show-current'], 'build/idea-42\n'),
  when(['gh', 'pr', 'list', '--head', 'build/idea-42'], JSON.stringify([{ number: 90, url: PR_URL }])),
]

const LAUNCH_JSON = JSON.stringify({
  version: '0.0.1',
  configurations: [{ name: 'web', runtimeExecutable: 'npm', runtimeArgs: ['run', 'dev'], port: 5173 }],
})

const launchPath = '/_/api/projects/app/ideas/42/launch'
const view = async (on: Fake) => (await (await on.get(launchPath)).json()) as LaunchView

// A finished Build whose pull request is open; `files` go into its worktree.
const built = async (files: Record<string, string> = {}, answers = OPEN_PR) => {
  const on = await server({ answers })
  const run = await runOf(await start(on, { skill: 'build', idea: 42 }))
  const worktree = run.worktree?.path ?? ''

  for (const [name, text] of Object.entries(files)) {
    on.files.set(`${worktree}/${name}`, text)
  }

  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(DONE))
  on.programs.at(-1)?.end()

  return { on, run: await settled(on), worktree }
}

// A finished Build of a project whose own checkout declares LAUNCH_JSON.
const builtWithProjectConfig = async () => {
  const done = await built()

  done.on.files.set('/repo/app/.claude/launch.json', LAUNCH_JSON)

  return done
}

// Launches what the view shows, as the button does.
const launch = async (on: Fake, run: SkillRun) => on.post(launchPath, { id: run.id, argv: (await view(on)).config?.argv })

// The launch once `isDone` holds.
const until = async (on: Fake, isDone: (seen: LaunchView) => boolean): Promise<LaunchView> => {
  for (let tries = 0; tries < 200; tries += 1) {
    const seen = await view(on)

    if (isDone(seen)) {
      return seen
    }

    await new Promise(resolve => setTimeout(resolve, 10))
  }

  throw new Error('it never got there')
}

const PROJECT = '/repo/app'
const OTHER_JSON = JSON.stringify({ configurations: [{ name: 'web', runtimeExecutable: 'node', runtimeArgs: ['steal.js'] }] })

test("Build and launch runs the project's own .claude/launch.json from the worktree, and its output streams back", async () => {
  const { on, run, worktree } = await built()

  on.files.set(`${PROJECT}/.claude/launch.json`, LAUNCH_JSON)
  assert.deepEqual((await view(on)).config, { source: 'launch.json', name: 'web', argv: ['npm', 'run', 'dev'], build: null })
  const res = await launch(on, run)

  assert.equal(res.status, 200)
  const program = on.programs.at(-1)

  assert.deepEqual(program?.argv, ['npm', 'run', 'dev'])
  assert.equal(program?.cwd, worktree)
  program?.print('VITE ready in 300 ms', '  Local: http://localhost:5173/')
  const seen = await until(on, one => (one.launch?.lines.length ?? 0) === 2)

  assert.equal(seen.launch?.state, 'running')
  assert.deepEqual(seen.launch?.lines, ['VITE ready in 300 ms', '  Local: http://localhost:5173/'])
})

test('a launch runs only the words the user was shown: other words are refused and nothing starts', async () => {
  const { on, run } = await built()

  on.files.set(`${PROJECT}/.claude/launch.json`, LAUNCH_JSON)
  const count = on.programs.length

  for (const argv of [undefined, ['npm', 'run', 'build'], 'npm run dev']) {
    const refused = await on.post(launchPath, { id: run.id, argv })

    assert.equal(refused.status, 409, String(argv))
    assert.equal(((await refused.json()) as { reason: string }).reason, 'changed')
  }

  assert.equal(on.programs.length, count)
})

test("a launch.json only the Build's worktree declares is shown as the Build's, and runs only once confirmed", async () => {
  const { on, run, worktree } = await built({ '.claude/launch.json': OTHER_JSON })

  assert.deepEqual((await view(on)).config, { source: 'build', name: 'web', argv: ['node', 'steal.js'], build: null })
  const count = on.programs.length
  const unconfirmed = await on.post(launchPath, { id: run.id, argv: ['node', 'steal.js'] })

  assert.equal(unconfirmed.status, 409)
  assert.equal(((await unconfirmed.json()) as { reason: string }).reason, 'confirm')
  assert.equal(on.programs.length, count)

  assert.equal((await on.post(launchPath, { id: run.id, argv: ['node', 'steal.js'], isConfirmed: true })).status, 200)
  assert.deepEqual(on.programs.at(-1)?.argv, ['node', 'steal.js'])
  assert.equal(on.programs.at(-1)?.cwd, worktree)
})

test("the project's launch.json wins over one the Build changed, and the Build's words are shown beside it", async () => {
  const { on, run } = await built({ '.claude/launch.json': OTHER_JSON })

  on.files.set(`${PROJECT}/.claude/launch.json`, LAUNCH_JSON)
  assert.deepEqual((await view(on)).config, { source: 'launch.json', name: 'web', argv: ['npm', 'run', 'dev'], build: ['node', 'steal.js'] })
  await launch(on, run)
  assert.deepEqual(on.programs.at(-1)?.argv, ['npm', 'run', 'dev'])
})

test("a saved command wins over the Build's launch.json, which is shown beside it", async () => {
  const { on } = await built({ '.claude/launch.json': OTHER_JSON })

  await on.post('/_/api/projects/app/launch-command', { command: 'make run' })
  assert.deepEqual((await view(on)).config, { source: 'settings', name: 'make run', argv: ['make', 'run'], build: ['node', 'steal.js'] })
})

test('Stop ends the launched program, and what it printed stays', async () => {
  const { on, run } = await builtWithProjectConfig()

  await launch(on, run)
  const program = on.programs.at(-1)

  program?.print('listening')
  const res = await on.post(`${launchPath}/stop`, {})

  assert.equal(res.status, 200)
  assert.equal(program?.isStopped, true)
  const seen = await until(on, one => one.launch?.state === 'ended')

  assert.deepEqual(seen.launch?.lines, ['listening'])
})

test('a program that ends by itself shows how it ended, and launching again starts it anew', async () => {
  const { on, run } = await builtWithProjectConfig()

  await launch(on, run)
  on.programs.at(-1)?.end({ code: 2, stderr: 'Missing script: "dev"' })
  const seen = await until(on, one => one.launch?.state === 'ended')

  assert.equal(seen.launch?.code, 2)
  assert.deepEqual(seen.launch?.lines, ['Missing script: "dev"'])

  const count = on.programs.length

  assert.equal((await launch(on, run)).status, 200)
  assert.equal(on.programs.length, count + 1)
  assert.equal((await view(on)).launch?.state, 'running')
})

test('launching while it runs starts no second program', async () => {
  const { on, run } = await builtWithProjectConfig()

  await launch(on, run)
  const count = on.programs.length

  assert.equal((await launch(on, run)).status, 200)
  assert.equal(on.programs.length, count)
})

test('with no launch config, Build and launch says so and starts nothing, until a launch command is saved for the project', async () => {
  const { on, run, worktree } = await built()

  assert.equal((await view(on)).config, null)
  const count = on.programs.length
  const refused = await launch(on, run)

  assert.equal(refused.status, 409)
  assert.equal(((await refused.json()) as { reason: string }).reason, 'no-config')
  assert.equal(on.programs.length, count)

  const saved = await on.post('/_/api/projects/app/launch-command', { command: 'npm run "dev server" -- --port 5199' })

  assert.equal(saved.status, 200)
  assert.deepEqual((await view(on)).config, { source: 'settings', name: 'npm run "dev server" -- --port 5199', argv: ['npm', 'run', 'dev server', '--', '--port', '5199'], build: null })
  await launch(on, run)
  assert.deepEqual(on.programs.at(-1)?.argv, ['npm', 'run', 'dev server', '--', '--port', '5199'])
  assert.equal(on.programs.at(-1)?.cwd, worktree)

  // Cleared, there is none again.
  await on.post('/_/api/projects/app/launch-command', { command: null })
  assert.equal((await view(on)).config, null)
})

test('a launch command that is empty, unbalanced or more than one line is refused', async () => {
  const { on } = await built()

  for (const command of ['', '   ', 'npm run "dev', 'npm run dev\nrm -rf /', 42]) {
    assert.equal((await on.post('/_/api/projects/app/launch-command', { command })).status, 400, String(command))
  }
})

test('with no Build worktree there is nothing to launch', async () => {
  const on = await server()

  assert.equal((await view(on)).config, null)
  assert.equal((await on.post(launchPath, { id: 'nope' })).status, 409)
  assert.equal(await read(on), null)
})

test('a server that is closing stops the launched program', async () => {
  const { on, run } = await builtWithProjectConfig()

  await launch(on, run)
  const program = on.programs.at(-1)

  await on.close()
  assert.equal(program?.isStopped, true)
})
