import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { test } from 'node:test'

import { issue, projectFiles } from './fixture.ts'
import { DATA, fail, fake, notFound, PLUGIN, when } from './harness.ts'
import type { Answer, Fake } from './harness.ts'
import type { RunReply, SkillRun, StartProblem } from '../types.ts'

const SETTINGS = `${DATA}/skill-run-settings.json`
const ON = { [SETTINGS]: JSON.stringify({ machine: { enabled: true } }) }
const SIGNED_IN = JSON.stringify({ loggedIn: true, authMethod: 'claude.ai' })
const idea = (over: Record<string, unknown> = {}) =>
  JSON.stringify(issue({ number: 42, title: 'Offline mode', labels: [{ name: 'idea' }, { name: 'idea:development' }], ...over }))

const answers = (over: Answer[] = []): Answer[] => [
  ...over,
  when(['claude', '--setting-sources', '', 'auth', 'status'], SIGNED_IN),
  when(['gh', 'issue', 'view', '42'], idea()),
  when(['gh', 'issue', 'view', '43'], JSON.stringify(issue({ number: 43, labels: [{ name: 'idea' }, { name: 'idea:new' }] }))),
]

const server = (options: { answers?: Answer[]; files?: Record<string, string>; env?: Record<string, string> } = {}) =>
  fake({ files: projectFiles({ ...ON, ...options.files }), answers: answers(options.answers), ...(options.env === undefined ? {} : { env: options.env }) })

const start = (on: Fake, body: Record<string, unknown> = { skill: 'check', idea: 42 }) => on.post('/_/api/projects/app/runs', body)
const runOf = async (answer: Response) => {
  assert.equal(answer.status, 200)

  return ((await answer.json()) as { run: SkillRun }).run
}
const read = async (on: Fake, id = 42) => ((await (await on.get(`/_/api/projects/app/ideas/${id}/run`)).json()) as { run: SkillRun | null }).run
const tell = (on: Fake, verb: 'stop' | 'decline', body: unknown, id = 42) => on.post(`/_/api/projects/app/ideas/${id}/run/${verb}`, body)

// The run once it is no longer working.
const settled = async (on: Fake, id = 42): Promise<SkillRun> => {
  for (let tries = 0; tries < 200; tries += 1) {
    const run = await read(on, id)

    if (run !== null && run.state !== 'working') {
      return run
    }

    await wait(5)
  }

  throw new Error('the run never settled')
}

const RIGHT: RunReply = { message: 'The status is right.', evidence: [{ text: 'PR #7 is open', url: 'https://github.com/acme/app/pull/7' }], isFinished: true, questions: [] }
const WRONG: RunReply = {
  message: 'Everything is merged.',
  evidence: [{ text: 'PR #7 is merged', url: null }],
  isFinished: false,
  questions: [
    {
      text: 'Move #42 Offline mode from development to done?',
      recommended: 'Yes',
      choices: ['No'],
      change: { kind: 'idea-status', idea: 42, from: 'development', to: 'done' },
    },
  ],
}

const result = (reply: unknown, over: Record<string, unknown> = {}) => ({ type: 'result', subtype: 'success', is_error: false, structured_output: reply, ...over })
const use = (id: string, name: string, input: unknown) => ({ type: 'assistant', session_id: 'talk-1', message: { content: [{ type: 'tool_use', id, name, input }] } })

// Starts a check and ends its first turn with `reply`.
const checked = async (reply: unknown, on?: Fake) => {
  const one = on ?? (await server())

  await runOf(await start(one))
  one.programs.at(-1)?.print(result(reply))
  one.programs.at(-1)?.end()

  return { on: one, run: await settled(one) }
}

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

const FIELDS = '<fields>'
const SCRIPT = `${PLUGIN}/skills/engineering/sync-shipped/scripts/sync-shipped.mjs`

const READING = [
  ['gh', 'repo', 'view', '--json', FIELDS],
  ['gh', 'issue', 'view', '<n>', '--json', FIELDS],
  ['gh', 'issue', 'list', '--state', 'all', '--limit', '200', '--search', 'parent-issue:acme/app#<n>', '--json', FIELDS],
  ['gh', 'issue', 'list', '--state', 'all', '--limit', '200', '--search', '<n> in:body', '--json', FIELDS],
  ['gh', 'pr', 'list', '--state', 'all', '--limit', '100', '--search', '<n>', '--json', FIELDS],
  ['gh', 'pr', 'view', '<n>', '--json', FIELDS],
  ['gh', 'release', 'list', '--limit', '100', '--json', FIELDS],
  ['git', 'ls-remote', '--heads', 'origin'],
  ['git', 'fetch', 'origin', '--tags'],
  ['git', 'log', '--oneline', 'origin/<branch>..origin/<branch>'],
  ['git', 'tag', '--contains', '<commit>'],
  ['git', 'branch', '-vv'],
  ['git', 'worktree', 'list'],
  ['node', SCRIPT, '42', '--preview'],
]

// An argument vector with the JSON arguments parsed and the reply format,
// which is not a permission, left out.
const readable = (argv: string[]) => {
  const value = (name: string) => argv[argv.indexOf(name) + 1] ?? ''
  const { mcpServers } = JSON.parse(value('--mcp-config')) as { mcpServers: Record<string, { command: string; args: string[] }> }

  return {
    argv: argv.map((word, at) => (['--mcp-config', '--json-schema', '--append-system-prompt'].includes(argv[at - 1] ?? '') ? '…' : word.replaceAll('\\', '/'))),
    servers: Object.keys(mcpServers),
    tool: mcpServers['dev-skills'],
  }
}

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

test('a run whose server is gone reads as interrupted, and can be ended', async () => {
  const first = await server()
  const run = await runOf(await start(first))
  const second = await fake({ files: Object.fromEntries(first.files), answers: answers() })

  assert.equal((await read(second))?.state, 'interrupted')
  assert.equal((await runOf(await tell(second, 'stop', { id: run.id }))).state, 'stopped')
  first.programs[0]?.end()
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

test('a harness that is missing or signed out is named, with what to do', async () => {
  const missing = await problem(await server({ answers: [when(['claude'], notFound)] }))
  const signedOut = await problem(await server({ answers: [when(['claude'], { code: 1, stdout: '{"loggedIn":false}', stderr: '' })] }))

  assert.equal(missing.reason, 'not-ready')
  assert.match(missing.error, /no Claude program/)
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
