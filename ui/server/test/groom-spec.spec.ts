// The Spec stage of a groom run: Write the spec runs /to-spec-idea as the
// next turn of the grooming conversation, its reply is the spec draft the
// user reviews, revised through the Side chat, and Approve gives one turn the
// exact commands that publish that draft, move the Idea to has-spec and link
// it. Then the server commits the grooming's accepted glossary and ADR edits
// on groom/idea-<n>, opens the pull request and merges it, never forcing; a
// merge that can't happen leaves the spec published and offers Retry merge.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isAllowed } from '../commands.ts'
import { DATA, fail, fake, when } from './harness.ts'
import type { Fake } from './harness.ts'
import { TICKETS_SUMMARY } from './grilling-rounds.ts'
import { MODEL, MODEL_FILE } from './architecture-model.ts'
import { answers, idea, read, result, runOf, server, settled, start, tell, unlocked } from './run-driver.ts'
import type { SkillRun } from '../types.ts'

const YES = { kind: 'accepted' }
const GLOSSARY = '# Glossary\n\n**Idea**: a thing to build.\n'
const TERM = { path: 'GLOSSARY.md', before: '**Idea**: a thing to build.\n', after: '**Idea**: a thing to build, ranked by score.\n' }

const endTurn = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(reply))
  on.programs.at(-1)?.end()

  return settled(on)
}

const SPEC = { title: 'Offline mode', body: '## Problem Statement\n\nWork <offline>.\n\n## Solution\n\nA local store.' }
const DRAFT = { info: 'The spec, from the grooming.', isFinished: false, summary: null, questions: [], tickets: null, spec: SPEC }
const PUBLISHED = { info: 'Published #90 and moved #42 to has-spec.', isFinished: false, summary: null, questions: [], tickets: null, spec: null }

const GROOMING = idea({ labels: [{ name: 'idea' }, { name: 'idea:grooming' }], body: 'Score: 3\nLinked: none\n\nWork <offline>.' })
const HAS_SPEC = idea({ labels: [{ name: 'idea' }, { name: 'idea:has-spec' }], body: 'Score: 3\nLinked: #90\n\nWork <offline>.' })

const PR_URL = 'https://github.com/acme/app/pull/77'
const mergeable = (over: Record<string, unknown> = {}) => JSON.stringify({ state: 'OPEN', mergeable: 'MERGEABLE', statusCheckRollup: [], ...over })

// The pull request's side of GitHub, as a test sets it.
const github = (over: { view?: string; merge?: ReturnType<typeof fail> | string } = {}) => [
  when(['git', 'status', '--porcelain'], ' M GLOSSARY.md\n'),
  when(['gh', 'pr', 'create'], `${PR_URL}\n`),
  when(['gh', 'pr', 'view', '77'], over.view ?? mergeable()),
  when(['gh', 'pr', 'merge', '77'], over.merge ?? ''),
]

const verb = (on: Fake, name: string, body: unknown) => on.post(`/_/api/projects/app/ideas/42/run/${name}`, body)

// Groomed to its shared understanding, the glossary edit accepted unless
// `isEdited` is false.
const understood = async ({ isEdited = true, more = github() }: { isEdited?: boolean; more?: ReturnType<typeof when>[] } = {}) => {
  const on = await server({ answers: [when(['gh', 'issue', 'view', '42'], GROOMING), ...more] })
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))
  const worktree = on.programs[0]?.cwd ?? ''

  on.files.set(`${worktree}/GLOSSARY.md`, GLOSSARY)
  await endTurn(on, { info: '', isFinished: false, summary: null, questions: [{ id: 'Q1', title: 'Rank', text: 'Ranked?', recommended: 'Yes', choices: [], change: isEdited ? TERM : null }] })
  await runOf(await tell(on, 'answer', { id: run.id, round: 1, answers: [YES] }))

  return { on, worktree, summed: await endTurn(on, TICKETS_SUMMARY) }
}

const drafted = async (options: Parameters<typeof understood>[0] = {}) => {
  const { on, worktree, summed } = await understood(options)

  await runOf(await verb(on, 'spec', { id: summed.id, round: summed.turns.length }))

  return { on, worktree, draft: await endTurn(on, DRAFT) }
}

