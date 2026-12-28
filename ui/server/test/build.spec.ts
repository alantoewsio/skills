// Build (ADR 0011): a Skill run that implements the Idea in a worktree of its
// own, with the harness's own tools, and asks the user, in the page, for each
// permission its harness would prompt for.

import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { realStreamer } from '../stream-program.ts'
import { projectFiles } from './fixture.ts'
import { fail, fake, registryWith, when } from './harness.ts'
import { install } from './real-programs.ts'
import type { Answer, Fake } from './harness.ts'
import { TICKETS_ROUND_1, TICKETS_SUMMARY } from './grilling-rounds.ts'
import { answers, idea, read, result, runOf, server, SETTINGS, settled, start, tell, use } from './run-driver.ts'
import type { RunsOverview, SkillRun } from '../types.ts'

const SPEC = idea({ body: 'Score: 3\nLinked: #65\n\nWork offline.' })
const WORKTREE = /^\/data\/worktrees\/[0-9a-f]{16}\/build-idea-42$/
const PR_URL = 'https://github.com/acme/app/pull/90'

const DONE = { message: 'Built, and pull request #90 is open.', evidence: [], isFinished: true, questions: [] }
const ASK = (id: string, tool = 'Bash', input: Record<string, unknown> = { command: 'npm test', description: 'Run the tests' }) => ({
  type: 'control_request',
  request_id: id,
  request: { subtype: 'can_use_tool', tool_name: tool, input, tool_use_id: `toolu_${id}` },
})

const permit = (on: Fake, body: unknown) => on.post('/_/api/projects/app/ideas/42/run/permit', body)
const overview = async (on: Fake) => (await (await on.get('/_/api/projects/app/runs')).json()) as RunsOverview
const argument = (argv: readonly string[], name: string) => argv[argv.indexOf(name) + 1] ?? ''

// What the harness was given on stdin: one user message, as stream-json.
const messageOf = (input: string) => JSON.parse(input.trim()) as { type: string; message: { role: string; content: string } }

// The run, once `isDone` holds.
const until = async (on: Fake, isDone: (run: SkillRun) => boolean): Promise<SkillRun> => {
  for (let tries = 0; tries < 400; tries += 1) {
    const run = await read(on)

    if (run !== null && isDone(run)) {
      return run
    }

    await new Promise(resolve => setTimeout(resolve, 25))
  }

  throw new Error('it never got there')
}

const endTurn = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: `talk-${on.programs.length}` }, result(reply))
  on.programs.at(-1)?.end()

  return settled(on)
}

test('Build it runs implement-spec-idea when the Idea links a spec, in a fresh conversation and a worktree of its own', async () => {
  const on = await server({ answers: [when(['gh', 'issue', 'view', '42'], SPEC)] })
  const run = await runOf(await start(on, { skill: 'build', idea: 42 }))
  const [program] = on.programs

  assert.equal(run.skill, 'build')
  assert.match(run.worktree?.path ?? '', WORKTREE)
  assert.equal(run.worktree?.branch, 'build/idea-42')
  // Made from the default branch, in the project; the project's own folder is never the run's.
  assert.ok(
    on.ran.some(({ argv, cwd }) => {
      const words = argv.map(word => word.replaceAll('\\', '/'))

      return cwd === '/repo/app' && String(words.slice(0, 3)) === 'git,worktree,add' && words.includes(run.worktree?.path ?? '') && words.includes('build/idea-42')
    }),
  )
  assert.equal(program?.cwd, run.worktree?.path)
  assert.deepEqual(messageOf(program?.input ?? '').message, { role: 'user', content: '/dev-skills:implement-spec-idea 42' })
  assert.ok(!(program?.argv ?? []).includes('--resume'))
})

test('Build it runs implement-idea when the Idea links no spec', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  assert.equal(messageOf(on.programs[0]?.input ?? '').message.content, '/dev-skills:implement-idea 42')
})

