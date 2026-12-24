// Skill runs about the project, not an Idea (#95): a registry entry declared
// project-level runs for the project, in its own folder, with one saved run
// per project and entry. The registry here is the test's own, with one such
// entry beside the shipped ones.

import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { test } from 'node:test'

import { fake } from './harness.ts'
import type { Fake } from './harness.ts'
import { answers, ON, result, RIGHT, runOf, start, WRONG } from './run-driver.ts'
import { projectFiles } from './fixture.ts'
import { CHECK_REPLY } from '../reply.ts'
import { SKILLS } from '../skills.ts'
import type { SkillRegistry } from '../skills.ts'
import type { RunsOverview, SkillRun, Tokens } from '../types.ts'

const REGISTRY: SkillRegistry = {
  ...SKILLS,
  tidy: {
    ...SKILLS.check,
    about: 'project',
    skill: 'domain-modeling',
    args: () => '',
    reply: CHECK_REPLY,
    readCommands: () => [['git', 'status', '--porcelain']],
    startChange: () => null,
    branch: null,
    follows: [],
  },
}

const PROJECT_RUN = '/_/api/projects/app/project/tidy/run'
type ProjectRead = { run: SkillRun | null; problem: string | null; tokens?: Tokens }

const server = (files: Record<string, string> = {}) => fake({ files: projectFiles({ ...ON, ...files }), answers: answers(), skills: REGISTRY })
const restart = async (on: Fake) => {
  await on.close()

  return fake({ files: Object.fromEntries(on.files), answers: answers(), skills: REGISTRY })
}
const open = async (on: Fake) => (await (await on.get(PROJECT_RUN)).json()) as ProjectRead
const tellProject = (on: Fake, verb: string, body: unknown) => on.post(`${PROJECT_RUN}/${verb}`, body)
const overview = async (on: Fake) => (await (await on.get('/_/api/projects/app/runs')).json()) as RunsOverview

const settledProject = async (on: Fake): Promise<SkillRun> => {
  for (let tries = 0; tries < 200; tries += 1) {
    const { run } = await open(on)

    if (run !== null && run.state !== 'working') {
      return run
    }

    await wait(5)
  }

  throw new Error('the run never settled')
}

const endTurn = async (on: Fake, reply: unknown, over: Record<string, unknown> = {}) => {
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(reply, over))
  on.programs.at(-1)?.end()

  return settledProject(on)
}

// The reply a Check gives with a question that proposes no change.
const ASKING = { ...WRONG, questions: [{ text: 'Which tracker?', recommended: 'GitHub', choices: ['GitLab'], change: null }] }

test('a project-level skill starts for the project: no Idea, no status change, in the project’s own folder', async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'tidy' }))

  assert.equal(run.skill, 'tidy')
  assert.equal(run.idea, null)
  const program = on.programs[0]

  assert.equal(program?.cwd, '/repo/app')
  assert.equal(program?.input, '/dev-skills:domain-modeling')
  // No Idea was read, and no worktree, branch or status change made.
  assert.deepEqual(
    on.ran.filter(({ argv }) => (argv[0] === 'gh' && argv[1] === 'issue') || (argv[0] === 'git' && argv[1] === 'worktree')),
    [],
  )
  assert.equal(run.turns[0]?.change, null)
  assert.equal((await open(on)).run?.id, run.id)
})

test('a project-level run is in no Idea’s chain and not on the Ideas pages', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'tidy' }))
  assert.deepEqual(await overview(on), { unfinished: [], damaged: [], lastWriteAt: null })
  assert.equal(((await (await on.get('/_/api/projects/app/ideas/42/run')).json()) as ProjectRead).run, null)
})

test('a second start while the first is unfinished is refused, and one after it ended starts anew', async () => {
  const on = await server()
  const first = await runOf(await start(on, { skill: 'tidy' }))
  const again = await start(on, { skill: 'tidy' })

  assert.equal(again.status, 409)
  const refused = (await again.json()) as { reason: string; error: string }

  assert.equal(refused.reason, 'unfinished')
  assert.match(refused.error, /already/)
  assert.equal(on.programs.length, 1)
  assert.equal((await endTurn(on, RIGHT)).state, 'finished')
  const next = await runOf(await start(on, { skill: 'tidy' }))

  assert.notEqual(next.id, first.id)
  assert.equal(on.programs.length, 2)
  assert.equal((await open(on)).run?.id, next.id)
})

test('a start names an Idea for an Idea’s skill, and none for a project-level one', async () => {
  const on = await server()

  assert.equal((await start(on, { skill: 'tidy', idea: 42 })).status, 400)
  assert.equal((await start(on, { skill: 'check' })).status, 400)
  assert.equal((await on.get('/_/api/projects/app/project/check/run')).status, 404)
})

test('a waiting project-level run comes back after a reload and a server restart, and its answer goes on', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'tidy' }))
  const waiting = await endTurn(on, ASKING)

  assert.equal(waiting.state, 'waiting')
  assert.deepEqual((await open(on)).run, waiting)
  const next = await restart(on)

  assert.deepEqual((await open(next)).run, waiting)
  const answered = await runOf(await tellProject(next, 'answer', { id: waiting.id, round: 1, answers: [{ kind: 'accepted' }] }))

  assert.equal(answered.state, 'working')
  assert.equal(next.programs.at(-1)?.cwd, '/repo/app')
  assert.equal((await endTurn(next, RIGHT)).state, 'finished')
})

test('a project-level run cut off by a restart comes back interrupted; Retry runs it again, and Stop ends it', async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'tidy' }))
  const next = await restart(on)
  const cut = (await open(next)).run

  assert.equal(cut?.state, 'interrupted')
  // Still unfinished, so a new start is refused.
  assert.equal((await start(next, { skill: 'tidy' })).status, 409)
  const retried = await runOf(await tellProject(next, 'retry', { id: run.id, round: 1 }))

  assert.equal(retried.state, 'working')
  assert.equal(next.programs.at(-1)?.input, '/dev-skills:domain-modeling')
  const stopped = await runOf(await tellProject(next, 'stop', { id: run.id }))

  assert.equal(stopped.state, 'stopped')
  assert.equal(next.programs.at(-1)?.isStopped, true)
})

test('a project-level run can propose no status change: a reply that does can’t be used', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'tidy' }))
  const failed = await endTurn(on, WRONG)

  assert.equal(failed.state, 'failed')
  assert.match(failed.turns[0]?.error?.message ?? '', /may not make/)
  const argv = on.programs[0]?.argv ?? []
  const schema = JSON.parse(argv[argv.indexOf('--json-schema') + 1] ?? '') as { properties: { questions: { items: { properties: { change: { anyOf: unknown[] } } } } } }

  // Its reply format is told it proposes nothing.
  assert.deepEqual(schema.properties.questions.items.properties.change.anyOf, [{ type: 'null' }, { type: 'null' }])
})

test('a project-level run counts its tokens on its own', async () => {
  const on = await server()
  const usage = { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 300, cache_creation_input_tokens: 5 }

  await runOf(await start(on, { skill: 'tidy' }))
  assert.deepEqual((await open(on)).tokens, { input: 0, output: 0, cacheRead: 0 })
  await endTurn(on, ASKING, { usage })
  assert.deepEqual((await open(on)).tokens, { input: 15, output: 20, cacheRead: 300 })
})
