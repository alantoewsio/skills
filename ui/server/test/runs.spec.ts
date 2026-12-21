import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { test } from 'node:test'

import { DATA, fail, fake, notFound, PLUGIN, when } from './harness.ts'
import type { Fake } from './harness.ts'
import { answers, checked, FIELDS, idea, read, readable, READING, result, RIGHT, runOf, server, settled, SETTINGS, start, tell, use, WRONG } from './run-driver.ts'
import type { SkillRun, StartProblem } from '../types.ts'


test('a right status finishes the run with its evidence', async () => {
  const { on, run } = await checked(RIGHT)

  assert.equal(run.state, 'finished')
  assert.deepEqual(run.turns[0]?.reply, RIGHT)
  assert.equal(on.programs.length, 1)
})

test('a wrong status waits, with the proposed change as data', async () => {
  const { run } = await checked(WRONG)

  assert.equal(run.state, 'waiting')
  assert.equal(run.endedAt, null)
  assert.deepEqual(run.turns[0]?.reply?.questions[0]?.change, { kind: 'idea-status', idea: 42, from: 'development', to: 'done' })
})

// ---------------------------------------------------------------- permission

test('a reading turn: the exact arguments, tools and list of commands', async () => {
  const on = await server()

  await runOf(await start(on))
  const program = on.programs[0]
  const { argv, servers, tool } = readable(program?.argv ?? [])

  assert.deepEqual(argv, [
    'claude',
    '--print',
    '--restricted',
    '--setting-sources',
    '',
    '--strict-mcp-config',
    '--mcp-config',
    '…',
    '--plugin-dir',
    PLUGIN,
    '--add-dir',
    PLUGIN,
    '--tools',
    'Read,Glob,Grep',
    '--allowedTools',
    'mcp__dev-skills__run',
    '--permission-mode',
    'dontAsk',
    '--permission-prompts',
    'none',
    '--output-format',
    'stream-json',
    '--verbose',
    '--json-schema',
    '…',
    '--append-system-prompt',
    '…',
  ])
  assert.deepEqual(servers, ['dev-skills'])
  assert.equal(tool?.command, process.execPath)
  assert.match(tool?.args[0] ?? '', /command-tool\.ts$/)
  assert.deepEqual(tool?.args.slice(1, 4), ['--cwd', '/repo/app', '--commands'])
  assert.deepEqual(JSON.parse(tool?.args[4] ?? ''), READING)
  assert.equal(program?.input, '/dev-skills:check-idea 42')
  assert.equal(program?.cwd, '/repo/app')
})

test('a Releases repo named in the tracker doc adds its release list, and no other repo', async () => {
  const on = await server({ files: { '/repo/app/docs/agents/issue-tracker.md': '**Releases repo**: `acme/app-releases`' } })

  await runOf(await start(on))
  const commands = JSON.parse(readable(on.programs[0]?.argv ?? []).tool?.args[4] ?? '') as string[][]

  assert.deepEqual(
    commands.filter(one => one.includes('--repo')),
    [['gh', 'release', 'list', '--limit', '100', '--json', FIELDS, '--repo', 'acme/app-releases']],
  )
})

test("the harness starts without the session's environment", async () => {
  const on = await server({ env: { PATH: '/bin', CLAUDECODE: '1', CLAUDE_CODE_OAUTH_TOKEN: 'session-login', CLAUDE_CONFIG_DIR: '/cfg' } })

  await runOf(await start(on))
  assert.deepEqual(on.programs[0]?.env, { PATH: '/bin', CLAUDE_CONFIG_DIR: '/cfg' })
})

test('the browser can name a skill and an Idea, and nothing else', async () => {
  const on = await server()

  for (const body of [
    null,
    {},
    { skill: 'check' },
    { skill: 'implement', idea: 42 },
    { skill: 'toString', idea: 42 },
    { skill: 'check', idea: '42 --dangerously-skip-permissions' },
    { skill: 'check', idea: -1 },
    { skill: 'check', idea: 42, prompt: 'delete everything' },
    { skill: 'check', idea: 42, commands: [['gh', 'api']] },
    { skill: 'check', idea: 42, model: 'opus' },
  ]) {
    assert.equal((await start(on, body as Record<string, unknown>)).status, 400, JSON.stringify(body))
  }

  assert.equal(on.programs.length, 0)
})

// ---------------------------------------------------------------- the model

const modelOf = (argv: string[] = []) => (argv.includes('--model') ? argv[argv.indexOf('--model') + 1] : null)