test("Build keeps the harness's own tools, its sandbox and the user's permission rules, and asks the page for every prompt", async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  const argv = on.programs[0]?.argv ?? []

  // None of what holds a reading run to our command tool.
  for (const held of ['--restricted', '--setting-sources', '--tools', '--allowedTools', '--strict-mcp-config', '--mcp-config', 'dontAsk']) {
    assert.ok(!argv.includes(held), `${held} is not given`)
  }

  assert.equal(argument(argv, '--permission-prompt-tool'), 'stdio')
  assert.equal(argument(argv, '--input-format'), 'stream-json')
  assert.equal(argument(argv, '--output-format'), 'stream-json')
  assert.match(argument(argv, '--append-system-prompt'), /worktree/)
})

test('a permission prompt shows as a question, and the answer goes back to the harness', async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'build', idea: 42 }))

  on.programs[0]?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, ASK('p1'))
  const asked = await until(on, one => (one.turns.at(-1)?.prompts ?? []).length === 1)
  const [prompt] = asked.turns.at(-1)?.prompts ?? []

  assert.equal(asked.state, 'working')
  // The command itself comes first; the agent's own words for it are kept apart.
  assert.deepEqual({ id: prompt?.id, tool: prompt?.tool, text: prompt?.text, said: prompt?.said, answer: prompt?.answer }, { id: 'p1', tool: 'Bash', text: 'npm test', said: 'Run the tests', answer: null })
  assert.deepEqual((await overview(on)).unfinished, [{ idea: 42, state: 'working', skill: 'build', round: 1, unanswered: 1 }])

  const allowed = await runOf(await permit(on, { id: run.id, prompt: 'p1', allow: true }))

  assert.equal(allowed.turns.at(-1)?.prompts?.[0]?.answer, 'allowed')
  assert.deepEqual(JSON.parse(on.programs[0]?.written.at(-1) ?? ''), {
    type: 'control_response',
    response: { subtype: 'success', request_id: 'p1', response: { behavior: 'allow', updatedInput: { command: 'npm test', description: 'Run the tests' } } },
  })
  // Answered once: a second answer finds nothing to answer.
  assert.equal((await permit(on, { id: run.id, prompt: 'p1', allow: false })).status, 409)
  assert.equal((await overview(on)).unfinished[0]?.unanswered, 0)

  on.programs[0]?.print(ASK('p2', 'Write', { file_path: 'src/offline.ts', content: 'x' }))
  await until(on, one => (one.turns.at(-1)?.prompts ?? []).length === 2)
  const denied = await runOf(await permit(on, { id: run.id, prompt: 'p2', allow: false }))
  const response = JSON.parse(on.programs[0]?.written.at(-1) ?? '') as { response: { response: { behavior: string; message: string } } }

  assert.equal(denied.turns.at(-1)?.prompts?.[1]?.text, 'src/offline.ts')
  // A write shows what it writes, not only where.
  assert.deepEqual(denied.turns.at(-1)?.prompts?.[1]?.edits, [{ path: 'src/offline.ts', before: '', after: 'x' }])
  assert.equal(response.response.response.behavior, 'deny')
  // A prompt is answered with plain allow or deny: no permission updates.
  assert.ok(on.programs[0]?.written.every(text => !text.includes('updatedPermissions')))
  assert.match(response.response.response.message, /denied/)
})

test('an Edit prompt shows each replacement as before and after, and a MultiEdit every one of them', async () => {
  const on = await server()

  await start(on, { skill: 'build', idea: 42 })
  on.programs[0]?.print(
    { type: 'system', subtype: 'init', session_id: 'talk-1' },
    ASK('p1', 'Edit', { file_path: 'src/a.ts', old_string: 'const a = 1', new_string: 'const a = 2' }),
    ASK('p2', 'MultiEdit', { file_path: 'src/b.ts', edits: [{ old_string: 'x', new_string: 'y' }, { old_string: 'p', new_string: 'q' }] }),
    ASK('p3', 'Bash', { command: 'rm -rf build' }),
  )
  const asked = await until(on, one => (one.turns.at(-1)?.prompts ?? []).length === 3)
  const [edit, multi, bash] = asked.turns.at(-1)?.prompts ?? []

  assert.deepEqual({ text: edit?.text, edits: edit?.edits }, { text: 'src/a.ts', edits: [{ path: 'src/a.ts', before: 'const a = 1', after: 'const a = 2' }] })
  assert.deepEqual(multi?.edits, [
    { path: 'src/b.ts', before: 'x', after: 'y' },
    { path: 'src/b.ts', before: 'p', after: 'q' },
  ])
  assert.deepEqual({ text: bash?.text, said: bash?.said, edits: bash?.edits }, { text: 'rm -rf build', said: undefined, edits: undefined })
})

