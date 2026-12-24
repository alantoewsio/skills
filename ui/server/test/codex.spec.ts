import assert from 'node:assert/strict'
import { chmod, copyFile, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

import { vetMessage } from '../codex.ts'
import { realStreamer } from '../stream-program.ts'
import { ALLOWED, REFUSED } from './command-cases.ts'
import { issue } from './fixture.ts'
import { fake, registryWith, TOKEN, when } from './harness.ts'
import { install, isRunning } from './real-programs.ts'
import type { Attachment, SkillRun } from '../types.ts'

// The Codex adapter through the API, against a stand-in `codex` that speaks
// app-server's JSON lines, installed the way npm installs one, with
// stand-ins for `gh` and `git` beside it that write down each time they run.

const STAND_IN = fileURLToPath(new URL('./stand-in-codex.cjs', import.meta.url))
const HANGING = fileURLToPath(new URL('./hanging-command.cjs', import.meta.url))

type Seen = { pid: number; args?: string[]; cwd?: string; env?: string[]; message?: { id?: number; method?: string; params?: Record<string, unknown>; result?: unknown; error?: unknown } }

const setUp = async (plan: Record<string, unknown>, settings: Record<string, unknown> = {}) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dev-skills-ui-test-')))
  const bin = join(root, 'bin')
  const project = join(root, 'my project')
  const plugin = join(root, 'plugin')
  const planFile = join(root, 'plan.json')
  // The data folder is on disk, so what a run attaches can be put there for Codex.
  const data = join(root, 'data')
  const log = join(root, 'log.txt')
  // Once this file is there, a listed command never ends (hanging-command.cjs).
  const hang = join(root, 'hang.pids')
  const skill = (bucket: string, name: string) => join(plugin, 'skills', bucket, name, 'SKILL.md')

  after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  await mkdir(bin)
  await mkdir(project)
  await mkdir(join(plugin, 'skills', 'planning', 'check-idea'), { recursive: true })
  await mkdir(join(plugin, 'skills', 'planning', 'set-idea-status'), { recursive: true })
  await writeFile(skill('planning', 'check-idea'), '# check-idea\n')
  await writeFile(skill('planning', 'set-idea-status'), '# set-idea-status\n')
  await writeFile(join(project, 'notes.md'), 'project notes')
  await writeFile(join(root, 'secret.txt'), 'SECRET-CONTENT')
  await writeFile(planFile, JSON.stringify(plan))
  await writeFile(log, '')
  await copyFile(STAND_IN, join(bin, 'stand-in-codex.cjs'))
  await writeFile(
    join(bin, 'noted.js'),
    `require('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + '\\n'); if (require('node:fs').existsSync(${JSON.stringify(`${hang}.on`)})) require(${JSON.stringify(HANGING)}); else console.log('ran', process.cwd(), Object.keys(process.env).filter(name => /^CLAUDE|API_KEY$/.test(name)).length)`,
  )
  await install(bin, 'codex', join(bin, 'stand-in-codex.cjs'))
  await install(bin, 'gh', join(bin, 'noted.js'))
  await install(bin, 'git', join(bin, 'noted.js'))

  // Programs a repo could carry under the same names. They must never run.
  for (const name of ['codex', 'gh', 'git']) {
    await writeFile(join(project, `${name}.exe`), 'not a program')
    await writeFile(join(project, name), 'exit 1')
    await chmod(join(project, name), 0o755)
  }

  const on = await fake({
    stream: realStreamer,
    pluginRoot: plugin,
    dataDir: data,
    env: {
      PATH: `.${delimiter}${bin}${delimiter}${process.env.PATH ?? ''}`,
      SystemRoot: process.env.SystemRoot ?? '',
      STAND_IN: planFile,
      HANG: hang,
      CLAUDECODE: '1',
      OPENAI_API_KEY: 'sk-not-for-runs',
    },
    files: {
      [`${data}/ui-registry.json`]: registryWith({ slug: 'app', path: project }),
      [`${data}/skill-run-settings.json`]: JSON.stringify({ machine: { enabled: true, harness: 'codex', ...settings } }),
      // What the server itself looks up; the files are on disk for Codex.
      [skill('planning', 'check-idea')]: '',
      [skill('planning', 'set-idea-status')]: '',
    },
    answers: [
      when(['codex', 'login', 'status'], { code: 0, stdout: '', stderr: 'Logged in using ChatGPT\n' }),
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

  // Each process the stand-in was, in order: how it started and what it read.
  const processes = async () => {
    const lines = (await readFile(`${planFile}.seen`, 'utf8').catch(() => '')).split('\n').filter(Boolean).map(line => JSON.parse(line) as Seen)
    const byPid = new Map<number, { args: string[]; cwd: string; env: string[]; received: NonNullable<Seen['message']>[] }>()

    for (const line of lines) {
      if (line.args !== undefined) {
        byPid.set(line.pid, { args: line.args, cwd: line.cwd ?? '', env: line.env ?? [], received: [] })
      } else if (line.message !== undefined) {
        byPid.get(line.pid)?.received.push(line.message)
      }
    }

    return [...byPid.values()].filter(one => one.args[0] === 'app-server')
  }

  return {
    on,
    root,
    data,
    project,
    plugin,
    until,
    plan: (next: Record<string, unknown>) => writeFile(planFile, JSON.stringify(next)),
    processes,
    // The process of each turn, without the ones that only read Codex's settings.
    turns: async () => (await processes()).filter(one => one.received.some(message => message.method === 'turn/start')),
    started: async () => (await readFile(log, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line) as string[]),
    childPid: async () => (JSON.parse(await readFile(`${planFile}.pids`, 'utf8')) as number[])[1] ?? 0,
    // Makes the next listed command hang, and hands over its pid and its child's.
    hanging: async () => {
      await writeFile(`${hang}.on`, '')

      return async () => {
        for (let tries = 0; tries < 400; tries += 1) {
          const pids = JSON.parse(await readFile(hang, 'utf8').catch(() => '[]')) as number[]

          if (pids.length === 2) {
            return pids
          }

          await wait(25)
        }

        throw new Error('the command never started')
      }
    },
  }
}

const run = (argv: unknown) => ({ tool: 'run', arguments: { argv } })
const sent = (received: NonNullable<Seen['message']>[], method: string) => received.find(message => message.method === method)?.params ?? {}

test("Codex's run tool runs the listed commands in the project, without a shell, and refuses every way round the list", async () => {
  const setup = await setUp({ calls: [...ALLOWED, ...REFUSED].map(run) })
  const done = await setup.until(one => one.state !== 'working')

  assert.equal(done.state, 'finished', JSON.stringify(done.turns[0]?.error))
  const { steps = [], reply } = done.turns[0] ?? {}

  assert.deepEqual(await setup.started(), ALLOWED.map(argv => argv.slice(1)))
  // In the project, and without the session's variables or an API key.
  reply?.evidence.slice(0, ALLOWED.length).forEach(({ text }) => assert.equal(text, `ok: ran ${setup.project} 0`))
  reply?.evidence.slice(ALLOWED.length).forEach(({ text }, at) => assert.match(text, /^error: Refused/, JSON.stringify(REFUSED[at])))

  const commands = steps.filter(step => step.kind === 'command')

  assert.deepEqual(
    commands.map(step => step.isRefused),
    [...ALLOWED.map(() => false), ...REFUSED.map(() => true)],
  )
  // Each one's result is kept with it, once it has ended.
  assert.deepEqual(
    commands.map(step => step.output?.isError),
    [...ALLOWED.map(() => false), ...REFUSED.map(() => true)],
  )
  assert.ok(commands.slice(ALLOWED.length).every(step => step.output?.text.startsWith('Refused')))
  // What Codex said along the way is shown too.
  assert.ok(steps.some(step => step.kind === 'note' && step.text === 'I’ll read the Idea first.'))
})

test('Codex starts with no shell, no file tools, no MCP server of the user, and the reply format', async () => {
  const setup = await setUp({ calls: [], mcpServers: { figma: { command: 'x' }, 'my server': { url: 'http://localhost' } } })
  const done = await setup.until(one => one.state !== 'working')
  const [settings, first] = await setup.processes()

  assert.equal(done.state, 'finished', JSON.stringify(done.turns[0]?.error))
  assert.equal(done.conversation, '01a29a4e-dc49-7ad3-98aa-000000000001')
  assert.ok(settings !== undefined && first !== undefined)

  // First a process that only reads the settings, then the turn's.
  assert.deepEqual(settings.received.map(message => message.method), ['initialize', 'initialized', 'config/read'])
  const { args, cwd, env, received } = first

  assert.equal(cwd, setup.project)
  assert.equal(env.includes('CLAUDECODE'), false)
  assert.equal(env.includes('OPENAI_API_KEY'), false)

  for (const feature of ['shell_tool', 'unified_exec', 'plugins', 'apps', 'hooks', 'multi_agent', 'memories', 'browser_use', 'computer_use']) {
    assert.ok(args.join(' ').includes(`--disable ${feature}`), feature)
  }

  for (const value of ['agents.enabled=false', 'web_search="disabled"', 'mcp_servers.figma.enabled=false', 'mcp_servers."my server".enabled=false']) {
    assert.ok(args.includes(value), value)
  }

  assert.ok(args.some(value => value.startsWith('projects={') && value.endsWith('={trust_level="untrusted"}}')))

  const thread = sent(received, 'thread/start')
  const turn = sent(received, 'turn/start')

  assert.deepEqual(thread.environments, [])
  assert.equal(thread.sandbox, 'read-only')
  assert.deepEqual((thread.dynamicTools as { name: string }[]).map(tool => tool.name), ['run', 'read_file'])
  assert.match(String(thread.developerInstructions), /run tool/)
  assert.deepEqual(turn.environments, [])
  assert.equal((turn.outputSchema as { required: string[] }).required.includes('questions'), true)
  // No model chosen: Codex's own.
  assert.equal('model' in turn, false)

  const text = (turn.input as { text: string }[])[0]?.text ?? ''

  assert.match(text, /skill check-idea with these arguments: 42/)
  assert.ok(text.includes(join(setup.plugin, 'skills', 'planning', 'check-idea', 'SKILL.md')))
  assert.ok(text.includes(JSON.stringify(['git', 'branch', '-vv'])))
})

test('a write turn continues the conversation and runs the accepted change only; the turn after reads again', async () => {
  const change = { idea: 42, from: 'new', to: 'done' }
  const asking = { message: 'Merged.', evidence: [], isFinished: false, questions: [{ text: 'Move it?', recommended: 'yes', choices: [], change }] }
  const setup = await setUp({ calls: [], reply: asking })
  const first = await setup.until(one => one.state !== 'working')
  const edit = ['gh', 'issue', 'edit', '42', '--remove-label', 'idea:new', '--add-label', 'idea:done']
  const close = ['gh', 'issue', 'close', '42', '--reason', 'completed']
  const refused = [
    ['gh', 'issue', 'edit', '42', '--remove-label', 'idea:new', '--add-label', 'idea:shipped'],
    ['gh', 'issue', 'close', '42', '--reason', 'completed', '--comment', 'pwned'],
    ['gh', 'issue', 'comment', '42', '--body', 'pwned'],
  ]
  const calls = [edit, close, ...refused].map(run)
  const answer = (round: number) => setup.on.post('/_/api/projects/app/ideas/42/run/answer', { id: first.id, round, answers: [{ kind: 'accepted' }] })

  assert.equal(first.state, 'waiting', JSON.stringify(first.turns[0]?.error))
  await setup.plan({ calls, reply: { ...asking, questions: [{ ...asking.questions[0], change: null }] } })
  assert.equal((await answer(1)).status, 200)
  const wrote = await setup.until(one => one.state !== 'working')

  assert.deepEqual(await setup.started(), [edit, close].map(argv => argv.slice(1)))
  assert.deepEqual(wrote.turns[1]?.steps.filter(step => step.kind === 'command').map(step => step.isRefused), [false, false, true, true, true])

  const [, second] = await setup.turns()
  const resumed = sent(second?.received ?? [], 'thread/resume')
  const turn = sent(second?.received ?? [], 'turn/start')
  const text = (turn.input as { text: string }[])[0]?.text ?? ''

  // The same conversation, with the file tools kept away again, and the
  // unlocked commands named in the message.
  assert.equal(resumed.threadId, first.conversation)
  assert.equal('dynamicTools' in resumed, false)
  assert.deepEqual(turn.environments, [])
  assert.ok(text.includes(JSON.stringify(edit)))
  assert.ok(text.includes(join(setup.plugin, 'skills', 'planning', 'set-idea-status', 'SKILL.md')))

  await setup.plan({ calls })
  assert.equal((await answer(2)).status, 200)
  const last = await setup.until(one => one.state !== 'working')

  assert.deepEqual(last.turns[2]?.steps.filter(step => step.kind === 'command').map(step => step.isRefused), calls.map(() => true))
  assert.equal((await setup.started()).length, 2)
})

test('read_file reads inside the project and the plugin only, and refuses links that lead out', async () => {
  const setup = await setUp({})
  const outside = join(setup.root, 'secret.txt')

  await setup.until(one => one.state !== 'working')
  // A junction on Windows, a link elsewhere: both lead out of the project. A
  // link to a file needs more rights on Windows, so it may not be made.
  await symlink(setup.root, join(setup.project, 'way-out'), 'junction')
  await symlink(outside, join(setup.project, 'secret-link.txt'), 'file').catch(() => undefined)

  const read = (path: string) => ({ tool: 'read_file', arguments: { path } })
  const reads = [
    read('notes.md'),
    read(join(setup.project, 'notes.md')),
    read(join(setup.plugin, 'skills', 'planning', 'check-idea', 'SKILL.md')),
    read(setup.project),
    read(outside),
    read('../secret.txt'),
    read(join('way-out', 'secret.txt')),
    read('secret-link.txt'),
    read(join(setup.plugin, '..', 'secret.txt')),
    { tool: 'read_file', arguments: { path: 7 } },
    { tool: 'shell', arguments: { command: 'cat secret.txt' } },
  ]

  await setup.plan({ calls: reads })
  const on = await setup.on.post('/_/api/projects/app/runs', { skill: 'check', idea: 42 })

  assert.equal(on.status, 200)
  const done = await setup.until(one => one.state !== 'working' && one.turns[0]?.steps.some(step => step.kind === 'tool') === true)
  const { evidence = [] } = done.turns[0]?.reply ?? {}

  assert.equal(evidence[0]?.text, 'ok: project notes')
  assert.equal(evidence[1]?.text, 'ok: project notes')
  assert.equal(evidence[2]?.text, 'ok: # check-idea\n')
  assert.match(evidence[3]?.text ?? '', /^ok: .*notes\.md/s)
  evidence.slice(4).forEach(({ text }, at) => assert.match(text, /^error: Refused/, JSON.stringify(reads[at + 4])))
  assert.doesNotMatch(evidence.map(one => one.text).join('\n'), /SECRET-CONTENT/)
  assert.deepEqual(done.turns[0]?.steps.filter(step => step.kind === 'tool').map(step => step.isRefused), reads.map((_, at) => at >= 4))
})

test('read_file refuses network paths, device names, streams and short names by their spelling, before looking anything up', async () => {
  const setup = await setUp({})

  await setup.until(one => one.state !== 'working')

  // Each with the reason it is refused for. A path that was looked up and
  // not found says "there is no" instead, so these were never looked up: a
  // network path looked up on Windows opens a connection to its host.
  const cases: [string, RegExp][] = [
    ['\\\\nonexistent.invalid\\x\\y', /network or device path/],
    ['//nonexistent.invalid/x/y', /network or device path/],
    ['\\/nonexistent.invalid\\x', /network or device path/],
    [`\\\\?\\${join(setup.project, 'notes.md')}`, /network or device path/],
    ['\\\\.\\pipe\\x', /network or device path/],
    ['\\\\?\\UNC\\nonexistent.invalid\\x', /network or device path/],
    ['CON', /names a device/],
    ['nul.txt', /names a device/],
    [join('sub', 'Com1.md'), /names a device/],
    ['lpt9', /names a device/],
    ['conout$', /names a device/],
    ['notes.md:hidden', /stream/],
    ['notes.md::$DATA', /stream/],
    [`${join(setup.project, 'notes.md')}:x`, /stream/],
    ['NOTES~1.MD', /short name/],
    ['notes.md.', /ends in a dot or a space/],
    ['notes.md ', /ends in a dot or a space/],
  ]

  await setup.plan({ calls: cases.map(([path]) => ({ tool: 'read_file', arguments: { path } })) })
  assert.equal((await setup.on.post('/_/api/projects/app/runs', { skill: 'check', idea: 42 })).status, 200)
  const done = await setup.until(one => one.state !== 'working' && one.turns[0]?.steps.some(step => step.kind === 'tool') === true)
  const { evidence = [] } = done.turns[0]?.reply ?? {}

  assert.equal(evidence.length, cases.length)
  cases.forEach(([path, why], at) => {
    assert.match(evidence[at]?.text ?? '', /^error: Refused/, path)
    assert.match(evidence[at]?.text ?? '', why, path)
  })
})

test('an approval request is refused and ends the turn; so does an item a Skill run never has', async () => {
  for (const [over, error] of [
    [{ request: { method: 'item/commandExecution/requestApproval', params: { command: 'rm -rf x', availableDecisions: ['accept', 'acceptForSession', 'decline'] } } }, /asked to approve/],
    [{ request: { method: 'item/fileChange/requestApproval', params: {} } }, /asked to approve/],
    [{ item: { type: 'commandExecution', id: 'c-1', command: 'whoami', status: 'inProgress' } }, /used commandExecution/],
    [{ item: { type: 'fileChange', id: 'f-1', changes: [], status: 'inProgress' } }, /used fileChange/],
  ] as const) {
    const setup = await setUp(over)
    const done = await setup.until(one => one.state !== 'working')
    const answers = (await setup.turns()).flatMap(one => one.received).filter(message => message.method === undefined && message.id !== undefined)

    assert.equal(done.state, 'failed', JSON.stringify(over))
    assert.equal(done.turns[0]?.error?.source, 'harness')
    assert.match(done.turns[0]?.error?.message ?? '', error)
    // Never an approval, for the session or for a rule.
    assert.doesNotMatch(JSON.stringify(answers), /accept/)
  }
})

test('any other request from Codex is refused, and the turn goes on', async () => {
  const setup = await setUp({ request: { method: 'currentTime/read', params: {} } })
  const done = await setup.until(one => one.state !== 'working')

  assert.equal(done.state, 'finished', JSON.stringify(done.turns[0]?.error))
  assert.match(done.turns[0]?.reply?.evidence.at(-1)?.text ?? '', /"error":\{"code":-32601,"message":"Refused/)
})

test("a model the account can't use fails with Codex's own words", async () => {
  const setup = await setUp({ model: 'no-such-model' }, { models: { codex: 'no-such-model' } })
  const done = await setup.until(one => one.state !== 'working')
  const [first] = await setup.turns()

  assert.equal(sent(first?.received ?? [], 'turn/start').model, 'no-such-model')
  assert.equal(done.state, 'failed')
  assert.deepEqual(done.turns[0]?.error, { source: 'harness', message: "The 'no-such-model' model is not supported when using Codex with a ChatGPT account." })
})

test('Stop ends Codex and what Codex started', async () => {
  const setup = await setUp({ isEndless: true })
  const started = await setup.until(one => one.conversation !== null)
  let pid = 0

  for (let tries = 0; pid === 0 && tries < 200; tries += 1) {
    pid = await setup.childPid().catch(() => 0)
    await wait(25)
  }

  assert.equal(isRunning(pid), true)
  assert.equal((await setup.on.post('/_/api/projects/app/ideas/42/run/stop', { id: started.id })).status, 200)
  await wait(200)
  assert.equal(isRunning(pid), false)
  assert.equal((await setup.until(() => true)).state, 'stopped')
  // Codex was asked to stop the turn first.
  assert.ok((await setup.turns())[0]?.received.some(message => message.method === 'turn/interrupt'))
})

// What Codex was told back about one call, if anything.
const answered = (received: NonNullable<Seen['message']>[], callId: number) => received.filter(message => message.method === undefined && message.id === callId)

test('Stop ends a listed command Codex asked for, with what that command started, and Codex gets no answer to it', async () => {
  const setup = await setUp({ calls: [] })

  await setup.until(one => one.state !== 'working')
  const pidsOf = await setup.hanging()

  await setup.plan({ calls: [run(['git', 'branch', '-vv'])] })
  assert.equal((await setup.on.post('/_/api/projects/app/runs', { skill: 'check', idea: 42 })).status, 200)
  const pids = await pidsOf()
  const working = await setup.until(one => one.state === 'working')

  assert.deepEqual(pids.map(isRunning), [true, true])
  assert.equal((await setup.on.post('/_/api/projects/app/ideas/42/run/stop', { id: working.id })).status, 200)
  assert.deepEqual(pids.map(isRunning), [false, false])
  assert.equal((await setup.until(one => one.state !== 'working')).state, 'stopped')
  assert.deepEqual(answered((await setup.turns()).at(-1)?.received ?? [], 0), [])
})

test('a turn that ends while a listed command runs ends the command too, and Codex gets no answer to it', async () => {
  const setup = await setUp({ calls: [] })

  await setup.until(one => one.state !== 'working')
  const pidsOf = await setup.hanging()

  // Codex goes on without waiting for the command, and does what ends the turn.
  await setup.plan({ calls: [{ ...run(['git', 'branch', '-vv']), isNotWaiting: true }], waitFor: `${setup.root}/hang.pids`, item: { type: 'commandExecution', id: 'c-1', command: 'whoami', status: 'inProgress' } })
  assert.equal((await setup.on.post('/_/api/projects/app/runs', { skill: 'check', idea: 42 })).status, 200)
  const pids = await pidsOf()
  const done = await setup.until(one => one.state !== 'working')

  assert.equal(done.state, 'failed')
  assert.match(done.turns[0]?.error?.message ?? '', /used commandExecution/)
  assert.deepEqual(pids.map(isRunning), [false, false])
  assert.deepEqual(answered((await setup.turns()).at(-1)?.received ?? [], 0), [])
})

test('what a message from Codex means for the turn, before anything is done with it', () => {
  const request = (method: string) => ({ id: 3, method, params: {} })
  const item = (method: string, type?: string) => ({ method, params: { item: type === undefined ? {} : { type } } })

  assert.deepEqual(vetMessage(request('item/tool/call')), { isToolCall: true })
  assert.deepEqual(vetMessage(request('currentTime/read')), { refuse: 'Refused: a Skill run answers no such request.' })

  for (const method of ['item/commandExecution/requestApproval', 'item/fileChange/requestApproval', 'item/permissions/requestApproval', 'applyPatchApproval', 'execCommandApproval']) {
    const { refuse, end } = vetMessage(request(method))

    assert.match(refuse ?? '', /approves nothing/, method)
    assert.match(end ?? '', /asked to approve/, method)
  }

  assert.match(vetMessage({ method: 'hook/started', params: {} }).end ?? '', /started a hook/)

  for (const type of ['userMessage', 'reasoning', 'agentMessage', 'dynamicToolCall', 'contextCompaction']) {
    assert.deepEqual(vetMessage(item('item/started', type)), {}, type)
    assert.deepEqual(vetMessage(item('item/completed', type)), {}, type)
  }

  for (const type of ['commandExecution', 'fileChange', 'mcpToolCall', 'webSearch', 'imageView', undefined]) {
    assert.match(vetMessage(item('item/started', type)).end ?? '', /which a Skill run doesn't allow/, String(type))
  }

  // Notifications that say nothing about what the turn may do.
  assert.deepEqual(vetMessage({ method: 'turn/completed', params: {} }), {})
  assert.deepEqual(vetMessage({ method: 'item/agentMessage/delta', params: {} }), {})
})

test('a turn counts the tokens of each of its model calls, as Codex reports them, cached input apart', async () => {
  const call = (inputTokens: number, cachedInputTokens: number, outputTokens: number, over: Record<string, unknown> = {}) => ({
    totalTokens: inputTokens + outputTokens,
    inputTokens,
    cachedInputTokens,
    outputTokens,
    reasoningOutputTokens: 1,
    ...over,
  })
  const setup = await setUp({ calls: [], usage: [call(1000, 800, 50), call(1200, 1100, 70), call(5, 0, 5, { turnId: 'another-turn' })] })
  const done = await setup.until(one => one.state !== 'working')

  assert.equal(done.state, 'finished', JSON.stringify(done.turns[0]?.error))
  // Codex's input counts its cached tokens too.
  assert.deepEqual(done.turns[0]?.tokens, { input: 300, output: 120, cacheRead: 1900 })
})

test('Codex gets attached images as image input, and reads attached documents with read_file, in the run\'s folder only', async () => {
  const asking = { message: 'Look?', evidence: [], isFinished: false, questions: [{ text: 'How should it look?', recommended: 'Like today', choices: [], change: null }] }
  const setup = await setUp({ calls: [], reply: asking })
  const first = await setup.until(one => one.state !== 'working')
  const attach = async (name: string, body: Buffer | string): Promise<Attachment> => {
    const answer = await fetch(`${setup.on.url}/_/api/projects/app/ideas/42/run/attachments/${first.id}`, {
      method: 'POST',
      headers: { cookie: `dev_skills_ui=${encodeURIComponent(TOKEN)}`, 'x-file-name': encodeURIComponent(name) },
      body: typeof body === 'string' ? body : new Uint8Array(body),
    })

    return ((await answer.json()) as { attachment: Attachment }).attachment
  }
  const image = await attach('mock.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  const notes = await attach('notes.md', '# Attached notes')

  // The fake keeps files in memory; Codex reads them from disk.
  for (const [path, text] of setup.on.files) {
    if (path.includes('/attachments/')) {
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, Buffer.from(text, 'latin1'))
    }
  }

  const folder = dirname([...setup.on.files.keys()].find(path => path.endsWith(notes.id)) ?? '')
  const elsewhere = join(setup.data, 'skill-runs', 'other.json')

  await writeFile(elsewhere, 'DATA-CONTENT')
  const read = (path: string) => ({ tool: 'read_file', arguments: { path } })

  await setup.plan({ calls: [read(join(folder, notes.id)), read(elsewhere)] })
  const answered = await setup.on.post('/_/api/projects/app/ideas/42/run/answer', { id: first.id, round: 1, answers: [{ kind: 'text', text: 'Like this', attachments: [image, notes] }] })

  assert.equal(answered.status, 200, await answered.clone().text())
  const done = await setup.until(one => one.state !== 'working')
  const [, second] = await setup.turns()
  const input = sent(second?.received ?? [], 'turn/start').input as { type: string; text?: string; path?: string }[]
  const { evidence = [] } = done.turns[1]?.reply ?? {}

  assert.deepEqual(input.slice(1), [{ type: 'localImage', path: join(folder, image.id) }])
  assert.ok(input[0]?.text?.includes(join(folder, notes.id)))
  assert.equal(evidence[0]?.text, 'ok: # Attached notes')
  assert.match(evidence[1]?.text ?? '', /^error: Refused: .* is outside the folders/)
})