test("the model: the one in Settings, else the user's own choice in Claude, which is all that is read from its settings", async () => {
  const own = { '/home/me/.claude/settings.json': JSON.stringify({ model: 'opus[1m]', env: { SECRET: 'sk-1' }, permissions: { allow: ['Bash'] } }) }
  const env = { HOME: '/home/me' }
  const cases: [string | null, Parameters<typeof server>[0]][] = [
    [null, { env }],
    ['opus[1m]', { env, files: own }],
    ['haiku', { env, files: { ...own, [SETTINGS]: JSON.stringify({ machine: { enabled: true, models: { claude: 'haiku' } } }) } }],
    // The variable reaches Claude by itself, and wins over its settings file.
    [null, { env: { ...env, ANTHROPIC_MODEL: 'sonnet' }, files: own }],
    ['sonnet', { env: { ...env, CLAUDE_CONFIG_DIR: '/cfg' }, files: { ...own, '/cfg/settings.json': '{"model":"sonnet"}' } }],
    [null, { env, files: { '/home/me/.claude/settings.json': '{"model":"--dangerously-skip-permissions"}' } }],
  ]

  for (const [model, options] of cases) {
    const on = await server(options)

    await runOf(await start(on))
    assert.equal(modelOf(on.programs[0]?.argv), model)
    assert.doesNotMatch(JSON.stringify(on.programs[0]), /sk-1|"Bash"/)
  }
})

// ---------------------------------------------------------------- life of a run

test('progress is saved as it happens and shows on every read', async () => {
  const on = await server()

  await runOf(await start(on))
  const [program] = on.programs

  program?.print(
    { type: 'system', subtype: 'init', session_id: 'talk-1' },
    'not json',
    use('a', 'mcp__dev-skills__run', { argv: ['gh', 'issue', 'view', '42', '--json', 'title'] }),
    use('b', 'Read', { file_path: '/repo/app/docs/agents/issue-tracker.md' }),
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Now the pull requests.' }] } },
  )

  const run = await read(on)

  assert.equal(run?.state, 'working')
  assert.equal(run?.conversation, 'talk-1')
  assert.deepEqual(
    run?.turns[0]?.steps.map(({ kind, text }) => [kind, text]),
    [
      ['command', 'gh issue view 42 --json title'],
      ['tool', 'Read /repo/app/docs/agents/issue-tracker.md'],
      ['note', 'Now the pull requests.'],
    ],
  )

  // What a server started after this one would find.
  await wait(20)
  const saved = [...on.files].find(([path]) => path.startsWith(`${DATA}/skill-runs/`))?.[1] ?? ''

  assert.deepEqual((JSON.parse(saved) as { run: SkillRun }).run, run)
  program?.end()
})

test('refused commands and tools are marked in the run', async () => {
  const on = await server()

  await runOf(await start(on))
  on.programs[0]?.print(
    use('a', 'mcp__dev-skills__run', { argv: ['gh', 'issue', 'close', '42'] }),
    use('b', 'mcp__dev-skills__run', { argv: 'gh issue view 42' }),
    use('c', 'Read', { file_path: '/home/me/.ssh/id_rsa' }),
    use('d', 'mcp__dev-skills__run', { argv: ['git', 'worktree', 'list'] }),
    result(RIGHT, { permission_denials: [{ tool_name: 'Read', tool_use_id: 'c' }] }),
  )
  on.programs[0]?.end()

  assert.deepEqual(
    (await settled(on)).turns[0]?.steps.map(step => step.isRefused),
    [true, true, true, false],
  )
})

test('a second start returns the unfinished run, also when both come at once', async () => {
  const on = await server()
  const [one, two] = await Promise.all([start(on).then(runOf), start(on).then(runOf)])

  assert.equal(one.id, two.id)
  assert.equal((await runOf(await start(on))).id, one.id)
  assert.equal(on.programs.length, 1)

  // Still so while it waits for an answer, in any tab.
  on.programs[0]?.print(result(WRONG))
  on.programs[0]?.end()
  await settled(on)
  assert.equal((await runOf(await start(on))).id, one.id)

  // Another Idea has its own.
  assert.notEqual((await runOf(await start(on, { skill: 'check', idea: 43 }))).id, one.id)
  assert.equal(on.programs.length, 2)
})

test('an ended run stays readable until a new one replaces it', async () => {
  const { on, run } = await checked(RIGHT)

  assert.equal((await read(on))?.id, run.id)
  const next = await runOf(await start(on))

  assert.notEqual(next.id, run.id)
  assert.equal((await read(on))?.state, 'working')
})

test('Decline ends the run at once, with no further turn and nothing written', async () => {
  const { on, run } = await checked(WRONG)
  const before = on.ran.length
  const declined = await runOf(await tell(on, 'decline', { id: run.id, round: 1 }))

  assert.equal(declined.state, 'declined')
  assert.notEqual(declined.endedAt, null)
  assert.equal((await read(on))?.state, 'declined')
  assert.equal(on.programs.length, 1)
  assert.equal(on.ran.length, before)
})