test('a permission answer that is not a yes or a no, or names no prompt, is refused', async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'build', idea: 42 }))

  on.programs[0]?.print(ASK('p1'))
  await until(on, one => (one.turns.at(-1)?.prompts ?? []).length === 1)
  assert.equal((await permit(on, { id: run.id, prompt: 'p1', allow: 'yes' })).status, 400)
  assert.equal((await permit(on, { id: run.id, prompt: 'p1', allow: true, command: 'rm -rf /' })).status, 400)
  assert.equal((await permit(on, { id: run.id, prompt: 'p9', allow: true })).status, 409)
  assert.equal((await permit(on, { id: 'another', prompt: 'p1', allow: true })).status, 404)
  assert.deepEqual(on.programs[0]?.written, [])
})

test("the harness's input ends with its reply, so it ends too", async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  on.programs[0]?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(DONE))
  assert.equal(on.programs[0]?.isInputEnded, true)
})

test('starting Build finishes the groom run, and the two are consecutive runs of the chain', async () => {
  const on = await server()
  const groom = await runOf(await start(on, { skill: 'groom', idea: 42 }))

  await endTurn(on, TICKETS_ROUND_1)
  await runOf(await tell(on, 'answer', { id: groom.id, round: 1, answers: [{ kind: 'accepted' }, { kind: 'accepted' }, { kind: 'accepted' }] }))
  await endTurn(on, TICKETS_SUMMARY)
  const build = await runOf(await start(on, { skill: 'build', idea: 42 }))
  const found = (await (await on.get('/_/api/projects/app/ideas/42/run')).json()) as { run: SkillRun; earlier: SkillRun[] }

  assert.equal(found.run.id, build.id)
  assert.equal(build.conversation, null)
  assert.deepEqual(found.earlier.map(({ id, skill, state }) => ({ id, skill, state })), [{ id: groom.id, skill: 'groom', state: 'finished' }])
  assert.deepEqual((await overview(on)).unfinished.map(one => one.skill), ['build'])
})

test('opening the pull request moves the Idea to uat', async () => {
  const on = await server({
    answers: [
      when(['git', 'branch', '--show-current'], 'build/idea-42\n'),
      when(['gh', 'pr', 'list', '--head', 'build/idea-42'], JSON.stringify([{ number: 90, url: PR_URL }])),
    ],
  })

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  const done = await endTurn(on, DONE)

  assert.equal(done.state, 'finished')
  assert.deepEqual(done.pr, { number: 90, url: PR_URL })
  assert.ok(on.ran.some(({ argv }) => String(argv) === String(['gh', 'issue', 'edit', '42', '--remove-label', 'idea:development', '--add-label', 'idea:uat'])))
})

test('a Build that opened no pull request leaves the status alone, as does one whose skill already moved it', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  const done = await endTurn(on, DONE)

  assert.equal(done.pr ?? null, null)
  assert.ok(!on.ran.some(({ argv }) => argv[1] === 'issue' && argv[2] === 'edit'))

  const moved = await server({
    answers: [
      when(['gh', 'issue', 'view', '42'], idea({ labels: [{ name: 'idea' }, { name: 'idea:uat' }] })),
      when(['git', 'branch', '--show-current'], 'build/idea-42\n'),
      when(['gh', 'pr', 'list', '--head', 'build/idea-42'], JSON.stringify([{ number: 90, url: PR_URL }])),
    ],
  })

  await runOf(await start(moved, { skill: 'build', idea: 42 }))
  assert.deepEqual((await endTurn(moved, DONE)).pr, { number: 90, url: PR_URL })
  assert.ok(!moved.ran.some(({ argv }) => argv[1] === 'issue' && argv[2] === 'edit'))
})