// Approved, and the agent's turn that published the spec ended with GitHub
// showing the Idea at has-spec.
const published = async (options: Parameters<typeof understood>[0] = {}) => {
  const { on, worktree, draft } = await drafted(options)

  await runOf(await verb(on, 'create-spec', { id: draft.id, round: draft.turns.length }))
  on.answers.unshift(when(['gh', 'issue', 'view', '42'], HAS_SPEC))

  return { on, worktree, done: await endTurn(on, PUBLISHED) }
}

const ranIn = (on: Fake, cwd: string, ...prefix: string[]) => on.ran.filter(one => one.cwd === cwd && prefix.every((word, at) => one.argv[at] === word))

test('Write the spec runs /to-spec-idea in the grooming conversation, and can write nothing', async () => {
  const { on, summed } = await understood()
  const working = await runOf(await verb(on, 'spec', { id: summed.id, round: summed.turns.length }))
  const program = on.programs.at(-1)
  const argv = program?.argv ?? []

  assert.equal(working.id, summed.id)
  assert.equal(working.state, 'working')
  assert.equal(working.turns.at(-1)?.stage, 'spec')
  assert.equal(program?.input, '/dev-skills:to-spec-idea 42')
  assert.equal(argv[argv.indexOf('--resume') + 1], 'talk-1')
  assert.deepEqual(unlocked(argv).commands, [])
  assert.match(argv[argv.indexOf('--append-system-prompt') + 1] ?? '', /spec/)
})

test('Write the spec with architecture visuals on runs /to-spec-idea-visual, and says so on its turn', async () => {
  const { on, worktree, summed } = await understood()

  // A current Architecture Model: nothing to map first (groom-map.spec.ts).
  on.files.set(`${worktree}/${MODEL_FILE}`, JSON.stringify(MODEL))
  const working = await runOf(await verb(on, 'spec', { id: summed.id, round: summed.turns.length, isVisual: true }))

  assert.equal(on.programs.at(-1)?.input, '/dev-skills:to-spec-idea-visual 42')
  assert.equal(working.turns.at(-1)?.isVisual, true)
})

test('architecture visuals off runs the plain /to-spec-idea, and a flag that is not a yes or a no is refused', async () => {
  const { on, summed } = await understood()

  assert.equal((await verb(on, 'spec', { id: summed.id, round: summed.turns.length, isVisual: 'yes' })).status, 400)
  const working = await runOf(await verb(on, 'spec', { id: summed.id, round: summed.turns.length, isVisual: false }))

  assert.equal(on.programs.at(-1)?.input, '/dev-skills:to-spec-idea 42')
  assert.equal(working.turns.at(-1)?.isVisual ?? false, false)
})

test('Break into tickets after a spec follows the spec: visual after a visual spec, plain after a plain one', async () => {
  for (const isVisual of [true, false]) {
    const { on, worktree, summed } = await understood()

    on.files.set(`${worktree}/${MODEL_FILE}`, JSON.stringify(MODEL))

    await runOf(await verb(on, 'spec', { id: summed.id, round: summed.turns.length, isVisual }))
    const draft = await endTurn(on, DRAFT)

    // The switch's own value is ignored once a spec has run.
    await runOf(await verb(on, 'tickets', { id: draft.id, round: draft.turns.length, isVisual: !isVisual }))
    assert.equal(on.programs.at(-1)?.input, isVisual ? '/dev-skills:to-tickets-idea-visual 42' : '/dev-skills:to-tickets-idea 42')
  }
})

test('the spec draft arrives for review, the run waiting, nothing published', async () => {
  const { on, draft } = await drafted()

  assert.equal(draft.state, 'waiting')
  assert.deepEqual(draft.turns.at(-1)?.reply?.spec, SPEC)
  assert.ok(!on.ran.some(({ argv }) => argv[0] === 'gh' && argv[2] === 'create'))
})

test('a draft with no title or no body, or one that still asks something, fails', async () => {
  const bad = [
    { ...DRAFT, spec: { title: '', body: 'x' } },
    { ...DRAFT, spec: { title: 'x', body: ' ' } },
    { ...DRAFT, questions: [{ id: 'Q9', title: 'x', text: 'x?', recommended: 'x', choices: [], change: null }] },
  ]

  for (const reply of bad) {
    const { on, summed } = await understood()

    await runOf(await verb(on, 'spec', { id: summed.id, round: summed.turns.length }))
    const failed = await endTurn(on, reply)

    assert.equal(failed.state, 'failed', JSON.stringify(reply))
    assert.equal(failed.turns.at(-1)?.error?.source, 'reply')
  }
})