test('Decline is refused for a Round that is not the one waiting, and for a run that is gone', async () => {
  const { on, run } = await checked(WRONG)

  assert.equal((await tell(on, 'decline', { id: run.id, round: 0 })).status, 409)
  assert.equal((await tell(on, 'decline', { id: run.id })).status, 409)
  assert.equal((await tell(on, 'decline', { id: 'another', round: 1 })).status, 404)
  assert.equal((await tell(on, 'decline', { id: run.id, round: 1 }, 43)).status, 404)
  assert.equal((await read(on))?.state, 'waiting')
  await tell(on, 'decline', { id: run.id, round: 1 })
  assert.equal((await tell(on, 'decline', { id: run.id, round: 1 })).status, 409)
})

test('Stop ends the harness, and what it still says changes nothing', async () => {
  const on = await server()
  const run = await runOf(await start(on))

  assert.equal((await runOf(await tell(on, 'stop', { id: run.id }))).state, 'stopped')
  assert.equal(on.programs[0]?.isStopped, true)
  on.programs[0]?.print(result(WRONG))
  await wait(20)
  assert.equal((await read(on))?.state, 'stopped')

  // Stopping again is harmless, and a new check may start.
  assert.equal((await runOf(await tell(on, 'stop', { id: run.id }))).state, 'stopped')
  await runOf(await start(on))
  await wait(20)
  assert.equal((await read(on))?.state, 'working')
})

// ---------------------------------------------------------------- failures

test("a harness error is shown in the harness's own words", async () => {
  const cases: [unknown[], { code: number; stderr: string }, RegExp][] = [
    [[{ type: 'result', subtype: 'success', is_error: true, result: 'You have hit your usage limit.' }], { code: 1, stderr: '' }, /^You have hit your usage limit\.$/],
    [[{ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['No such model: nope'] }], { code: 1, stderr: '' }, /^No such model: nope$/],
    [[], { code: 1, stderr: "error: unknown option '--restricted'\n" }, /^error: unknown option '--restricted'$/],
    [[{ type: 'result', subtype: 'error_max_structured_output_retries', is_error: true }], { code: 1, stderr: '' }, /max structured output retries/],
    [[], { code: 7, stderr: '' }, /exit code 7/],
  ]

  for (const [lines, end, message] of cases) {
    const on = await server()

    await runOf(await start(on))
    on.programs[0]?.print(...lines)
    on.programs[0]?.end(end)
    const run = await settled(on)

    assert.equal(run.state, 'failed')
    assert.equal(run.turns[0]?.error?.source, 'harness')
    assert.match(run.turns[0]?.error?.message ?? '', message)
  }
})

test("a reply that doesn't fit the format is a failed turn", async () => {
  const [question] = WRONG.questions
  const proposing = (change: unknown) => ({ ...WRONG, questions: [{ ...question, change }] })

  for (const reply of [
    undefined,
    'The status is right.',
    { message: 'x' },
    { ...RIGHT, evidence: ['PR #7'] },
    { ...RIGHT, isFinished: false },
    { ...WRONG, isFinished: true },
    { ...WRONG, questions: [{ text: 'Move it?' }] },
    // A proposal this skill may not make.
    proposing({ idea: 41, from: 'development', to: 'done' }),
    proposing({ idea: 42, from: 'development', to: 'rejected' }),
    proposing({ idea: 42, from: 'development', to: 'development' }),
    proposing({ idea: 42, from: 'development', to: '<script>' }),
    proposing('gh issue close 42'),
  ]) {
    const { run } = await checked(reply)

    assert.equal(run.state, 'failed', JSON.stringify(reply))
    assert.equal(run.turns[0]?.error?.source, 'reply')
    assert.equal(run.turns[0]?.reply, null)
  }
})

test('only a web address becomes a link in the evidence', async () => {
  const { run } = await checked({ ...RIGHT, evidence: [{ text: 'a', url: 'javascript:alert(1)' }, { text: 'b', url: 'https://github.com' }] })

  assert.deepEqual(run.turns[0]?.reply?.evidence, [{ text: 'a', url: null }, { text: 'b', url: 'https://github.com' }])
})

// ---------------------------------------------------------------- setup

const problem = async (on: Fake, body?: Record<string, unknown>) => {
  const answer = await start(on, body)

  assert.equal(answer.status, 409)

  return (await answer.json()) as StartProblem
}

