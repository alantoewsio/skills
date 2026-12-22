// An Idea's chain of Skill runs, and a skill registry with more than Check.
// The registry here is the test's own: two skills, the second of which goes
// on from the first, as a Build run goes on from a groom run.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fake } from './harness.ts'
import type { Fake } from './harness.ts'
import { answers, ON, result, RIGHT, runOf, settled, start, WRONG } from './run-driver.ts'
import { projectFiles } from './fixture.ts'
import { SKILLS } from '../skills.ts'
import type { SkillRegistry } from '../skills.ts'
import type { RunRead } from '../types.ts'

const DRAFT_SCHEMA = { type: 'object', properties: { draft: { type: 'string' } }, required: ['draft'] }

const REGISTRY: SkillRegistry = {
  ...SKILLS,
  draft: {
    ...SKILLS.check,
    skill: 'to-spec-idea',
    args: ({ idea }) => `${idea} --draft`,
    readCommands: () => [['git', 'status']],
    reply: {
      instructions: 'Reply with a draft.',
      schema: () => DRAFT_SCHEMA,
      parse: raw => {
        const draft = typeof raw === 'object' && raw !== null ? (raw as { draft?: unknown }).draft : undefined

        return typeof draft === 'string' ? { message: draft, evidence: [], isFinished: false, questions: [] } : 'it is no draft'
      },
    },
    follows: [],
  },
  publish: { ...SKILLS.check, skill: 'to-tickets-idea', follows: ['draft'] },
}

const server = () => fake({ files: projectFiles(ON), answers: answers(), skills: REGISTRY })
const open = async (on: Fake, id = 42) => (await (await on.get(`/_/api/projects/app/ideas/${id}/run`)).json()) as RunRead
const restart = (on: Fake) => fake({ files: Object.fromEntries(on.files), answers: answers(), skills: REGISTRY })
const earlierOf = (found: RunRead) => (found.run === null ? null : found.earlier)

// Ends the run's latest turn with `reply`.
const replyWith = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: `talk-${on.programs.length}` }, result(reply))
  on.programs.at(-1)?.end()

  return settled(on)
}

test('a skill beyond Check runs with its own skill, read commands and reply format', async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'draft', idea: 42 }))

  assert.equal(run.skill, 'draft')
  const { argv = [], input = '' } = on.programs[0] ?? {}
  const value = (name: string) => argv[argv.indexOf(name) + 1] ?? ''
  const tool = (JSON.parse(value('--mcp-config')) as { mcpServers: Record<string, { args: string[] }> }).mcpServers['dev-skills']

  assert.match(input, /to-spec-idea/)
  assert.match(input, /42 --draft/)
  assert.equal(value('--append-system-prompt'), 'Reply with a draft.')
  assert.deepEqual(JSON.parse(value('--json-schema')), DRAFT_SCHEMA)
  assert.deepEqual(JSON.parse(tool?.args[4] ?? ''), [['git', 'status']])
  const waiting = await replyWith(on, { draft: 'A first draft.' })

  assert.equal(waiting.state, 'waiting')
  assert.equal(waiting.turns[0]?.reply?.message, 'A first draft.')
})

test("a reply in another skill's format can't be used", async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'draft', idea: 42 }))
  const failed = await replyWith(on, RIGHT)

  assert.equal(failed.state, 'failed')
  assert.match(failed.turns[0]?.error?.message ?? '', /it is no draft/)
})

test('a skill the registry does not name is refused', async () => {
  assert.equal((await start(await server(), { skill: 'deploy', idea: 42 })).status, 400)
})

test('a run that goes on from the waiting one ends it and joins the chain after it', async () => {
  const on = await server()
  const first = await runOf(await start(on, { skill: 'draft', idea: 42 }))

  await replyWith(on, { draft: 'A draft.' })
  const second = await runOf(await start(on, { skill: 'publish', idea: 42 }))

  assert.notEqual(second.id, first.id)
  assert.equal(second.skill, 'publish')
  const found = await open(on)

  assert.equal(found.run?.id, second.id)
  assert.deepEqual(
    earlierOf(found)?.map(({ id, skill, state }) => ({ id, skill, state })),
    [{ id: first.id, skill: 'draft', state: 'finished' }],
  )
})

test('a run that goes on from a working one stops its program first', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'draft', idea: 42 }))
  await runOf(await start(on, { skill: 'publish', idea: 42 }))

  assert.equal(on.programs[0]?.isStopped, true)
  const found = await open(on)

  assert.equal(earlierOf(found)?.[0]?.state, 'finished')
  assert.equal(found.run?.state, 'working')
})

test('the chain survives a restart, in order, with only its latest run unfinished', async () => {
  const on = await server()
  const first = await runOf(await start(on, { skill: 'draft', idea: 42 }))

  await replyWith(on, { draft: 'A draft.' })
  const second = await runOf(await start(on, { skill: 'publish', idea: 42 }))
  const next = await restart(on)
  const found = await open(next)

  assert.equal(found.run?.id, second.id)
  assert.equal(found.run?.state, 'interrupted')
  assert.deepEqual(earlierOf(found)?.map(run => run.id), [first.id])
  assert.deepEqual(((await (await next.get('/_/api/projects/app/runs')).json()) as { unfinished: unknown }).unfinished, [{ idea: 42, state: 'interrupted', skill: 'publish', round: 1, unanswered: 0 }])
})

test('a run that does not go on from the unfinished one gets that one back', async () => {
  const on = await server()
  const first = await runOf(await start(on, { skill: 'draft', idea: 42 }))

  await replyWith(on, { draft: 'A draft.' })
  const again = await runOf(await start(on, { skill: 'check', idea: 42 }))

  assert.equal(again.id, first.id)
  assert.equal(again.skill, 'draft')
})

test('a run that does not go on from the ended one starts a new chain', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'draft', idea: 42 }))
  await replyWith(on, { draft: 'A draft.' })
  await runOf(await start(on, { skill: 'publish', idea: 42 }))
  await replyWith(on, RIGHT)
  const fresh = await runOf(await start(on, { skill: 'draft', idea: 42 }))
  const found = await open(on)

  assert.equal(found.run?.id, fresh.id)
  assert.deepEqual(earlierOf(found), [])
})

test('a saved chain with an unfinished run before its latest is damaged', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'draft', idea: 42 }))
  await replyWith(on, { draft: 'A draft.' })
  await runOf(await start(on, { skill: 'publish', idea: 42 }))
  const [path = ''] = [...on.files.keys()].filter(one => one.includes('/skill-runs/'))
  const saved = JSON.parse(on.files.get(path) ?? '') as { earlier: { state: string }[] }

  saved.earlier = saved.earlier.map(run => ({ ...run, state: 'waiting' }))
  on.files.set(path, JSON.stringify(saved))
  const found = await open(await restart(on))

  assert.equal(found.run, null)
  assert.match(found.problem ?? '', /can't be read/)
})

test('with the shipped registry, a Check after an ended Check starts a new chain', async () => {
  const on = await fake({ files: projectFiles(ON), answers: answers() })

  await runOf(await start(on))
  await replyWith(on, RIGHT)
  await runOf(await start(on))
  await replyWith(on, WRONG)
  const found = await open(on)

  assert.equal(found.run?.state, 'waiting')
  assert.deepEqual(earlierOf(found), [])
})