test('the draft is revised through the Side chat', async () => {
  const { on, draft } = await drafted()

  await runOf(await tell(on, 'reply', { id: draft.id, round: draft.turns.length, text: 'Add a Further Notes section.', answers: [] }))
  const revised = await endTurn(on, { ...DRAFT, spec: { ...SPEC, body: `${SPEC.body}\n\n## Further Notes\n\nNone.` } })

  assert.equal(revised.state, 'waiting')
  assert.match(revised.turns.at(-1)?.reply?.spec?.body ?? '', /Further Notes/)
})

test('Approve gives one turn the exact commands that publish the draft, move the Idea to has-spec and link the spec', async () => {
  const { on, draft } = await drafted()
  const working = await runOf(await verb(on, 'create-spec', { id: draft.id, round: draft.turns.length }))
  const program = on.programs.at(-1)
  const { commands, allowed } = unlocked(program?.argv)
  const file = [...on.files.keys()].find(path => path.endsWith('/idea-42-spec.md')) ?? ''
  const shown = (command: string[]) => command.map(word => word.replaceAll('<lt>', '<'))

  assert.equal(working.turns.at(-1)?.change?.to, 'has-spec')
  assert.equal(working.turns.at(-1)?.stage, 'spec')
  assert.ok(file.startsWith(DATA))
  assert.equal(on.files.get(file), SPEC.body)
  assert.deepEqual(commands.map(shown), [
    ['gh', 'issue', 'create', '--title', 'Offline mode', '--body-file', file, '--label', 'ready-for-agent'],
    ['gh', 'issue', 'create', '--title', 'Offline mode', '--body-file', file],
    ['gh', 'label', 'list', '--search', 'idea'],
    ['gh', 'issue', 'edit', '42', '--remove-label', 'idea:grooming', '--add-label', 'idea:has-spec'],
    ['gh', 'issue', 'edit', '42', '--title', 'Offline mode', '--body', 'Score: 3\nLinked: #<n>\n\nWork <offline>.'],
  ])
  assert.ok(isAllowed(commands, ['gh', 'issue', 'edit', '42', '--title', 'Offline mode', '--body', 'Score: 3\nLinked: #90\n\nWork <offline>.']))
  assert.ok(!isAllowed(commands, ['gh', 'issue', 'create', '--title', 'Offline mode', '--body-file', '/etc/passwd']))
  assert.match(allowed ?? '', /Skill\(dev-skills:set-idea-status\)/)
  assert.match(program?.input ?? '', /approves the spec/)
})

