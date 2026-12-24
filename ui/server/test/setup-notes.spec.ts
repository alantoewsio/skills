// What the Setup modal's notes (#98) need from the server: a dirty project
// folder doesn't block the start, and each setup reply names the tracker the
// user chose, so the page can say when the Ideas, PRs and Issues pages won't
// work with it.

import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { test } from 'node:test'

import { fake, PLUGIN, when } from './harness.ts'
import type { Fake } from './harness.ts'
import { answers, ON, result, runOf, start } from './run-driver.ts'
import { projectFiles } from './fixture.ts'
import type { Project, SkillRun } from '../types.ts'

const SETUP_RUN = '/_/api/projects/app/project/setup/run'
const SKILL_FILE = `${PLUGIN}/skills/engineering/setup-dev-skills/SKILL.md`

const server = (extra: Parameters<typeof answers>[0] = []) =>
  fake({ files: projectFiles({ ...ON, [SKILL_FILE]: '# setup-dev-skills' }), answers: answers(extra) })
const begin = (on: Fake) => start(on, { skill: 'setup' })

const settledSetup = async (on: Fake): Promise<SkillRun> => {
  for (let tries = 0; tries < 200; tries += 1) {
    const { run } = (await (await on.get(SETUP_RUN)).json()) as { run: SkillRun | null }

    if (run !== null && run.state !== 'working') {
      return run
    }

    await wait(5)
  }

  throw new Error('the run never settled')
}

const endTurn = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(reply))
  on.programs.at(-1)?.end()

  return settledSetup(on)
}

const ROUND = {
  info: 'Picked the issue tracker.',
  isFinished: false,
  questions: [{ id: 'Q2', title: 'Triage labels', text: 'Keep the default label names?', recommended: 'Keep them', choices: [], change: null }],
}

test('a project with uncommitted files starts setup all the same, and its Project gives their number', async () => {
  const on = await server([when(['git', 'status', '--porcelain'], ' M README.md\n?? notes.txt\n')])
  const project = (await (await on.get('/_/api/projects/app')).json()) as Project

  assert.equal(project.local.dirtyFiles, 2)
  const run = await runOf(await begin(on))

  assert.equal(run.state, 'working')
  assert.equal(on.programs.length, 1)
  assert.equal(on.programs[0]?.cwd, '/repo/app')
})

test('the setup reply format asks for the chosen tracker, one of the skill’s, or null before the user has picked', async () => {
  const on = await server()

  await runOf(await begin(on))
  const argv = on.programs[0]?.argv ?? []
  const schema = JSON.parse(argv[argv.indexOf('--json-schema') + 1] ?? '') as { properties: Record<string, { enum?: unknown[] }>; required: string[] }

  assert.ok(schema.required.includes('tracker'))
  assert.deepEqual(schema.properties.tracker?.enum, ['github', 'gitlab', 'local', 'other', null])
  assert.match(argv[argv.indexOf('--append-system-prompt') + 1] ?? '', /tracker/)
})

test('the tracker a reply names is kept on its turn, and a reply without one has none', async () => {
  const on = await server()

  await runOf(await begin(on))
  const waiting = await endTurn(on, { ...ROUND, tracker: 'gitlab' })

  assert.equal(waiting.state, 'waiting')
  assert.equal(waiting.turns[0]?.reply?.tracker, 'gitlab')

  const again = await server()

  await runOf(await begin(again))
  assert.equal((await endTurn(again, ROUND)).turns[0]?.reply?.tracker ?? null, null)
})

test('a setup reply naming a tracker the skill doesn’t offer can’t be used', async () => {
  const on = await server()

  await runOf(await begin(on))
  const failed = await endTurn(on, { ...ROUND, tracker: 'jira' })

  assert.equal(failed.state, 'failed')
  assert.match(failed.turns[0]?.error?.message ?? '', /tracker/)
})