test('on Codex, Build does not start, says why, and makes no worktree', async () => {
  const on = await server({
    files: { [SETTINGS]: JSON.stringify({ machine: { enabled: true, harness: 'codex' } }) },
    answers: [when(['codex', 'login', 'status'], { code: 0, stdout: '', stderr: 'Logged in using ChatGPT\n' })],
  })
  const answer = await start(on, { skill: 'build', idea: 42 })
  const problem = (await answer.json()) as { reason: string; error: string }

  assert.equal(answer.status, 409)
  assert.equal(problem.reason, 'not-ready')
  assert.match(problem.error, /Codex/)
  assert.equal(on.programs.length, 0)
  assert.ok(!on.ran.some(({ argv }) => argv[0] === 'git' && argv[1] === 'worktree'))
})

test('a worktree that cannot be made starts nothing', async () => {
  const on = await server({ answers: [when(['git', 'worktree', 'add'], { code: 128, stdout: '', stderr: 'fatal: invalid reference: origin/main' })] })
  const answer = await start(on, { skill: 'build', idea: 42 })

  assert.equal(answer.status, 409)
  assert.match(((await answer.json()) as { error: string }).error, /invalid reference/)
  assert.equal(on.programs.length, 0)
})

// GitHub has no default branch, so a worktree has nothing to start from.
const NO_BASE = [
  when(['git', 'worktree', 'add'], { code: 128, stdout: '', stderr: 'fatal: invalid reference: origin/main' }),
  when(['git', 'rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main'], fail('')),
]

const refusal = async (skill: 'groom' | 'build', ...answers: Answer[]) => {
  const on = await server({ answers: [...answers, ...NO_BASE] })
  const answer = await start(on, { skill, idea: 42 })

  assert.equal(answer.status, 409)
  assert.equal(on.programs.length, 0)

  return (await answer.json()) as { reason: string; error: string; folder: string; steps: { command: string | null }[] }
}
const commandsOf = (problem: { steps: { command: string | null }[] }) => problem.steps.map(step => step.command).filter(command => command !== null)

for (const skill of ['groom', 'build'] as const) {
  test(`${skill} in a project with no commits says to commit and push first, with the commands`, async () => {
    const problem = await refusal(skill, when(['git', 'rev-parse', '--verify', '--quiet', 'HEAD'], fail('')))

    assert.equal(problem.reason, 'no-base')
    assert.match(problem.error, /no commits yet/)
    assert.doesNotMatch(problem.error, /invalid reference/)
    assert.equal(problem.folder, '/repo/app')
    assert.deepEqual(commandsOf(problem), ['git add -A', 'git commit -m "First commit"', 'git push -u origin HEAD:main'])
  })
}

test('with commits that were never pushed, it says to push them', async () => {
  const problem = await refusal('groom')

  assert.match(problem.error, /GitHub has no main branch/)
  assert.deepEqual(commandsOf(problem), ['git push -u origin main'])
})

test("when GitHub can't be asked, it says so with git's reason, and not that the branch is missing", async () => {
  const problem = await refusal('groom', when(['git', 'ls-remote'], fail('fatal: Could not resolve host: github.com')))

  assert.match(problem.error, /couldn't be reached/)
  assert.match(problem.error, /Could not resolve host/)
})

test("a Build's worktree is used again by the next Build of the Idea", async () => {
  const on = await server()
  const first = await runOf(await start(on, { skill: 'build', idea: 42 }))

  await endTurn(on, DONE)
  on.files.set(`${first.worktree?.path}/.git`, 'gitdir: /repo/app/.git/worktrees/build-idea-42')
  const second = await runOf(await start(on, { skill: 'build', idea: 42 }))

  assert.equal(second.worktree?.path, first.worktree?.path)
  assert.equal(on.ran.filter(({ argv }) => argv[1] === 'worktree' && argv[2] === 'add').length, 1)
})

test('a Build that the server stopped during keeps its worktree and prompts, and its prompt can no longer be answered', async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'build', idea: 42 }))

  on.programs[0]?.print(ASK('p1'))
  await until(on, one => (one.turns.at(-1)?.prompts ?? []).length === 1)
  const next = await fake({ files: Object.fromEntries(on.files), answers: answers() })
  const found = await read(next)

  assert.equal(found?.state, 'interrupted')
  assert.deepEqual(found?.worktree, run.worktree)
  assert.equal(found?.turns[0]?.prompts?.[0]?.answer, null)
  assert.equal((await permit(next, { id: run.id, prompt: 'p1', allow: true })).status, 409)
  assert.deepEqual((await overview(next)).unfinished[0]?.unanswered, 0)
})

