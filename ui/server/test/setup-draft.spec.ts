// The Setup run's draft and Approve (#97): the skill's "show a draft, let
// them edit, then write" step. A draft holds file writes (each a path and its
// full new contents) and commands, word for word, from a fixed allowed set;
// each file is shown against the file as it is now. Approve writes exactly
// the drafted files in the project's own folder, uncommitted, and gives the
// next turn exactly the drafted commands. Anything else is refused.

import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { test } from 'node:test'

import { fake, PLUGIN } from './harness.ts'
import type { Fake } from './harness.ts'
import { answers, ON, readable, result, runOf, start, use } from './run-driver.ts'
import { projectFiles, TRACKER_DOC } from './fixture.ts'
import type { Command } from '../commands.ts'
import type { SkillRun } from '../types.ts'

const SETUP_RUN = '/_/api/projects/app/project/setup/run'
const SKILL_FILE = `${PLUGIN}/skills/engineering/setup-dev-skills/SKILL.md`

const server = (files: Record<string, string> = {}) => fake({ files: projectFiles({ ...ON, [SKILL_FILE]: '# setup-dev-skills', ...files }), answers: answers() })
const restart = async (on: Fake) => {
  await on.close()

  return fake({ files: Object.fromEntries(on.files), answers: answers() })
}
const open = async (on: Fake) => ((await (await on.get(SETUP_RUN)).json()) as { run: SkillRun | null }).run
const tellSetup = (on: Fake, verb: string, body: unknown) => on.post(`${SETUP_RUN}/${verb}`, body)

const settledSetup = async (on: Fake): Promise<SkillRun> => {
  for (let tries = 0; tries < 200; tries += 1) {
    const run = await open(on)

    if (run !== null && run.state !== 'working') {
      return run
    }

    await wait(5)
  }

  throw new Error('the run never settled')
}

const endTurn = async (on: Fake, reply: unknown, ...lines: unknown[]) => {
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, ...lines, result(reply))
  on.programs.at(-1)?.end()

  return settledSetup(on)
}

const commandsOf = (argv: string[] = []): Command[] => JSON.parse(readable(argv).tool?.args[4] ?? '') as Command[]
const RUN_TOOL = 'mcp__dev-skills__run'
const ran = (id: string, argv: string[]) => use(id, RUN_TOOL, { argv })
const printed = (id: string, text: string, isError = false) => ({
  type: 'user',
  session_id: 'talk-1',
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }], is_error: isError }] },
})

const OLD_CLAUDE = '# App\n\nSome notes.\n'
const NEW_CLAUDE = '# App\n\nSome notes.\n\n## Agent skills\n\nSee docs/agents/.\n'
const TRIAGE = '# Triage labels\n\n- needs-triage\n'
const DRAFT = {
  files: [
    { path: 'CLAUDE.md', contents: NEW_CLAUDE },
    { path: 'docs/agents/triage-labels.md', contents: TRIAGE },
  ],
  commands: [
    ['gh', 'label', 'create', 'needs-triage'],
    ['gh', 'label', 'create', 'idea:new'],
  ],
}
const drafted = (draft: unknown = DRAFT) => ({ info: 'Here is what I would write.', isFinished: false, questions: [], draft })
const ROUND = {
  info: '',
  isFinished: false,
  questions: [{ id: 'Q1', title: 'Issue tracker', text: 'Where are issues tracked?', recommended: 'GitHub', choices: [], change: null }],
  draft: null,
}

// A Setup run at its draft: started, and its first reply the draft.
const atDraft = async (files: Record<string, string> = { '/repo/app/CLAUDE.md': OLD_CLAUDE }, draft: unknown = DRAFT) => {
  const on = await server(files)

  await runOf(await start(on, { skill: 'setup' }))

  return { on, run: await endTurn(on, drafted(draft)) }
}

