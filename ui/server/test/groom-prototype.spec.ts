// The Prototype stage of a groom run: Prototype on the Shared understanding
// runs /prototype as the next turn of the grooming conversation, with no
// shell and no file tools that write. Its reply carries self-contained pages
// that the server writes under .scratch/prototypes/idea-<n>/ in the groom
// worktree and serves read-only, sandboxed. Changes are asked for in the Side
// chat. Starting Write the spec approves every page not rejected there: the
// server commits them to prototype/idea-<n>, pushes it, and the spec turn is
// told to link each one. Nothing here reaches GitHub: the runner is a fake.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fail, fake, when } from './harness.ts'
import type { Fake } from './harness.ts'
import { TICKETS_SUMMARY } from './grilling-rounds.ts'
import { answers, idea, read, result, runOf, server, settled, start, tell, unlocked } from './run-driver.ts'
import type { SkillRun } from '../types.ts'

const GROOMING = idea({ labels: [{ name: 'idea' }, { name: 'idea:grooming' }], body: 'Score: 3\nLinked: none\n\nWork <offline>.' })

const PAGE = '<!doctype html><title>Board</title><script>document.title = "live"</script><p>Board</p>'
const LIST = '<!doctype html><p>List</p>'
const BUILT = {
  info: 'Two takes on the board.',
  isFinished: false,
  summary: null,
  questions: [],
  tickets: null,
  spec: null,
  prototypes: [
    { name: 'board', title: 'Board view', html: PAGE, isRejected: false },
    { name: 'list', title: 'List view', html: LIST, isRejected: false },
  ],
}
const FOLDER = '.scratch/prototypes/idea-42'

const endTurn = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(reply))
  on.programs.at(-1)?.end()

  return settled(on)
}

const verb = (on: Fake, name: string, body: unknown) => on.post(`/_/api/projects/app/ideas/42/run/${name}`, body)
const page = (on: Fake, name: string) => on.get(`/_/api/projects/app/ideas/42/run/prototypes/${name}`)

// git as the groom worktree answers it: HEAD, the tree and the commit the
// plumbing makes, and no prototype branch yet unless `branch` names its tip.
const git = (over: { branch?: string; push?: ReturnType<typeof fail> } = {}) => [
  when(['git', 'rev-parse', '--verify', '--quiet', 'refs/heads/prototype/idea-42'], over.branch === undefined ? fail('') : `${over.branch}\n`),
  when(['git', 'rev-parse', 'HEAD'], 'head000\n'),
  when(['git', 'write-tree'], 'tree111\n'),
  when(['git', 'rev-parse', `${over.branch ?? 'head000'}^{tree}`], 'tree000\n'),
  when(['git', 'commit-tree'], 'proto222\n'),
  ...(over.push === undefined ? [] : [when(['git', 'push'], over.push)]),
]

const understood = async (more = git()) => {
  const on = await server({ answers: [when(['gh', 'issue', 'view', '42'], GROOMING), ...more] })
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))
  const worktree = on.programs[0]?.cwd ?? ''

  await endTurn(on, { info: '', isFinished: false, summary: null, questions: [{ id: 'Q1', title: 'Rank', text: 'Ranked?', recommended: 'Yes', choices: [], change: null }] })
  await runOf(await tell(on, 'answer', { id: run.id, round: 1, answers: [{ kind: 'accepted' }] }))

  return { on, worktree, summed: await endTurn(on, TICKETS_SUMMARY) }
}

const built = async (more = git()) => {
  const { on, worktree, summed } = await understood(more)

  await runOf(await verb(on, 'prototype', { id: summed.id, round: summed.turns.length }))

  return { on, worktree, done: await endTurn(on, BUILT) }
}

const ranIn = (on: Fake, cwd: string, ...prefix: string[]) => on.ran.filter(one => one.cwd === cwd && prefix.every((word, at) => one.argv[at] === word))

