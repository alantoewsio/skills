// What a groom run may write, and how: clicking Groom is the yes to moving
// the Idea to `grooming`, and each glossary or ADR edit is a change in the
// Round that the server writes to the run's worktree on `groom/idea-<n>` when
// the user accepts it. Nothing the agent reads or writes in text is a yes.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fake, when } from './harness.ts'
import type { Fake } from './harness.ts'
import { answers, idea, read, result, runOf, server, settled, start, tell, unlocked } from './run-driver.ts'
import type { SkillRun } from '../types.ts'

const NEW = idea({ labels: [{ name: 'idea' }, { name: 'idea:new' }] })
const GROOMING = idea({ labels: [{ name: 'idea' }, { name: 'idea:grooming' }] })
const LABELS = ['gh', 'label', 'list', '--search', 'idea']
const YES = { kind: 'accepted' }
const typed = (text: string) => ({ kind: 'text', text })

const GLOSSARY = '# Glossary\n\n**Idea**: a thing to build.\n'

const ask = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `About ${id}`, text: `${id}?`, recommended: 'Yes', choices: [], change: null, ...over })
const edit = (path: string, before: string, after: string) => ({ path, before, after })

const endTurn = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(reply))
  on.programs.at(-1)?.end()

  return settled(on)
}

// A groom run of #42 as GitHub has it now, its worktree holding `files`.
const groomed = async (issue = GROOMING, files: Record<string, string> = { 'GLOSSARY.md': GLOSSARY }) => {
  const on = await server({ answers: [when(['gh', 'issue', 'view', '42'], issue)] })
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))
  const worktree = on.programs[0]?.cwd ?? ''

  for (const [path, text] of Object.entries(files)) {
    on.files.set(`${worktree}/${path}`, text)
  }

  return { on, run, worktree }
}

const send = (on: Fake, run: SkillRun, answers: unknown[]) => tell(on, 'answer', { id: run.id, round: run.turns.length, answers })

test('clicking Groom on a new Idea is the yes to moving it to grooming, through set-idea-status', async () => {
  const { on, run } = await groomed(NEW)

  assert.deepEqual(run.turns[0]?.change, { kind: 'idea-status', idea: 42, from: 'new', to: 'grooming' })
  assert.deepEqual(unlocked(on.programs[0]?.argv), {
    commands: [LABELS, ['gh', 'issue', 'edit', '42', '--remove-label', 'idea:new', '--add-label', 'idea:grooming']],
    tools: 'Read,Glob,Grep,Skill',
    allowed: 'mcp__dev-skills__run,Skill(dev-skills:grilling),Skill(dev-skills:domain-modeling),Skill(dev-skills:set-idea-status)',
  })

  // What GitHub says afterwards is what the user is told.
  on.answers.unshift(when(['gh', 'issue', 'view', '42'], GROOMING))
  const waiting = await endTurn(on, { info: '', isFinished: false, questions: [ask('Q1')] })

  assert.equal(waiting.turns[0]?.written?.isAsAccepted, true)
})

test('an Idea already being groomed, or past grooming, gets no status write', async () => {
  for (const status of ['grooming', 'has-spec', 'development']) {
    const { on, run } = await groomed(idea({ labels: [{ name: 'idea' }, { name: `idea:${status}` }] }))

    assert.equal(run.turns[0]?.change, null, status)
    assert.deepEqual(unlocked(on.programs[0]?.argv).commands, [], status)
  }
})

test('the groom run works in a worktree of its own on groom/idea-<n>', async () => {
  const { on, worktree } = await groomed()
  const added = on.ran.find(({ argv }) => argv[0] === 'git' && argv[1] === 'worktree' && argv[2] === 'add')

  assert.notEqual(worktree, '/repo/app')
  assert.ok(added?.argv.includes('groom/idea-42'))
  assert.ok(added?.argv.map(word => word.replaceAll('\\', '/')).includes(worktree))
  assert.equal(added?.cwd, '/repo/app')
})