test('a setup draft is shown with each file against the file as it is now, a new one against nothing, and its commands', async () => {
  const { on, run } = await atDraft()

  assert.equal(run.state, 'waiting')
  assert.deepEqual(run.turns[0]?.reply?.setupDraft, {
    files: [
      { path: 'CLAUDE.md', contents: NEW_CLAUDE, before: OLD_CLAUDE },
      { path: 'docs/agents/triage-labels.md', contents: TRIAGE, before: null },
    ],
    commands: DRAFT.commands,
  })
  const argv = on.programs[0]?.argv ?? []
  const schema = JSON.parse(argv[argv.indexOf('--json-schema') + 1] ?? '') as { required: string[] }

  assert.ok(schema.required.includes('draft'))
  // Nothing is written before Approve.
  assert.equal(on.files.get('/repo/app/CLAUDE.md'), OLD_CLAUDE)
  assert.equal(on.files.has('/repo/app/docs/agents/triage-labels.md'), false)
})

test('every path and command the skill writes may be in a draft', async () => {
  const { run } = await atDraft(
    {},
    {
      files: [
        { path: 'docs/agents/issue-tracker.md', contents: TRACKER_DOC },
        { path: 'docs/agents/domain.md', contents: '# Domain\n' },
        { path: 'docs/agents/triage-labels.md', contents: TRIAGE },
        { path: 'AGENTS.md', contents: '# Agents\n' },
        { path: '.github/workflows/release.yml', contents: 'on: push\n' },
        { path: '.github/scripts/sync-shipped.mjs', contents: '// sync\n' },
      ],
      commands: [
        ['git', 'init'],
        ['git', 'remote', 'add', 'origin', 'https://github.com/acme/app.git'],
        ['git', 'mv', 'CONTEXT.md', 'GLOSSARY.md'],
        ['git', 'mv', 'CONTEXT-MAP.md', 'GLOSSARY-MAP.md'],
        ['gh', 'label', 'create', 'idea:has-spec'],
        ['glab', 'label', 'create', '--name', 'needs-triage'],
      ],
    },
  )

  assert.equal(run.state, 'waiting', run.turns[0]?.error?.message)
  assert.equal(run.turns[0]?.reply?.setupDraft?.files.length, 6)
})

test('a draft holding a path or command outside the allowed set is refused before it is shown', async () => {
  const file = (path: string) => ({ files: [{ path, contents: 'x\n' }], commands: [] })
  const command = (...argv: string[]) => ({ files: [], commands: [argv] })

  for (const [draft, why] of [
    [file('src/index.ts'), /src\/index\.ts/],
    [file('docs/agents/../../etc/passwd'), /may not write/],
    [file('.github/workflows/../../CLAUDE.md'), /may not write/],
    [file('/repo/app/CLAUDE.md'), /may not write/],
    [file('sub/CLAUDE.md'), /may not write/],
    [{ files: [{ path: 'CLAUDE.md', contents: 'a' }, { path: 'CLAUDE.md', contents: 'b' }], commands: [] }, /twice/],
    [command('git', 'commit', '-m', 'setup'), /git commit -m setup/],
    [command('git', 'checkout', '-b', 'setup'), /may not run/],
    [command('gh', 'label', 'delete', 'bug'), /may not run/],
    [command('gh', 'label', 'create', '--force', 'bug'), /may not run/],
    [command('gh', 'api', 'repos/acme/app/labels'), /may not run/],
    [command('git', 'remote', 'add', 'upstream', 'https://github.com/acme/app'), /may not run/],
    [command('git', 'remote', 'add', 'origin', '--mirror=push'), /may not run/],
    [command('git', 'mv', 'README.md', 'GLOSSARY.md'), /may not run/],
    [command('git', 'mv', 'CONTEXT.md', 'GLOSSARY-MAP.md'), /may not run/],
  ] as const) {
    const { run } = await atDraft({}, draft)

    assert.equal(run.state, 'failed', JSON.stringify(draft))
    assert.match(run.turns[0]?.error?.message ?? '', /The agent's reply can't be used/)
    assert.match(run.turns[0]?.error?.message ?? '', why)
    assert.equal(run.turns[0]?.reply, null)
  }
})

test('a draft is given in place of a Round, never with questions', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'setup' }))
  const both = await endTurn(on, { ...ROUND, draft: DRAFT })

  assert.equal(both.state, 'failed')
  assert.match(both.turns[0]?.error?.message ?? '', /draft and questions/)
})

