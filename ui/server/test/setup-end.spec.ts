// The end of a Setup run (#99): once the approved writes are made, the run
// tells what happened (files written, labels created, other commands run,
// and each failure with its error), and the server works the project's
// GitHub repo out again from its remote, keeping the project's slug, so a
// remote that setup has just added works right away.

import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { test } from 'node:test'

import { DATA, fake, PLUGIN, registryWith, when } from './harness.ts'
import type { Fake } from './harness.ts'
import { answers, ON, result, runOf, start, use } from './run-driver.ts'
import { projectFiles } from './fixture.ts'
import { setupEndOf } from '../shared.ts'
import type { Project, ProjectSummary, SkillRun } from '../types.ts'

const SETUP_RUN = '/_/api/projects/app/project/setup/run'
const SKILL_FILE = `${PLUGIN}/skills/engineering/setup-dev-skills/SKILL.md`

const server = (files: Record<string, string> = {}) => fake({ files: projectFiles({ ...ON, [SKILL_FILE]: '# setup-dev-skills', ...files }), answers: answers() })
const open = async (on: Fake) => ((await (await on.get(SETUP_RUN)).json()) as { run: SkillRun | null }).run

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

const ran = (id: string, argv: string[]) => use(id, 'mcp__dev-skills__run', { argv })
const printed = (id: string, text: string, isError = false) => ({
  type: 'user',
  session_id: 'talk-1',
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }], is_error: isError }] },
})

const REMOTE = 'https://github.com/acme/app.git'
const DRAFT = {
  files: [
    { path: 'CLAUDE.md', contents: '# App\n' },
    { path: 'docs/agents/triage-labels.md', contents: '# Triage labels\n' },
  ],
  commands: [
    ['git', 'remote', 'add', 'origin', REMOTE],
    ['gh', 'label', 'create', 'needs-triage'],
    ['gh', 'label', 'create', 'idea:new'],
  ],
}
const DONE = { info: 'Setup is done.', isFinished: true, questions: [], draft: null }

// A Setup run with its draft approved, its writes turn working.
const approved = async (on: Fake) => {
  await runOf(await start(on, { skill: 'setup' }))
  const run = await endTurn(on, { info: 'Here is what I would write.', isFinished: false, questions: [], draft: DRAFT })

  return runOf(await on.post(`${SETUP_RUN}/setup-writes`, { id: run.id, round: 1, isBillingAccepted: false }))
}

test('a finished setup tells the files written, the labels created, the commands run, and a refused label create with its error', async () => {
  const on = await server()

  await approved(on)
  const done = await endTurn(
    on,
    DONE,
    ran('t1', ['git', 'remote', 'add', 'origin', REMOTE]),
    printed('t1', ''),
    ran('t2', ['gh', 'label', 'create', 'needs-triage']),
    printed('t2', '✓ Label "needs-triage" created'),
    ran('t3', ['gh', 'label', 'create', 'idea:new']),
    printed('t3', 'HTTP 403: Resource not accessible by integration\n(exit code 1)', true),
    ran('t4', ['git', 'commit', '-am', 'setup']),
    printed('t4', 'Refused', true),
  )

  assert.equal(done.state, 'finished')
  assert.deepEqual(setupEndOf(done), {
    files: [
      { path: 'CLAUDE.md', error: null },
      { path: 'docs/agents/triage-labels.md', error: null },
    ],
    labels: [
      { name: 'needs-triage', text: 'gh label create needs-triage', isRun: true, error: null },
      { name: 'idea:new', text: 'gh label create idea:new', isRun: true, error: 'HTTP 403: Resource not accessible by integration\n(exit code 1)' },
    ],
    commands: [{ text: `git remote add origin ${REMOTE}`, isRun: true, error: null }],
    refused: ['git commit -am setup'],
    failures: 2,
  })
})

test('a GitLab label create counts as a label, and a drafted command never run counts as a failure', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'setup' }))
  const run = await endTurn(on, { info: '', isFinished: false, questions: [], draft: { files: [], commands: [['glab', 'label', 'create', '--name', 'needs-triage']] } })

  await runOf(await on.post(`${SETUP_RUN}/setup-writes`, { id: run.id, round: 1, isBillingAccepted: false }))
  const done = await endTurn(on, DONE)

  assert.deepEqual(setupEndOf(done), {
    files: [],
    labels: [{ name: 'needs-triage', text: 'glab label create --name needs-triage', isRun: false, error: null }],
    commands: [],
    refused: [],
    failures: 1,
  })
})