test('with Skill runs off nothing starts, not even a question to the harness', async () => {
  const on = await server({ files: { [SETTINGS]: '{}' } })

  assert.equal((await problem(on)).reason, 'off')
  assert.deepEqual(on.ran, [])
  assert.equal(on.programs.length, 0)
})

test('a run billed to an API key starts only once the user agrees', async () => {
  for (const status of [{ code: 0, stdout: JSON.stringify({ loggedIn: true, authMethod: 'api_key' }), stderr: '' }, 'unreadable']) {
    const on = await server({ answers: [when(['claude'], status)] })

    assert.equal((await problem(on)).reason, 'billing')
    assert.equal(on.programs.length, 0)
    await runOf(await start(on, { skill: 'check', idea: 42, isBillingAccepted: true }))
    assert.equal(on.programs.length, 1)
  }
})

test('every later turn asks again when the run would now be billed to an API key', async () => {
  const signedIn = (authMethod: string) => ({ code: 0, stdout: JSON.stringify({ loggedIn: true, authMethod }), stderr: '' })
  const billing = { status: signedIn('claude.ai') }
  const on = await server({ answers: [when(['claude', '--setting-sources', '', 'auth', 'status'], () => billing.status)] })
  const cut = async () => {
    on.programs.at(-1)?.end({ code: 1, stderr: 'usage limit' })

    return settled(on)
  }
  const asked = async (answer: Response) => {
    assert.equal(answer.status, 409)
    assert.equal(((await answer.json()) as StartProblem).reason, 'billing')
  }

  const { run } = await checked(WRONG, on)

  // An API key appears between turns: answer, reply and retry each stop and ask.
  billing.status = signedIn('api_key')
  const round = { id: run.id, round: 1 }

  await asked(await tell(on, 'answer', { ...round, answers: [{ kind: 'text', text: 'Not yet.' }] }))
  await asked(await tell(on, 'reply', { ...round, text: 'Why?', answers: [null] }))
  assert.equal(on.programs.length, 1)

  // Agreed once for this run, later turns go on without asking.
  await runOf(await tell(on, 'reply', { ...round, text: 'Why?', answers: [null], isBillingAccepted: true }))
  const failed = await cut()

  assert.equal(failed.state, 'failed')
  await runOf(await tell(on, 'retry', { id: run.id, round: failed.turns.length }))
  assert.equal(on.programs.length, 3)

  // A run agreed to at its start goes on without asking.
  const agreed = await server({ answers: [when(['claude'], signedIn('api_key'))] })

  await runOf(await start(agreed, { skill: 'check', idea: 42, isBillingAccepted: true }))
  agreed.programs.at(-1)?.print(result(WRONG))
  agreed.programs.at(-1)?.end()
  const waiting = await settled(agreed)

  await runOf(await tell(agreed, 'answer', { id: waiting.id, round: 1, answers: [{ kind: 'text', text: 'Not yet.' }] }))
  assert.equal(agreed.programs.length, 2)
})

test('a harness that is missing or signed out is named, with what to do', async () => {
  const missing = await problem(await server({ answers: [when(['claude'], notFound)] }))
  const signedOut = await problem(await server({ answers: [when(['claude'], { code: 1, stdout: '{"loggedIn":false}', stderr: '' })] }))

  const chosen = await problem(await server({ answers: [when(['claude'], notFound)], files: { [SETTINGS]: JSON.stringify({ machine: { enabled: true, harness: 'claude' } }) } }))

  assert.equal(missing.reason, 'not-ready')
  assert.match(missing.error, /Neither Claude nor Codex/)
  assert.equal(chosen.reason, 'not-ready')
  assert.match(chosen.error, /no Claude program/)
  assert.equal(signedOut.reason, 'not-ready')
  assert.match(signedOut.error, /claude auth login/)
})

test('an Issue that is no Idea, and one merged away, have no check', async () => {
  for (const [over, error] of [
    [{ labels: [] }, /isn't an Idea/],
    [{ labels: [{ name: 'idea' }], state: 'CLOSED' }, /merged into another/],
  ] as const) {
    const on = await server({ answers: [when(['gh', 'issue', 'view', '42'], idea(over))] })
    const found = await problem(on)

    assert.equal(found.reason, 'idea')
    assert.match(found.error, error)
    assert.equal(on.programs.length, 0)
  }

  // Open with no status is wrong, not merged away: there is something to check.
  const unmarked = await server({ answers: [when(['gh', 'issue', 'view', '42'], idea({ labels: [{ name: 'idea' }] }))] })

  await runOf(await start(unmarked))
  assert.equal((await (await server({ answers: [when(['gh', 'issue', 'view', '42'], fail('no such issue'))] })).post('/_/api/projects/app/runs', { skill: 'check', idea: 42 })).status, 500)
})