test('Approve writes exactly the drafted files in the project folder and gives the next turn exactly the drafted commands, committing nothing', async () => {
  const { on, run } = await atDraft()
  const before = on.ran.length
  const approved = await runOf(await tellSetup(on, 'setup-writes', { id: run.id, round: 1, isBillingAccepted: false }))

  assert.equal(approved.state, 'working')
  assert.equal(approved.turns.at(-1)?.step, 'setup-writes')
  // Written by the server, as the draft showed them, before the turn.
  assert.equal(on.files.get('/repo/app/CLAUDE.md'), NEW_CLAUDE)
  assert.equal(on.files.get('/repo/app/docs/agents/triage-labels.md'), TRIAGE)
  const program = on.programs[1]

  assert.equal(program?.cwd, '/repo/app')
  const commands = commandsOf(program?.argv)
  const reading = commandsOf(on.programs[0]?.argv)

  assert.deepEqual(commands, [...reading, ...DRAFT.commands])
  assert.match(program?.input ?? '', /approves the setup draft/)
  assert.match(program?.input ?? '', /\["gh","label","create","needs-triage"\]/)
  assert.match(program?.input ?? '', /CLAUDE\.md: written/)
  // No commit, branch, worktree or pull request: nothing ran but what the turn runs itself.
  assert.ok(on.ran.slice(before).every(({ argv }) => !['commit', 'checkout', 'branch', 'worktree', 'push', 'add'].includes(argv[1] ?? '') && argv[1] !== 'pr'))

  assert.equal((await endTurn(on, { info: 'Setup is done.', isFinished: true, questions: [], draft: null })).state, 'finished')
})

test('each write’s outcome is kept on the run: files written, commands run or failed with their error, and any other write refused and reported', async () => {
  const { on, run } = await atDraft()

  await runOf(await tellSetup(on, 'setup-writes', { id: run.id, round: 1, isBillingAccepted: false }))
  const done = await endTurn(
    on,
    { info: 'Created one label; the other was refused.', isFinished: true, questions: [], draft: null },
    ran('t1', ['gh', 'label', 'create', 'needs-triage']),
    printed('t1', '✓ Label "needs-triage" created'),
    ran('t2', ['gh', 'label', 'create', 'idea:new']),
    printed('t2', 'HTTP 403: Resource not accessible by integration\n(exit code 1)', true),
    ran('t3', ['git', 'commit', '-am', 'setup']),
    printed('t3', 'Refused', true),
  )
  const turn = done.turns.at(-1)

  assert.deepEqual(turn?.setupWrites, [
    { kind: 'file', path: 'CLAUDE.md', error: null },
    { kind: 'file', path: 'docs/agents/triage-labels.md', error: null },
    { kind: 'command', argv: ['gh', 'label', 'create', 'needs-triage'], isRun: true, output: '✓ Label "needs-triage" created', error: null },
    { kind: 'command', argv: ['gh', 'label', 'create', 'idea:new'], isRun: true, output: 'HTTP 403: Resource not accessible by integration\n(exit code 1)', error: 'HTTP 403: Resource not accessible by integration\n(exit code 1)' },
    { kind: 'refused', text: 'git commit -am setup' },
  ])
  assert.equal(turn?.steps.find(step => step.id === 't3')?.isRefused, true)
  assert.deepEqual(turn?.steps.find(step => step.id === 't2')?.output, { text: 'HTTP 403: Resource not accessible by integration\n(exit code 1)', isError: true })
  // A restart reads it all back.
  const next = await restart(on)

  assert.deepEqual(await open(next), done)
})

test('a drafted command the turn never ran is kept as not run', async () => {
  const { on, run } = await atDraft()

  await runOf(await tellSetup(on, 'setup-writes', { id: run.id, round: 1, isBillingAccepted: false }))
  const done = await endTurn(on, { info: 'Stopped early.', isFinished: true, questions: [], draft: null })

  assert.deepEqual(
    done.turns.at(-1)?.setupWrites?.filter(write => write.kind === 'command'),
    DRAFT.commands.map(argv => ({ kind: 'command', argv, isRun: false, output: null, error: null })),
  )
})