// Through the API, against a stand-in `claude` that speaks stream-json both
// ways, as Claude Code does with --permission-prompt-tool stdio.
test('with the stand-in Claude, a Build asks for each permission in the page and goes on with the answers', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dev-skills-ui-build-')))
  const bin = join(root, 'bin')
  const planFile = join(root, 'plan.json')
  const data = join(root, 'data').replaceAll('\\', '/')

  after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  await mkdir(bin)
  await copyFile(fileURLToPath(new URL('./stand-in-claude.cjs', import.meta.url)), join(bin, 'stand-in-claude.cjs'))
  await install(bin, 'claude', join(bin, 'stand-in-claude.cjs'))
  await writeFile(
    planFile,
    JSON.stringify({
      permissions: [
        { tool: 'Bash', input: { command: 'npm test', description: 'Run the tests' } },
        { tool: 'Bash', input: { command: 'git push origin build/idea-42' } },
      ],
      reply: DONE,
    }),
  )
  const on = await fake({
    stream: realStreamer,
    dataDir: data,
    env: { PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`, SystemRoot: process.env.SystemRoot ?? '', STAND_IN: planFile },
    files: { ...projectFiles({ [`${data}/skill-run-settings.json`]: JSON.stringify({ machine: { enabled: true, harness: 'claude' } }) }), [`${data}/ui-registry.json`]: registryWith({ slug: 'app', path: '/repo/app' }) },
    answers: answers([
      // Its worktree is a real folder, so the stand-in can start in it.
      when(['git', 'worktree', 'add'], argv => {
        mkdirSync(argv.find(word => word.includes('worktrees')) ?? '', { recursive: true })

        return ''
      }),
    ]),
  })
  const run = await runOf(await start(on, { skill: 'build', idea: 42 }))
  const first = await until(on, one => (one.turns[0]?.prompts ?? []).length === 1)

  assert.deepEqual({ text: first.turns[0]?.prompts?.[0]?.text, said: first.turns[0]?.prompts?.[0]?.said }, { text: 'npm test', said: 'Run the tests' })
  await runOf(await permit(on, { id: run.id, prompt: 'perm-0', allow: true }))
  const second = await until(on, one => (one.turns[0]?.prompts ?? []).length === 2)

  assert.equal(second.turns[0]?.prompts?.[1]?.text, 'git push origin build/idea-42')
  await runOf(await permit(on, { id: run.id, prompt: 'perm-1', allow: false }))
  const done = await until(on, one => one.state !== 'working')
  const seen = JSON.parse(await readFile(`${planFile}.seen`, 'utf8')) as { message: { message: { content: string } }; answers: { response: { response: { behavior: string } } }[]; cwd: string }

  assert.equal(done.state, 'finished', JSON.stringify(done.turns[0]?.error))
  assert.equal(done.turns[0]?.reply?.message, DONE.message)
  assert.equal(seen.message.message.content, '/dev-skills:implement-idea 42')
  assert.deepEqual(seen.answers.map(one => one.response.response.behavior), ['allow', 'deny'])
  assert.equal(seen.cwd.replaceAll('\\', '/').toLowerCase(), run.worktree?.path.toLowerCase())
})

// Ticket #106: a Permission mode saved while the stand-in waits at a prompt
// reaches it on stdin, as a control request, before the answer does.
test('with the stand-in Claude, a Permission mode saved mid-turn reaches it as a set-permission-mode control request', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dev-skills-ui-build-')))
  const bin = join(root, 'bin')
  const planFile = join(root, 'plan.json')
  const data = join(root, 'data').replaceAll('\\', '/')

  after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  await mkdir(bin)
  await copyFile(fileURLToPath(new URL('./stand-in-claude.cjs', import.meta.url)), join(bin, 'stand-in-claude.cjs'))
  await install(bin, 'claude', join(bin, 'stand-in-claude.cjs'))
  await writeFile(planFile, JSON.stringify({ permissions: [{ tool: 'Bash', input: { command: 'npm test' } }], reply: DONE }))
  const on = await fake({
    stream: realStreamer,
    dataDir: data,
    env: { PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`, SystemRoot: process.env.SystemRoot ?? '', STAND_IN: planFile },
    files: { ...projectFiles({ [`${data}/skill-run-settings.json`]: JSON.stringify({ machine: { enabled: true, harness: 'claude' } }) }), [`${data}/ui-registry.json`]: registryWith({ slug: 'app', path: '/repo/app' }) },
    answers: answers([
      when(['git', 'worktree', 'add'], argv => {
        mkdirSync(argv.find(word => word.includes('worktrees')) ?? '', { recursive: true })

        return ''
      }),
    ]),
  })
  const run = await runOf(await start(on, { skill: 'build', idea: 42 }))

  await until(on, one => (one.turns[0]?.prompts ?? []).length === 1)
  assert.equal((await on.post('/_/api/projects/app/settings', { scope: 'project', permissionModes: { claude: 'acceptEdits' } })).status, 200)
  await runOf(await permit(on, { id: run.id, prompt: 'perm-0', allow: true }))
  const done = await until(on, one => one.state !== 'working')
  const seen = JSON.parse(await readFile(`${planFile}.seen`, 'utf8')) as { requests: unknown[]; answers: { response: { response: { behavior: string } } }[] }

  assert.equal(done.state, 'finished', JSON.stringify(done.turns[0]?.error))
  assert.deepEqual(seen.requests, [{ subtype: 'set_permission_mode', mode: 'acceptEdits' }])
  assert.deepEqual(seen.answers.map(one => one.response.response.behavior), ['allow'])
})