test('there is no end list before the approved writes are made', async () => {
  const on = await server()
  const working = await approved(on)

  assert.equal(setupEndOf(working), null)
  // A run stopped at its first Round never wrote anything.
  const other = await server()

  await runOf(await start(other, { skill: 'setup' }))
  const asked = await endTurn(other, { info: '', isFinished: false, questions: [{ id: 'Q1', title: 'Tracker', text: 'Where?', recommended: 'GitHub', choices: [], change: null }], draft: null })

  assert.equal(setupEndOf(asked), null)
})

test('after a setup that ran git remote add, the project is worked out again from its new remote, with the same slug', async () => {
  // Registered before it had a remote: no owner, no URL.
  const on = await server({ [`${DATA}/ui-registry.json`]: registryWith({ slug: 'app', path: '/repo/app', owner: '', repo: 'app', url: '' }) })
  const before = (await (await on.get('/_/api/projects')).json()) as ProjectSummary[]

  assert.deepEqual(
    before.map(({ slug, name, url }) => ({ slug, name, url })),
    [{ slug: 'app', name: 'app', url: '' }],
  )

  await approved(on)
  // From here on, the folder has its remote.
  on.answers.unshift(
    when(['gh', 'repo', 'view', '--json'], JSON.stringify({ nameWithOwner: 'acme/app', url: 'https://github.com/acme/app', defaultBranchRef: { name: 'trunk' } })),
  )
  await endTurn(on, DONE, ran('t1', ['git', 'remote', 'add', 'origin', REMOTE]), printed('t1', ''))

  const after = (await (await on.get('/_/api/projects')).json()) as ProjectSummary[]

  assert.deepEqual(
    after.map(({ slug, name, url }) => ({ slug, name, url })),
    [{ slug: 'app', name: 'acme/app', url: 'https://github.com/acme/app' }],
  )
  const project = (await (await on.get('/_/api/projects/app')).json()) as Project

  assert.equal(project.local.defaultBranch.name, 'trunk')
  // The Setup run is still where it was.
  assert.equal((await open(on))?.state, 'finished')
})

test('a setup stopped while making its writes still works the repo out again, and tells what it ran so far', async () => {
  const on = await server({ [`${DATA}/ui-registry.json`]: registryWith({ slug: 'app', path: '/repo/app', owner: '', repo: 'app', url: '' }) })
  const run = await approved(on)

  on.answers.unshift(when(['gh', 'repo', 'view', '--json'], JSON.stringify({ nameWithOwner: 'acme/app', url: 'https://github.com/acme/app', defaultBranchRef: { name: 'main' } })))
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, ran('t1', ['git', 'remote', 'add', 'origin', REMOTE]), printed('t1', ''))
  await wait(20)
  const stopped = await runOf(await on.post(`${SETUP_RUN}/stop`, { id: run.id }))

  assert.equal(stopped.state, 'stopped')
  assert.deepEqual(setupEndOf(stopped)?.commands, [{ text: `git remote add origin ${REMOTE}`, isRun: true, error: null }])
  const after = (await (await on.get('/_/api/projects')).json()) as ProjectSummary[]

  assert.equal(after[0]?.name, 'acme/app')
  assert.equal(after[0]?.slug, 'app')
})

test('a Setup run that has moved on, or is gone, is told as the setup run of the project, not as an Idea’s', async () => {
  const on = await server()
  const run = await approved(on)
  const again = await on.post(`${SETUP_RUN}/setup-writes`, { id: run.id, round: 1, isBillingAccepted: false })

  assert.equal(again.status, 409)
  assert.deepEqual(await again.json(), { error: 'This Setup run has moved on, perhaps in another tab.' })
  const gone = await on.post(`${SETUP_RUN}/stop`, { id: 'no-such-run' })

  assert.equal(gone.status, 404)
  assert.deepEqual(await gone.json(), { error: 'That Setup run is gone: the project has a newer one, or none.' })
})