test('Prototype runs /prototype in the grooming conversation, with no shell and nothing that writes', async () => {
  const { on, summed } = await understood()
  const working = await runOf(await verb(on, 'prototype', { id: summed.id, round: summed.turns.length }))
  const program = on.programs.at(-1)
  const argv = program?.argv ?? []
  const { commands, tools, allowed } = unlocked(argv)

  assert.equal(working.id, summed.id)
  assert.equal(working.turns.at(-1)?.step, 'prototype')
  assert.equal(working.turns.at(-1)?.stage, 'prototype')
  assert.match(program?.input ?? '', /^\/dev-skills:prototype /)
  assert.match(program?.input ?? '', /#42/)
  assert.equal(argv[argv.indexOf('--resume') + 1], 'talk-1')
  assert.deepEqual(commands, [])
  assert.doesNotMatch(`${tools} ${allowed}`, /\bBash\b|\bWrite\b|\bEdit\b/)
  assert.match(argv[argv.indexOf('--append-system-prompt') + 1] ?? '', /prototypes/)
})

test('the pages are written under .scratch/prototypes/idea-<n>/ in the groom worktree, and the run waits', async () => {
  const { on, worktree, done } = await built()
  const turn = done.turns.at(-1)

  assert.equal(done.state, 'waiting')
  assert.equal(on.files.get(`${worktree}/${FOLDER}/board.html`), PAGE)
  assert.equal(on.files.get(`${worktree}/${FOLDER}/list.html`), LIST)
  assert.deepEqual(turn?.pages, [
    { name: 'board', title: 'Board view', path: `${FOLDER}/board.html`, isRejected: false, isWritten: true, error: null },
    { name: 'list', title: 'List view', path: `${FOLDER}/list.html`, isRejected: false, isWritten: true, error: null },
  ])
  // The page's text is in the worktree, not in the saved run.
  assert.equal(JSON.stringify(done).includes('document.title'), false)
  // Nothing is committed or pushed until the spec starts.
  assert.ok(!on.ran.some(({ argv }) => argv[0] === 'git' && ['commit-tree', 'push', 'commit'].includes(argv[1] ?? '')))
})

test('a page with a bad name, or a new page without its HTML, fails the reply', async () => {
  const bad = [
    { ...BUILT, prototypes: [{ name: '../escape', title: 'x', html: PAGE, isRejected: false }] },
    { ...BUILT, prototypes: [{ name: 'Board View', title: 'x', html: PAGE, isRejected: false }] },
    { ...BUILT, prototypes: [{ name: 'fresh', title: 'x', html: '', isRejected: false }] },
    { ...BUILT, questions: [{ id: 'Q9', title: 'x', text: 'x?', recommended: 'x', choices: [], change: null }] },
  ]

  for (const reply of bad) {
    const { on, worktree, summed } = await understood()

    await runOf(await verb(on, 'prototype', { id: summed.id, round: summed.turns.length }))
    const failed = await endTurn(on, reply)

    assert.equal(failed.state, 'failed', JSON.stringify(reply.prototypes))
    assert.equal(failed.turns.at(-1)?.error?.source, 'reply')
    assert.ok(![...on.files.keys()].some(path => path.startsWith(`${worktree}/.scratch`) || path.includes('escape')))
  }
})

test('the UI server serves a page read-only, in a sandbox that runs scripts in an opaque origin and reaches nothing', async () => {
  const { on } = await built()
  const shown = await page(on, 'board')
  const policy = shown.headers.get('content-security-policy') ?? ''

  assert.equal(shown.status, 200)
  assert.match(shown.headers.get('content-type') ?? '', /^text\/html/)
  assert.equal(await shown.text(), PAGE)
  assert.match(policy, /(^|;)\s*sandbox allow-scripts\s*(;|$)/)
  assert.doesNotMatch(policy, /allow-same-origin|allow-top-navigation|allow-forms|allow-popups/)
  assert.match(policy, /default-src 'none'/)
  assert.match(policy, /connect-src 'none'/)
  assert.equal(shown.headers.get('x-content-type-options'), 'nosniff')

  for (const method of ['POST', 'PUT', 'DELETE']) {
    const tried = await fetch(`${on.url}/_/api/projects/app/ideas/42/run/prototypes/board`, {
      method,
      headers: { cookie: `dev_skills_ui=test-token-0123456789abcdef`, 'content-type': 'application/json' },
      body: JSON.stringify({ html: 'changed' }),
    })

    assert.equal(tried.status, 405, method)
  }

  assert.equal(await (await page(on, 'board')).text(), PAGE)
})

test('only a page of the run is served, never another file', async () => {
  const { on, worktree } = await built()

  on.files.set(`${worktree}/GLOSSARY.md`, 'secret')
  on.files.set(`${worktree}/${FOLDER}/notes.html`, 'not a page of the run')

  for (const name of ['..%2F..%2FGLOSSARY.md', 'notes', 'missing', 'board.html']) {
    assert.equal((await page(on, name)).status, 404, name)
  }

  assert.equal((await fetch(`${on.url}/_/api/projects/app/ideas/42/run/prototypes/board`)).status, 401)
})

test('changes asked for in the Side chat rewrite the page, and a page rejected there is marked so', async () => {
  const { on, worktree, done } = await built()

  await runOf(await tell(on, 'reply', { id: done.id, round: done.turns.length, text: 'Make the board denser, and drop the list.', answers: [] }))
  const revised = await endTurn(on, {
    ...BUILT,
    info: 'Denser board; list dropped.',
    prototypes: [
      { name: 'board', title: 'Board view', html: '<p>Denser</p>', isRejected: false },
      { name: 'list', title: 'List view', html: '', isRejected: true },
    ],
  })

  assert.equal(revised.state, 'waiting')
  assert.equal(on.files.get(`${worktree}/${FOLDER}/board.html`), '<p>Denser</p>')
  assert.equal(on.files.get(`${worktree}/${FOLDER}/list.html`), LIST)
  assert.deepEqual(
    revised.turns.at(-1)?.pages?.map(({ name, isRejected, isWritten }) => ({ name, isRejected, isWritten })),
    [
      { name: 'board', isRejected: false, isWritten: true },
      { name: 'list', isRejected: true, isWritten: false },
    ],
  )
  assert.match(on.programs.at(-1)?.input ?? '', /drop the list/)
})

test('Write the spec commits every page not rejected to prototype/idea-<n>, pushes it, and tells the spec turn to link each', async () => {
  const { on, worktree, done } = await built()

  await runOf(await tell(on, 'reply', { id: done.id, round: done.turns.length, text: 'Reject the list.', answers: [] }))
  const rejected = await endTurn(on, { ...BUILT, prototypes: [{ name: 'list', title: 'List view', html: '', isRejected: true }] })
  const specced = await runOf(await verb(on, 'spec', { id: rejected.id, round: rejected.turns.length }))
  const turn = specced.turns.at(-1)
  const plumbing = ranIn(on, worktree, 'git')
  const index = plumbing.find(one => one.argv[1] === 'read-tree')?.env?.GIT_INDEX_FILE

  assert.ok(index !== undefined && !index.startsWith(worktree))
  assert.deepEqual(ranIn(on, worktree, 'git', 'read-tree').map(one => one.argv), [['git', 'read-tree', 'head000']])
  assert.deepEqual(ranIn(on, worktree, 'git', 'add').map(one => one.argv), [['git', 'add', '-f', '--', `${FOLDER}/board.html`]])
  assert.ok(ranIn(on, worktree, 'git', 'add').every(one => one.env?.GIT_INDEX_FILE === index))
  assert.deepEqual(ranIn(on, worktree, 'git', 'commit-tree').map(one => one.argv.slice(0, 5)), [['git', 'commit-tree', 'tree111', '-p', 'head000']])
  assert.deepEqual(ranIn(on, worktree, 'git', 'update-ref').map(one => one.argv), [['git', 'update-ref', 'refs/heads/prototype/idea-42', 'proto222']])
  assert.deepEqual(ranIn(on, worktree, 'git', 'push').map(one => one.argv), [['git', 'push', 'origin', 'refs/heads/prototype/idea-42:refs/heads/prototype/idea-42']])
  // The groom branch and its working tree are left alone: no checkout, no commit there, no pull request.
  assert.ok(!on.ran.some(({ argv }) => (argv[0] === 'git' && ['checkout', 'switch', 'commit', 'stash'].includes(argv[1] ?? '')) || (argv[0] === 'gh' && argv[1] === 'pr')))

  const url = 'https://github.com/acme/app/blob/prototype/idea-42/.scratch/prototypes/idea-42/board.html'

  assert.deepEqual(turn?.kept, { branch: 'prototype/idea-42', pages: [{ name: 'board', title: 'Board view', url }], commit: 'proto222', error: null })
  assert.match(on.programs.at(-1)?.input ?? '', /^\/dev-skills:to-spec-idea 42/)
  assert.ok((on.programs.at(-1)?.input ?? '').includes(url))
  assert.doesNotMatch(on.programs.at(-1)?.input ?? '', /list\.html/)
})

test('a prototype branch already there gets one more commit on its tip, and an unchanged one none', async () => {
  const { on, worktree, done } = await built(git({ branch: 'old333' }))

  await runOf(await verb(on, 'spec', { id: done.id, round: done.turns.length }))

  assert.deepEqual(ranIn(on, worktree, 'git', 'read-tree').map(one => one.argv), [['git', 'read-tree', 'old333']])
  assert.deepEqual(ranIn(on, worktree, 'git', 'commit-tree').map(one => one.argv.slice(0, 5)), [['git', 'commit-tree', 'tree111', '-p', 'old333']])

  const same = await built([when(['git', 'rev-parse', 'old333^{tree}'], 'tree111\n'), ...git({ branch: 'old333' })])

  await runOf(await verb(same.on, 'spec', { id: same.done.id, round: same.done.turns.length }))
  assert.equal(ranIn(same.on, same.worktree, 'git', 'commit-tree').length, 0)
  assert.equal((await read(same.on))?.turns.at(-1)?.kept?.commit, 'old333')
})

test('a push that fails still starts the spec, says why, and links nothing', async () => {
  const { on, done } = await built(git({ push: fail('remote: Permission denied') }))
  const specced = await runOf(await verb(on, 'spec', { id: done.id, round: done.turns.length }))
  const kept = specced.turns.at(-1)?.kept

  assert.equal(specced.state, 'working')
  assert.match(kept?.error ?? '', /Permission denied/)
  assert.equal(on.programs.at(-1)?.input, '/dev-skills:to-spec-idea 42')
})

test('a grooming with no prototype keeps nothing', async () => {
  const { on, summed } = await understood()

  await runOf(await verb(on, 'spec', { id: summed.id, round: summed.turns.length }))
  assert.equal((await read(on))?.turns.at(-1)?.kept ?? null, null)
  assert.ok(!on.ran.some(({ argv }) => argv[0] === 'git' && argv[1] === 'push'))
})

test('a restarted server still serves the pages and shows what was kept', async () => {
  const { on, done } = await built()

  await runOf(await verb(on, 'spec', { id: done.id, round: done.turns.length }))
  const before = (await read(on)) as SkillRun
  const next = await fake({ files: Object.fromEntries(on.files), answers: answers() })
  const resumed = (await read(next)) as SkillRun

  assert.deepEqual(resumed.turns.at(-1)?.kept, before.turns.at(-1)?.kept)
  assert.deepEqual(resumed.turns.find(turn => turn.pages !== undefined)?.pages, done.turns.at(-1)?.pages)
  assert.equal(await (await page(next, 'board')).text(), PAGE)
})