test('a glossary edit arrives as a change in the Round, and accepting it writes it to the worktree', async () => {
  const { on, run, worktree } = await groomed()
  const change = edit('GLOSSARY.md', '**Idea**: a thing to build.\n', '**Idea**: a thing to build, ranked by score.\n')
  const waiting = await endTurn(on, { info: '', isFinished: false, questions: [ask('Q1'), ask('Q2', { change })] })

  assert.deepEqual(waiting.turns[0]?.reply?.questions[1]?.change, { kind: 'doc-edit', ...change })
  // Asking writes nothing.
  assert.equal(on.files.get(`${worktree}/GLOSSARY.md`), GLOSSARY)

  const working = await runOf(await send(on, run, [YES, YES]))

  assert.equal(on.files.get(`${worktree}/GLOSSARY.md`), '# Glossary\n\n**Idea**: a thing to build, ranked by score.\n')
  assert.deepEqual(working.turns[1]?.edits, [{ at: 1, path: 'GLOSSARY.md', error: null }])
  assert.match(on.programs[1]?.input ?? '', /GLOSSARY\.md that Q2 proposed is written to the worktree/)
  // The agent writes nothing itself, so the turn gets no write command.
  assert.deepEqual(unlocked(on.programs[1]?.argv).commands, [])
})

// Git on Windows (core.autocrlf) checks the worktree out with CRLF line
// endings, while the agent writes `\n`: an edit still fits, and the file keeps
// its own line endings.
test('an edit written with \\n fits a glossary checked out with CRLF, and is written with CRLF', async () => {
  const { on, run, worktree } = await groomed(GROOMING, { 'GLOSSARY.md': GLOSSARY.replaceAll('\n', '\r\n') })
  const change = edit('GLOSSARY.md', '**Idea**: a thing to build.\n', '**Idea**: a thing to build.\n\n**Round**: questions asked together.\n')
  const waiting = await endTurn(on, { info: '', isFinished: false, questions: [ask('Q1', { change })] })

  assert.equal(waiting.turns[0]?.error, null)
  await send(on, run, [YES])

  assert.equal(on.files.get(`${worktree}/GLOSSARY.md`), '# Glossary\r\n\r\n**Idea**: a thing to build.\r\n\r\n**Round**: questions asked together.\r\n')
})