// The dashboard's running agents (#83): the run's main agent plus each
// sub-agent it starts, from its Task (or Agent) tool call to that call's
// result.
const toolResult = (id: string) => ({ type: 'user', session_id: 'talk-1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'done' }] } })

test("a Build's sub-agents show as running from their Task call to its result, with their label", async () => {
  const on = await server()

  await start(on, { skill: 'build', idea: 42 })
  on.programs[0]?.print(
    { type: 'system', subtype: 'init', session_id: 'talk-1' },
    use('toolu_a', 'Task', { description: 'Write the offline tests', subagent_type: 'general-purpose', prompt: 'Write them.' }),
    use('toolu_b', 'Agent', { subagent_type: 'Explore', prompt: 'Find the store.' }),
    use('toolu_c', 'Bash', { command: 'npm test' }),
  )
  const started = await until(on, one => (one.turns.at(-1)?.agents ?? []).length === 2)

  assert.deepEqual(
    started.turns.at(-1)?.agents?.map(({ id, label, endedAt }) => ({ id, label, endedAt })),
    [
      { id: 'toolu_a', label: 'Write the offline tests', endedAt: null },
      { id: 'toolu_b', label: 'Explore', endedAt: null },
    ],
  )
  assert.ok(started.turns.at(-1)?.agents?.every(one => one.startedAt === '2026-12-17T12:00:00.000Z'))

  on.programs[0]?.print(toolResult('toolu_a'), toolResult('toolu_c'))
  const one = await until(on, run => (run.turns.at(-1)?.agents ?? []).filter(agent => agent.endedAt === null).length === 1)

  assert.equal(one.turns.at(-1)?.agents?.find(agent => agent.endedAt === null)?.id, 'toolu_b')

  // A turn that ends, ends its sub-agents with it.
  on.programs[0]?.print(result(DONE))
  on.programs[0]?.end()
  const done = await settled(on)

  assert.ok(done.turns.at(-1)?.agents?.every(agent => agent.endedAt !== null))
})

test("a Build's tokens count under the Build stage", async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  on.programs[0]?.print(
    { type: 'system', subtype: 'init', session_id: 'talk-1' },
    result(DONE, { modelUsage: { 'claude-haiku-5-5': { inputTokens: 120, outputTokens: 30, cacheReadInputTokens: 900, cacheCreationInputTokens: 0, webSearchRequests: 0, costUSD: 0.01, contextWindow: 200000 } } }),
  )
  on.programs[0]?.end()
  await settled(on)
  const { tokens } = (await (await on.get('/_/api/projects/app/ideas/42/run')).json()) as { tokens: Record<string, { input: number; output: number; cacheRead: number }> }

  assert.deepEqual(tokens.build, { input: 120, output: 30, cacheRead: 900 })
  assert.deepEqual(tokens.rounds, { input: 0, output: 0, cacheRead: 0 })
})

// The dashboard's lines (#83): the worktree against its base, uncommitted
// edits and new files included. Two lines of three in the first hunk replace
// two: they count as changed, the third as added.
const DIFF = [
  'diff --git a/src/a.ts b/src/a.ts',
  'index 1111111..2222222 100644',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -3,2 +3,3 @@ export const a = 1',
  '-old one',
  '-old two',
  '+new one',
  '+new two',
  '+new three',
  'diff --git a/README.md b/README.md',
  '--- a/README.md',
  '+++ b/README.md',
  '@@ -10,0 +11,2 @@',
  '+--- not a header',
  '+@@ nor this',
  '@@ -20 +21,0 @@',
  '-gone',
  'diff --git a/logo.png b/logo.png',
  'Binary files a/logo.png and b/logo.png differ',
  '',
].join('\n')

const linesOf = (run: SkillRun | null) => {
  const { added, removed, changed, files } = run?.lines ?? {}

  return { added, removed, changed, files }
}

test("a working Build's lines count its worktree against the base, uncommitted edits and new files included, refreshed every few seconds", async () => {
  let diff = DIFF
  const on = await server({
    answers: [
      when(['git', 'merge-base'], 'abc123\n'),
      when(['git', 'diff'], () => diff),
      when(['git', 'ls-files', '--others'], 'src/new.ts\0'),
    ],
  })
  const run = await runOf(await start(on, { skill: 'build', idea: 42 }))

  on.files.set(`${run.worktree?.path}/src/new.ts`, 'one\ntwo\nthree')
  assert.deepEqual(linesOf(await read(on)), { added: 6, removed: 1, changed: 2, files: 4 })
  const counted = on.ran.find(({ argv }) => argv[0] === 'git' && argv[1] === 'diff')

  assert.equal(counted?.cwd, run.worktree?.path)
  // Against the base, the working tree included: no second commit is named.
  assert.ok(counted?.argv.includes('abc123'))
  assert.ok(!counted?.argv.some(word => word.includes('..')))

  // Read again at once, the count stands; a few seconds on, it is taken anew.
  diff = ''
  assert.deepEqual(linesOf(await read(on)), { added: 6, removed: 1, changed: 2, files: 4 })
  on.pass(0.1)
  assert.deepEqual(linesOf(await read(on)), { added: 3, removed: 0, changed: 0, files: 1 })
})

test('the lines stay on the finished Build, counted when its turn ended', async () => {
  let diff = ''
  const on = await server({ answers: [when(['git', 'diff'], () => diff), when(['git', 'ls-files', '--others'], '')] })

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  diff = DIFF
  const done = await endTurn(on, DONE)

  assert.equal(done.state, 'finished')
  assert.deepEqual(linesOf(done), { added: 3, removed: 1, changed: 2, files: 3 })
  diff = ''
  on.pass(5)
  assert.deepEqual(linesOf(await read(on)), { added: 3, removed: 1, changed: 2, files: 3 })
})

// The main checkout's permission rules (#105): its `.claude` settings may be
// gitignored or local, and so missing from the worktree. Only the rules
// reach the Build turn, on its command line; the worktree's `.claude` is left alone.
const settingsOf = (argv: readonly string[]) => (argv.includes('--settings') ? (JSON.parse(argument(argv, '--settings')) as unknown) : null)

test("a Build turn gets the allow, deny and ask rules of the main checkout's settings and settings.local, and nothing else of them", async () => {
  const on = await server({
    files: {
      '/repo/app/.claude/settings.json': JSON.stringify({
        permissions: { allow: ['Bash(npm test:*)'], deny: ['Bash(git push --force:*)'], ask: ['Bash(git push:*)'], defaultMode: 'plan' },
        hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo hi' }] }] },
        enabledMcpServers: ['db'],
        env: { SECRET: 'x' },
      }),
      '/repo/app/.claude/settings.local.json': JSON.stringify({ permissions: { allow: ['Bash(npm test:*)', 'Bash(npm run build)'], deny: ['Read(.env)'] }, mcpServers: { db: {} } }),
    },
  })

  await runOf(await start(on, { skill: 'build', idea: 42 }))

  assert.deepEqual(settingsOf(on.programs[0]?.argv ?? []), {
    permissions: { allow: ['Bash(npm test:*)', 'Bash(npm run build)'], deny: ['Bash(git push --force:*)', 'Read(.env)'], ask: ['Bash(git push:*)'] },
  })
  assert.ok(![...on.files.keys()].some(path => path.includes('/worktrees/') && path.includes('/.claude/')), "nothing is written into the worktree's .claude")
})

test('a main checkout with no settings, unreadable ones or no rules in them starts the Build turn as before', async () => {
  for (const files of [{} as Record<string, string>, { '/repo/app/.claude/settings.json': '{ not json', '/repo/app/.claude/settings.local.json': JSON.stringify({ hooks: {} }) }]) {
    const on = await server({ files })
    const run = await runOf(await start(on, { skill: 'build', idea: 42 }))

    assert.equal(run.state, 'working')
    assert.ok(!(on.programs[0]?.argv ?? []).includes('--settings'))
  }
})

test("a reading run gets none of the main checkout's rules", async () => {
  const on = await server({ files: { '/repo/app/.claude/settings.local.json': JSON.stringify({ permissions: { allow: ['Bash(npm test:*)'] } }) } })

  await runOf(await start(on, { skill: 'check', idea: 42 }))
  assert.ok(!(on.programs[0]?.argv ?? []).includes('--settings'))
})

test("with the stand-in Claude, the main checkout's local rules reach the Build turn and its deny rules hold there", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dev-skills-ui-build-')))
  const bin = join(root, 'bin')
  const planFile = join(root, 'plan.json')
  const data = join(root, 'data').replaceAll('\\', '/')

  after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  await mkdir(bin)
  await copyFile(fileURLToPath(new URL('./stand-in-claude.cjs', import.meta.url)), join(bin, 'stand-in-claude.cjs'))
  await install(bin, 'claude', join(bin, 'stand-in-claude.cjs'))
  await writeFile(
    planFile,
    JSON.stringify({
      permissions: [
        { tool: 'Bash', input: { command: 'git push --force origin main' } },
        { tool: 'Bash', input: { command: 'npm test' } },
      ],
      reply: DONE,
    }),
  )
  const on = await fake({
    stream: realStreamer,
    dataDir: data,
    env: { PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`, SystemRoot: process.env.SystemRoot ?? '', STAND_IN: planFile },
    files: {
      ...projectFiles({ [`${data}/skill-run-settings.json`]: JSON.stringify({ machine: { enabled: true, harness: 'claude' } }) }),
      [`${data}/ui-registry.json`]: registryWith({ slug: 'app', path: '/repo/app' }),
      // Gitignored, so no worktree has it.
      '/repo/app/.claude/settings.local.json': JSON.stringify({ permissions: { allow: ['Bash(npm run build)'], deny: ['Bash(git push --force:*)'], ask: ['Bash(npm test)'] }, hooks: { Stop: [] } }),
    },
    answers: answers([
      when(['git', 'worktree', 'add'], argv => {
        mkdirSync(argv.find(word => word.includes('worktrees')) ?? '', { recursive: true })

        return ''
      }),
    ]),
  })
  const run = await runOf(await start(on, { skill: 'build', idea: 42 }))
  const first = await until(on, one => (one.turns[0]?.prompts ?? []).length === 1)

  // The forced push was refused unasked: the only prompt is the tests.
  assert.equal(first.turns[0]?.prompts?.[0]?.text, 'npm test')
  await runOf(await permit(on, { id: run.id, prompt: 'perm-1', allow: true }))
  const done = await until(on, one => one.state !== 'working')
  const seen = JSON.parse(await readFile(`${planFile}.seen`, 'utf8')) as { args: string[]; denied: string[] }

  assert.equal(done.state, 'finished', JSON.stringify(done.turns[0]?.error))
  assert.deepEqual(seen.denied, ['git push --force origin main'])
  assert.deepEqual(JSON.parse(argument(seen.args, '--settings')), {
    permissions: { allow: ['Bash(npm run build)'], deny: ['Bash(git push --force:*)'], ask: ['Bash(npm test)'] },
  })
})