test('once the spec is published the server commits the accepted edits on groom/idea-<n>, opens the pull request and merges it', async () => {
  const { on, worktree, done } = await published()
  const turn = done.turns.at(-1)

  assert.equal(done.state, 'waiting')
  assert.equal(turn?.written?.isAsAccepted, true)
  assert.deepEqual(ranIn(on, worktree, 'git', 'add').map(one => one.argv), [['git', 'add', '--', 'GLOSSARY.md']])
  assert.equal(ranIn(on, worktree, 'git', 'commit').length, 1)
  assert.deepEqual(ranIn(on, worktree, 'git', 'push').map(one => one.argv), [['git', 'push', '-u', 'origin', 'groom/idea-42']])
  const created = ranIn(on, worktree, 'gh', 'pr', 'create')[0]?.argv ?? []

  assert.equal(created[created.indexOf('--head') + 1], 'groom/idea-42')
  assert.match(created[created.indexOf('--body') + 1] ?? '', /#42/)
  const merged = ranIn(on, worktree, 'gh', 'pr', 'merge').map(one => one.argv)

  assert.equal(merged.length, 1)
  assert.ok(!merged[0]?.includes('--admin') && !merged[0]?.includes('--auto'))
  assert.deepEqual(turn?.docs, { files: ['GLOSSARY.md'], pr: { number: 77, url: PR_URL }, isMerged: true, error: null })
})

test('a merge that cannot happen leaves the spec published, names the reason, and never forces', async () => {
  const { on, worktree, done } = await published({ more: github({ merge: fail('GraphQL: Base branch policy prohibits the merge') }) })
  const docs = done.turns.at(-1)?.docs

  assert.equal(done.state, 'waiting')
  assert.equal(done.turns.at(-1)?.written?.isAsAccepted, true)
  assert.equal(docs?.isMerged, false)
  assert.deepEqual(docs?.pr, { number: 77, url: PR_URL })
  assert.match(docs?.error ?? '', /policy prohibits/)
  assert.ok(!on.ran.some(({ argv }) => argv.includes('--admin')))
  assert.equal(ranIn(on, worktree, 'gh', 'pr', 'merge').length, 1)
})

test('failing checks or a conflict stop the merge before it is tried', async () => {
  const views = [
    [mergeable({ statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' }] }), /checks failed/],
    [mergeable({ statusCheckRollup: [{ name: 'test', status: 'IN_PROGRESS', conclusion: '' }] }), /still running/],
    [mergeable({ mergeable: 'CONFLICTING' }), /conflict/],
  ] as const

  for (const [view, reason] of views) {
    const { on, worktree, done } = await published({ more: github({ view }) })
    const docs = done.turns.at(-1)?.docs

    assert.equal(docs?.isMerged, false)
    assert.match(docs?.error ?? '', reason)
    assert.equal(ranIn(on, worktree, 'gh', 'pr', 'merge').length, 0)
  }
})

test('Retry merge tries the same pull request again, and nothing else', async () => {
  const { on, worktree, done } = await published({ more: github({ merge: fail('Pull request is not mergeable') }) })

  on.answers.unshift(when(['gh', 'pr', 'merge', '77'], ''))
  const retried = await runOf(await verb(on, 'merge-docs', { id: done.id, round: done.turns.length }))

  assert.deepEqual(retried.turns.at(-1)?.docs, { files: ['GLOSSARY.md'], pr: { number: 77, url: PR_URL }, isMerged: true, error: null })
  assert.equal(ranIn(on, worktree, 'gh', 'pr', 'create').length, 1)
  assert.equal(ranIn(on, worktree, 'gh', 'pr', 'merge').length, 2)
  // No agent turn: the spec is published once.
  assert.equal(retried.turns.length, done.turns.length)
  assert.equal(retried.state, 'waiting')
})

test('Retry merge needs a pull request that did not merge', async () => {
  const { on, done } = await published()

  assert.equal((await verb(on, 'merge-docs', { id: done.id, round: done.turns.length })).status, 409)
})

test('a grooming with no accepted edit publishes the spec and opens no pull request', async () => {
  const { on, done } = await published({ isEdited: false })

  assert.equal(done.turns.at(-1)?.docs ?? null, null)
  assert.ok(!on.ran.some(({ argv }) => (argv[0] === 'git' && (argv[1] === 'commit' || argv[1] === 'push')) || (argv[0] === 'gh' && argv[1] === 'pr')))
})

test('a spec that was not published opens no pull request', async () => {
  const { on, draft } = await drafted()

  await runOf(await verb(on, 'create-spec', { id: draft.id, round: draft.turns.length }))
  // GitHub still says grooming: the agent's turn did not publish.
  const done = await endTurn(on, { ...PUBLISHED, info: 'gh failed.' })

  assert.equal(done.turns.at(-1)?.written?.isAsAccepted, false)
  assert.equal(done.turns.at(-1)?.docs ?? null, null)
  assert.ok(!on.ran.some(({ argv }) => argv[0] === 'gh' && argv[1] === 'pr'))
})

test('Approve needs a draft, at the Round named', async () => {
  const { on, summed } = await understood()

  assert.equal((await verb(on, 'create-spec', { id: summed.id, round: summed.turns.length })).status, 409)
  assert.equal((await verb(on, 'spec', { id: summed.id, round: summed.turns.length - 1 })).status, 409)
})

test('a restarted server shows the same draft, and the pull request as it was left', async () => {
  const { on, done } = await published({ more: github({ merge: fail('protected branch') }) })
  const next = await fake({ files: Object.fromEntries(on.files), answers: answers() })
  const resumed = (await read(next)) as SkillRun

  assert.equal(resumed.state, 'waiting')
  assert.deepEqual(resumed.turns.at(-1)?.docs, done.turns.at(-1)?.docs)
  assert.deepEqual(resumed.turns.findLast(turn => turn.reply?.spec != null)?.reply?.spec, SPEC)
})