test('a new ADR is written whole, and several accepted edits are each written', async () => {
  const { on, run, worktree } = await groomed()
  const adr = edit('docs/adr/0001-offline-first.md', '', '# Offline first\n\nBecause.\n')
  const term = edit('GLOSSARY.md', '# Glossary\n', '# Glossary of the app\n')

  await endTurn(on, { info: '', isFinished: false, questions: [ask('Q1', { change: adr }), ask('Q2', { change: term })] })
  await runOf(await send(on, run, [YES, YES]))

  assert.equal(on.files.get(`${worktree}/docs/adr/0001-offline-first.md`), '# Offline first\n\nBecause.\n')
  assert.match(on.files.get(`${worktree}/GLOSSARY.md`) ?? '', /^# Glossary of the app\n/)
})

test('an edit answered in the user’s own words, or with a reply, writes nothing', async () => {
  const { on, run, worktree } = await groomed()
  const change = edit('GLOSSARY.md', '# Glossary\n', '# Changed\n')
  const waiting = await endTurn(on, { info: '', isFinished: false, questions: [ask('Q1', { change })] })

  await runOf(await tell(on, 'reply', { id: run.id, round: waiting.turns.length, answers: [null], text: 'Yes, write it now.' }))
  const again = await endTurn(on, { info: 'Fine.', isFinished: false, questions: [ask('Q1', { change })] })

  assert.equal(on.files.get(`${worktree}/GLOSSARY.md`), GLOSSARY)
  await runOf(await send(on, again, [typed('Yes, write it.')]))

  assert.equal(on.files.get(`${worktree}/GLOSSARY.md`), GLOSSARY)
  assert.deepEqual((await read(on))?.turns.at(-1)?.edits ?? [], [])
})

test('an edit of anything but a glossary or an ADR, or outside the project, fails the reply', async () => {
  for (const path of ['README.md', '../GLOSSARY.md', '/etc/GLOSSARY.md', 'docs/../../GLOSSARY.md', '.git/adr/0001-x.md', 'C:/GLOSSARY.md', 'docs/notes/0001-x.md']) {
    const { on } = await groomed()
    const failed = await endTurn(on, { info: '', isFinished: false, questions: [ask('Q1', { change: edit(path, '', 'x\n') })] })

    assert.equal(failed.state, 'failed', path)
    assert.equal(failed.turns[0]?.error?.source, 'reply', path)
  }
})

test('an edit whose text is not in the file fails the reply; one the file no longer holds is not written', async () => {
  const { on } = await groomed()
  const failed = await endTurn(on, { info: '', isFinished: false, questions: [ask('Q1', { change: edit('GLOSSARY.md', 'No such text', 'x') })] })

  assert.equal(failed.state, 'failed')
  assert.match(failed.turns[0]?.error?.message ?? '', /GLOSSARY\.md/)

  const other = await groomed()
  const change = edit('GLOSSARY.md', '**Idea**: a thing to build.\n', 'x\n')

  await endTurn(other.on, { info: '', isFinished: false, questions: [ask('Q1', { change })] })
  // The file changed after it was proposed.
  other.on.files.set(`${other.worktree}/GLOSSARY.md`, '# Glossary\n')
  const working = await runOf(await send(other.on, other.run, [YES]))

  assert.equal(other.on.files.get(`${other.worktree}/GLOSSARY.md`), '# Glossary\n')
  assert.equal(working.turns[1]?.edits?.[0]?.path, 'GLOSSARY.md')
  assert.notEqual(working.turns[1]?.edits?.[0]?.error, null)
  assert.match(other.on.programs[1]?.input ?? '', /could not be written/)
})

test('a Round proposing an edit, and the edits written, survive a restart', async () => {
  const { on, run } = await groomed()
  const change = edit('GLOSSARY.md', '# Glossary\n', '# Terms\n')

  await endTurn(on, { info: '', isFinished: false, questions: [ask('Q1', { change })] })
  await runOf(await send(on, run, [YES]))
  await endTurn(on, { info: '', isFinished: false, questions: [ask('Q2', { change: edit('GLOSSARY.md', '# Terms\n', '# Words\n') })] })

  const next = await fake({ files: Object.fromEntries(on.files), answers: answers([when(['gh', 'issue', 'view', '42'], GROOMING)]) })
  const resumed = await read(next)

  assert.equal(resumed?.state, 'waiting')
  assert.deepEqual(resumed?.turns[1]?.edits, [{ at: 0, path: 'GLOSSARY.md', error: null }])
  assert.equal(resumed?.turns[1]?.reply?.questions[0]?.change?.kind, 'doc-edit')
})

test('retrying a cut-off first turn asks again for the move the Groom click allowed', async () => {
  const { on, run } = await groomed(NEW)

  on.programs[0]?.end({ code: 1, stderr: 'boom' })
  const failed = await settled(on)

  assert.equal(failed.state, 'failed')
  const working = await runOf(await tell(on, 'retry', { id: run.id, round: 1 }))

  assert.deepEqual(working.turns.at(-1)?.change, { kind: 'idea-status', idea: 42, from: 'new', to: 'grooming' })
  assert.equal(on.programs[1]?.input, '/dev-skills:groom-idea 42')
  assert.deepEqual(unlocked(on.programs[1]?.argv).commands.at(-1), ['gh', 'issue', 'edit', '42', '--remove-label', 'idea:new', '--add-label', 'idea:grooming'])
})