test('a Side chat revision replaces the whole draft, and the old draft can no longer be approved', async () => {
  const { on, run } = await atDraft()
  const revised = { files: [{ path: 'CLAUDE.md', contents: `${NEW_CLAUDE}More.\n` }], commands: [] }

  await runOf(await tellSetup(on, 'reply', { id: run.id, round: 1, text: 'No labels, please.', answers: [] }))
  const again = await endTurn(on, drafted(revised))

  assert.equal(again.state, 'waiting')
  assert.deepEqual(again.turns.at(-1)?.reply?.setupDraft?.commands, [])
  // Approve of the draft that was on screen before is stale.
  assert.equal((await tellSetup(on, 'setup-writes', { id: run.id, round: 1, isBillingAccepted: false })).status, 409)
  assert.equal(on.files.get('/repo/app/CLAUDE.md'), OLD_CLAUDE)

  await runOf(await tellSetup(on, 'setup-writes', { id: run.id, round: 2, isBillingAccepted: false }))
  assert.equal(on.files.get('/repo/app/CLAUDE.md'), `${NEW_CLAUDE}More.\n`)
  assert.equal(on.files.has('/repo/app/docs/agents/triage-labels.md'), false)
  assert.deepEqual(commandsOf(on.programs.at(-1)?.argv), commandsOf(on.programs[0]?.argv))
})

test('Approve needs a draft, at the Round on screen, and works once', async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'setup' }))

  await endTurn(on, ROUND)
  assert.equal((await tellSetup(on, 'setup-writes', { id: run.id, round: 1, isBillingAccepted: false })).status, 409)

  const { on: other, run: waiting } = await atDraft()

  await runOf(await tellSetup(other, 'setup-writes', { id: waiting.id, round: 1, isBillingAccepted: false }))
  await endTurn(other, { info: 'Done, one more question.', isFinished: false, questions: ROUND.questions, draft: null })
  assert.equal((await tellSetup(other, 'setup-writes', { id: waiting.id, round: 2, isBillingAccepted: false })).status, 409)
  assert.equal(other.programs.length, 2)
})

test('a file in the folder with CRLF line endings keeps them, and its diff is shown against its text', async () => {
  const { on, run } = await atDraft({ '/repo/app/CLAUDE.md': OLD_CLAUDE.replaceAll('\n', '\r\n') })

  assert.equal(run.turns[0]?.reply?.setupDraft?.files[0]?.before, OLD_CLAUDE)
  await runOf(await tellSetup(on, 'setup-writes', { id: run.id, round: 1, isBillingAccepted: false }))
  assert.equal(on.files.get('/repo/app/CLAUDE.md'), NEW_CLAUDE.replaceAll('\n', '\r\n'))
})

test('Approve refuses, writing nothing, when a drafted file has changed since the draft was shown', async () => {
  for (const [path, now] of [
    ['/repo/app/CLAUDE.md', '# App\n\nEdited by hand.\n'],
    ['/repo/app/docs/agents/triage-labels.md', '# Made meanwhile\n'],
  ] as const) {
    const { on, run } = await atDraft()

    on.files.set(path, now)
    const refused = await tellSetup(on, 'setup-writes', { id: run.id, round: 1, isBillingAccepted: false })

    assert.equal(refused.status, 409)
    const { error } = (await refused.json()) as { error: string }

    assert.match(error, new RegExp(path.replace('/repo/app/', '').replaceAll('.', '\\.')))
    assert.match(error, /changed since the draft was shown/)
    assert.match(error, /revised draft/)
    // Nothing is written, and no turn starts.
    assert.equal(on.files.get('/repo/app/CLAUDE.md'), path.endsWith('CLAUDE.md') ? now : OLD_CLAUDE)
    assert.equal(on.files.get('/repo/app/docs/agents/triage-labels.md'), path.endsWith('CLAUDE.md') ? undefined : now)
    assert.equal(on.programs.length, 1)
    assert.equal((await open(on))?.state, 'waiting')
  }
})

test('a file that only gained CRLF line endings since the draft still counts as unchanged', async () => {
  const { on, run } = await atDraft()

  on.files.set('/repo/app/CLAUDE.md', OLD_CLAUDE.replaceAll('\n', '\r\n'))
  assert.equal((await tellSetup(on, 'setup-writes', { id: run.id, round: 1, isBillingAccepted: false })).status, 200)
  assert.equal(on.files.get('/repo/app/CLAUDE.md'), NEW_CLAUDE.replaceAll('\n', '\r\n'))
})
