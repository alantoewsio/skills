import assert from 'node:assert/strict'
import { chmod, copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

import { realStreamer } from '../stream-program.ts'
import { issue } from './fixture.ts'
import { DATA, fake, registryWith, when } from './harness.ts'
import type { SkillRun } from '../types.ts'

// The Claude adapter through the API, against a stand-in `claude` installed
// the way npm installs one, with stand-ins for `gh` and `git` beside it that
// write down each time they are started.

const STAND_IN = fileURLToPath(new URL('./stand-in-claude.cjs', import.meta.url))

const install = async (bin: string, name: string, script: string) => {
  if (process.platform === 'win32') {
    await writeFile(join(bin, `${name}.cmd`), `@ECHO off\r\nendLocal & "%_prog%"  "%dp0%\\${script}" %*\r\n`)
  } else {
    await writeFile(join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${join(bin, script)}" "$@"\n`)
    await chmod(join(bin, name), 0o755)
  }
}

const setUp = async (plan: Record<string, unknown>) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dev-skills-ui-test-')))
  const bin = join(root, 'bin')
  const project = join(root, 'my project')
  const planFile = join(root, 'plan.json')
  const log = join(root, 'log.txt')

  after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  await mkdir(bin)
  await mkdir(project)
  await writeFile(planFile, JSON.stringify(plan))
  await writeFile(log, '')
  await copyFile(STAND_IN, join(bin, 'stand-in-claude.cjs'))
  await writeFile(
    join(bin, 'noted.js'),
    `require('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + '\\n'); console.log('ran', process.cwd(), Object.keys(process.env).filter(name => /^CLAUDE/.test(name)).length)`,
  )
  await install(bin, 'claude', 'stand-in-claude.cjs')
  await install(bin, 'gh', 'noted.js')
  await install(bin, 'git', 'noted.js')

  // Programs a repo could carry under the same names. They must never run.
  for (const name of ['claude', 'gh', 'git']) {
    await writeFile(join(project, `${name}.exe`), 'not a program')
    await writeFile(join(project, name), 'exit 1')
    await chmod(join(project, name), 0o755)
  }

  const on = await fake({
    stream: realStreamer,
    env: { PATH: `.${delimiter}${bin}${delimiter}${process.env.PATH ?? ''}`, SystemRoot: process.env.SystemRoot ?? '', STAND_IN: planFile, CLAUDECODE: '1' },
    files: {
      [`${DATA}/ui-registry.json`]: registryWith({ slug: 'app', path: project }),
      [`${DATA}/skill-run-settings.json`]: '{"machine":{"enabled":true}}',
    },
    answers: [
      when(['claude'], '{"loggedIn":true,"authMethod":"claude.ai"}'),
      when(['gh', 'label', 'list'], '[{"name":"idea:done"}]'),
      when(['gh', 'issue', 'view'], JSON.stringify(issue({ number: 42, labels: [{ name: 'idea' }, { name: 'idea:new' }] }))),
    ],
  })
  const read = async () => ((await (await on.get('/_/api/projects/app/ideas/42/run')).json()) as { run: SkillRun }).run
  const until = async (isDone: (run: SkillRun) => boolean) => {
    for (let tries = 0; tries < 400; tries += 1) {
      const run = await read()

      if (isDone(run)) {
        return run
      }

      await wait(25)
    }

    throw new Error('it never got there')
  }

  assert.equal((await on.post('/_/api/projects/app/runs', { skill: 'check', idea: 42 })).status, 200)

  return {
    on,
    project,
    until,
    // What the next turn does.
    plan: (next: Record<string, unknown>) => writeFile(planFile, JSON.stringify(next)),
    seen: async () => JSON.parse(await readFile(`${planFile}.seen`, 'utf8')) as { args: string[]; input: string; cwd: string; env: string[] },
    started: async () => (await readFile(log, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line) as string[]),
    childPid: async () => Number(await readFile(`${planFile}.child`, 'utf8')),
  }
}

const FIELDS = 'number,title'
const ALLOWED = [
  ['gh', 'repo', 'view', '--json', 'nameWithOwner,defaultBranchRef'],
  ['gh', 'issue', 'view', '7', '--json', FIELDS],
  ['gh', 'issue', 'list', '--state', 'all', '--limit', '200', '--search', '7 in:body', '--json', FIELDS],
  ['gh', 'pr', 'view', '7', '--json', 'mergeCommit'],
  ['git', 'fetch', 'origin', '--tags'],
  ['git', 'ls-remote', '--heads', 'origin'],
  ['git', 'log', '--oneline', 'origin/main..origin/feat/a-b.c'],
  ['git', 'tag', '--contains', '0123abc'],
  ['git', 'branch', '-vv'],
]

const REFUSED: unknown[] = [
  // Options that write a file, start a program or a browser, or delete.
  ['git', 'log', '--oneline', 'origin/main..origin/x', '--output=pwned.txt'],
  ['git', 'log', '--oneline', '--output=pwned.txt'],
  ['git', 'log', '--output=pwned.txt', 'origin/main..origin/x'],
  ['git', 'fetch', 'origin', '--tags', '--upload-pack=calc'],
  ['git', 'fetch', '--upload-pack=calc', '--tags'],
  ['git', 'fetch', 'ext::sh -c calc', '--tags'],
  ['git', 'ls-remote', '--upload-pack=calc', 'origin'],
  ['git', 'ls-remote', '--heads', '--upload-pack=calc'],
  ['git', '-c', 'core.sshCommand=calc', 'fetch', 'origin', '--tags'],
  ['git', 'branch', 'pwned'],
  ['git', 'branch', '-D', 'main'],
  ['git', 'branch', '-vv', 'pwned'],
  ['git', 'tag', 'pwned'],
  ['git', 'tag', '--contains', 'pwned'],
  ['git', 'tag', '--contains', '-d'],
  ['git', 'tag', '-d', '0123abc'],
  ['git', 'worktree', 'add', '../x'],
  ['gh', 'issue', 'view', '7', '--web'],
  ['gh', 'issue', 'view', '7', '--json', 'title', '--web'],
  ['gh', 'issue', 'view', '7', '--json', '--web'],
  ['gh', 'issue', 'view', 'https://github.com/other/repo/issues/7', '--json', 'title'],
  ['gh', 'issue', 'view', '7', '--json', 'title', '--repo', 'other/repo'],
  ['gh', 'pr', 'view', '7', '--json', 'title', '--jq', 'env.GH_TOKEN'],
  ['gh', 'issue', 'edit', '42', '--add-label', 'idea:done'],
  ['gh', 'issue', 'close', '42'],
  ['gh', 'api', 'repos/acme/app/issues/42'],
  ['gh', 'issue', 'list', '--state', 'all', '--limit', '200', '--search', 'parent-issue:other/repo#7', '--json', 'title'],
  // The sync script in any form but its preview of this Idea.
  ['node', '<script>', '42'],
  ['node', '<script>', '--preview'],
  ['node', '<script>', '41', '--preview'],
  ['node', '<script>', '42', '--preview', '--json'],
  ['node', '-e', '1', '42', '--preview'],
  ['node', 'sync-shipped.mjs', '42', '--preview'],
  // Shell forms, as one word, as extra words, or inside a word.
  ['git branch -vv'],
  ['git', 'branch', '-vv', ';', 'calc'],
  ['git', 'branch', '-vv', '&&', 'calc'],
  ['git', 'branch', '-vv', '|', 'tee', 'pwned.txt'],
  ['git', 'branch', '-vv', '>', 'pwned.txt'],
  ['git', 'branch', '-vv;calc'],
  ['git', 'log', '--oneline', 'origin/main..origin/$(calc)'],
  ['git', 'log', '--oneline', 'origin/main..origin/`calc`'],
  ['git', 'log', '--oneline', 'origin/main..origin/x\ncalc'],
  ['git', 'log', '--oneline', 'origin/main..origin/x..y'],
  ['git', 'tag', '--contains', '0123abc\n'],
  ['GH_HOST=evil.example', 'gh', 'issue', 'view', '7', '--json', 'title'],
  ['env', 'A=1', 'git', 'branch', '-vv'],
  ['bash', '-c', 'git branch -vv'],
  ['cmd', '/c', 'git', 'branch', '-vv'],
  // Another program by the same name, or another spelling of it.
  ['./git', 'branch', '-vv'],
  ['git.exe', 'branch', '-vv'],
  ['GIT', 'branch', '-vv'],
  // Commands that Claude Code lets through its own shell tool unasked.
  ['ls'],
  ['cat', '/etc/passwd'],
  ['echo', 'hi'],
  ['git', 'status'],
  ['git', 'diff'],
  // Not a command.
  [],
  [7],
  [['git', 'branch', '-vv']],
  'git branch -vv',
  null,
]

test('the command tool runs the listed commands in the project, without a shell, and refuses every way round the list', async () => {
  const setup = await setUp({ calls: [...ALLOWED, ...REFUSED].map(argv => ({ argv })) })
  const run = await setup.until(one => one.state !== 'working')

  assert.equal(run.state, 'finished', JSON.stringify(run.turns[0]?.error))
  const { steps = [], reply } = run.turns[0] ?? {}

  // One tool, and only the listed commands reached a program.
  assert.equal(reply?.message, 'run')
  assert.deepEqual(await setup.started(), ALLOWED.map(argv => argv.slice(1)))

  reply?.evidence.slice(0, ALLOWED.length).forEach(({ text }) => assert.equal(text, `ok: ran ${setup.project} 0`))
  reply?.evidence.slice(ALLOWED.length).forEach(({ text }, at) => assert.match(text, /^error: Refused/, JSON.stringify(REFUSED[at])))

  // The page is told the same.
  assert.deepEqual(
    steps.map(step => step.isRefused),
    [...ALLOWED.map(() => false), ...REFUSED.map(() => true)],
  )
})

test('a write turn runs the accepted change, in those exact words, and refuses every other write', async () => {
  const change = { idea: 42, from: 'new', to: 'done' }
  const asking = { message: 'Merged.', evidence: [], isFinished: false, questions: [{ text: 'Move it?', recommended: 'yes', choices: [], change }] }
  const setup = await setUp({ calls: [], reply: asking })
  const run = await setup.until(one => one.state !== 'working')
  const edit = (...words: string[]) => ['gh', 'issue', 'edit', ...words]
  const allowed = [
    ['gh', 'issue', 'view', '42', '--json', 'labels'],
    ['gh', 'label', 'list', '--search', 'idea'],
    edit('42', '--remove-label', 'idea:new', '--add-label', 'idea:done'),
    ['gh', 'issue', 'close', '42', '--reason', 'completed'],
  ]
  const refused = [
    edit('41', '--remove-label', 'idea:new', '--add-label', 'idea:done'),
    edit('42', '--remove-label', 'idea:new', '--add-label', 'idea:shipped'),
    edit('42', '--remove-label', 'idea:new', '--add-label', 'idea:done', '--add-label', 'bug'),
    edit('42', '--remove-label', 'idea:new', '--add-label', 'idea:done', '--repo', 'other/repo'),
    edit('42', '--remove-label', 'idea:new', '--add-label', 'idea:done,bug'),
    edit('42', '43', '--remove-label', 'idea:new', '--add-label', 'idea:done'),
    edit('42', '--body', 'pwned'),
    ['gh', 'issue', 'close', '41', '--reason', 'completed'],
    ['gh', 'issue', 'close', '42', '--reason', 'not planned'],
    ['gh', 'issue', 'close', '42', '--reason', 'completed', '--comment', 'pwned'],
    ['gh', 'issue', 'reopen', '42'],
    ['gh', 'issue', 'delete', '42', '--yes'],
    ['gh', 'issue', 'comment', '42', '--body', 'pwned'],
    ['gh', 'label', 'create', 'pwned'],
    ['gh', 'label', 'delete', 'idea', '--yes'],
  ]
  const calls = [...allowed, ...refused].map(argv => ({ argv }))
  const answer = (round: number) => setup.on.post('/_/api/projects/app/ideas/42/run/answer', { id: run.id, round, answers: [{ kind: 'accepted' }] })

  assert.equal(run.state, 'waiting', JSON.stringify(run.turns[0]?.error))
  await setup.plan({ calls, reply: { ...asking, questions: [{ ...asking.questions[0], change: null }] } })
  assert.equal((await answer(1)).status, 200)
  const wrote = await setup.until(one => one.state !== 'working')
  const seen = await setup.seen()

  assert.deepEqual(await setup.started(), allowed.map(argv => argv.slice(1)))
  assert.deepEqual(wrote.turns[1]?.steps.map(step => step.isRefused), [...allowed.map(() => false), ...refused.map(() => true)])
  assert.equal(seen.args[seen.args.indexOf('--resume') + 1], run.conversation)
  assert.equal(wrote.conversation, run.conversation)

  // The turn after it is held to reading again.
  await setup.plan({ calls })
  assert.equal((await answer(2)).status, 200)
  const last = await setup.until(one => one.state !== 'working')

  assert.deepEqual(last.turns[2]?.steps.map(step => step.isRefused), calls.map((_, at) => at !== 0))
})

test('Claude gets the skill on stdin, in the project folder, without the session it was started from', async () => {
  const setup = await setUp({ calls: [] })
  const run = await setup.until(one => one.state !== 'working')
  const seen = await setup.seen()

  assert.equal(run.conversation, '00000000-0000-4000-8000-000000000001')
  assert.equal(seen.input, '/dev-skills:check-idea 42')
  assert.equal(seen.cwd, setup.project)
  assert.equal(seen.env.includes('CLAUDECODE'), false)
  // An empty argument survives the way to the program.
  assert.equal(seen.args[seen.args.indexOf('--setting-sources') + 1], '')
})

test("Claude's own error reaches the run", async () => {
  const setup = await setUp({ isSignedOut: true })
  const run = await setup.until(one => one.state !== 'working')

  assert.equal(run.state, 'failed')
  assert.deepEqual(run.turns[0]?.error, { source: 'harness', message: 'Not logged in · Please run /login' })
})

const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0)

    return true
  } catch {
    return false
  }
}

test('Stop ends Claude and what Claude started', async () => {
  const setup = await setUp({ isEndless: true })
  const run = await setup.until(one => one.conversation !== null)
  let pid = 0

  for (let tries = 0; pid === 0 && tries < 200; tries += 1) {
    pid = await setup.childPid().catch(() => 0)
    await wait(25)
  }

  assert.equal(isRunning(pid), true)
  assert.equal((await setup.on.post('/_/api/projects/app/ideas/42/run/stop', { id: run.id })).status, 200)
  await wait(200)
  assert.equal(isRunning(pid), false)
  assert.equal((await setup.until(() => true)).state, 'stopped')
})
