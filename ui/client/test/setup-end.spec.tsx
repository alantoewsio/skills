// The end of a Setup run in the modal (#99), over a fake API: a list of what
// happened (files written, labels created, other commands run, and each
// failure with its error), the modal staying open on it with no commit on
// offer, and the project refreshed, so a cleared tracker problem turns the
// button to Re-run setup.
import * as React from 'react'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { useProject } from '../api.ts'
import { SetupSection } from '../setup.tsx'
import { fakeApi, PROJECT, setupWith, turnOf } from './fake-api.ts'
import type { Project, RunReply, RunTurn, SetupDraft, SetupWrite } from '../../server/types.ts'

const BROKEN = { ...PROJECT, trackerProblem: 'No docs/agents/issue-tracker.md here.' } as Project
const SET_UP = { ...PROJECT, trackerProblem: null } as Project
const DRAFT: SetupDraft = {
  files: [
    { path: 'CLAUDE.md', before: null, contents: '# App\n' },
    { path: 'docs/agents/issue-tracker.md', before: null, contents: '# Tracker\n' },
  ],
  commands: [
    ['git', 'remote', 'add', 'origin', 'https://github.com/acme/app.git'],
    ['gh', 'label', 'create', 'needs-triage'],
    ['gh', 'label', 'create', 'idea:new'],
  ],
}
const WRITES: SetupWrite[] = [
  { kind: 'file', path: 'CLAUDE.md', error: null },
  { kind: 'file', path: 'docs/agents/issue-tracker.md', error: null },
  { kind: 'command', argv: ['git', 'remote', 'add', 'origin', 'https://github.com/acme/app.git'], isRun: true, output: '', error: null },
  { kind: 'command', argv: ['gh', 'label', 'create', 'needs-triage'], isRun: true, output: 'created', error: null },
  { kind: 'command', argv: ['gh', 'label', 'create', 'idea:new'], isRun: true, output: 'HTTP 403: Resource not accessible\n(exit code 1)', error: 'HTTP 403: Resource not accessible\n(exit code 1)' },
  { kind: 'refused', text: 'git commit -am setup' },
]
const reply = (over: Partial<RunReply>): RunReply => ({ message: '', evidence: [], isFinished: false, questions: [], info: '', ...over })
const drafted = turnOf(null, reply({ info: 'Here is the draft.', setupDraft: DRAFT }))
const writing = (writes: SetupWrite[] = WRITES): RunTurn => ({ ...turnOf(null, null), step: 'setup-writes', setupWrites: writes })
const finished = (writes: SetupWrite[] = WRITES): RunTurn => ({ ...writing(writes), reply: reply({ isFinished: true, info: 'Setup is done.' }), endedAt: '2026-12-22T12:05:00.000Z' })

let api: ReturnType<typeof fakeApi>

// The Status page's part of it, with the project read from the server as
// the page reads it.
function Status() {
  const { data } = useProject('app')

  return data === null ? null : <SetupSection project={data} />
}

const mount = async (turns: RunTurn[], project: Project = BROKEN) => {
  sessionStorage.setItem('setup-open:app', '1')
  api = fakeApi(null, { setup: setupWith(...turns) })
  api.project = project
  vi.stubGlobal('fetch', api.fetch)
  render(<Status />)

  return screen.findByRole('dialog', { name: 'Set up dev skills' })
}
const itemsOf = (list: HTMLElement) => within(list).getAllByRole('listitem').map(one => one.textContent)

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('a finished setup ends on the files written, the labels created and the commands run, with each failure and its error', async () => {
  const dialog = await mount([drafted, finished()], SET_UP)
  const end = await within(dialog).findByRole('region', { name: 'What setup did' })

  expect(end).toHaveTextContent('2 writes failed.')
  expect(itemsOf(within(end).getByRole('list', { name: 'Files written' }))).toEqual(['CLAUDE.md written', 'docs/agents/issue-tracker.md written'])
  expect(itemsOf(within(end).getByRole('list', { name: 'Labels created' }))).toEqual([
    'needs-triage created',
    'idea:new failedHTTP 403: Resource not accessible\n(exit code 1)',
  ])
  expect(itemsOf(within(end).getByRole('list', { name: 'Commands run' }))).toEqual(['git remote add origin https://github.com/acme/app.git run'])
  expect(itemsOf(within(end).getByRole('list', { name: 'Refused' }))).toEqual(["git commit -am setup refused: the draft didn't hold it"])
})

test('a file that couldn’t be written, and a drafted command never run, show as failures', async () => {
  const dialog = await mount(
    [drafted, finished([{ kind: 'file', path: 'CLAUDE.md', error: "it couldn't be saved (EACCES)" }, { kind: 'command', argv: ['git', 'init'], isRun: false, output: null, error: null }])],
    SET_UP,
  )
  const end = await within(dialog).findByRole('region', { name: 'What setup did' })

  expect(end).toHaveTextContent('2 writes failed.')
  expect(itemsOf(within(end).getByRole('list', { name: 'Files written' }))).toEqual(["CLAUDE.md not writtenit couldn't be saved (EACCES)"])
  expect(itemsOf(within(end).getByRole('list', { name: 'Commands run' }))).toEqual(['git init not run'])
  expect(within(end).queryByRole('list', { name: 'Labels created' })).toBeNull()
  expect(within(end).queryByRole('list', { name: 'Refused' })).toBeNull()
})

test('everything written says so, and the modal stays open on the list with no commit on offer', async () => {
  const dialog = await mount([drafted, finished(WRITES.slice(0, 4))], SET_UP)
  const end = await within(dialog).findByRole('region', { name: 'What setup did' })

  expect(end).toHaveTextContent('Everything was written.')
  expect(end).toHaveTextContent(/Nothing was committed/)
  await act(() => vi.advanceTimersByTimeAsync(5000))
  expect(screen.getByRole('dialog', { name: 'Set up dev skills' })).toBeInTheDocument()
  expect(within(dialog).queryByRole('button', { name: /commit/i })).toBeNull()
})

test('there is no end list while the writes are being made', async () => {
  const dialog = await mount([drafted, writing()])

  await within(dialog).findByText(/is making the approved writes/)
  expect(within(dialog).queryByRole('region', { name: 'What setup did' })).toBeNull()
})

test('when the writes end, the project refreshes, and a cleared tracker problem turns the button to Re-run setup', async () => {
  const dialog = await mount([drafted, writing()])

  expect(await screen.findByRole('button', { name: 'Setup in progress: resume', hidden: true })).toBeInTheDocument()
  // The setup wrote the tracker doc, so the project's next read has no problem.
  api.project = SET_UP
  api.replySetup(reply({ isFinished: true, info: 'Setup is done.' }))

  expect(await within(dialog).findByRole('region', { name: 'What setup did' }, { timeout: 3000 })).toBeInTheDocument()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Re-run setup', hidden: true })).toBeInTheDocument())
  expect(screen.queryByText('No docs/agents/issue-tracker.md here.')).toBeNull()
  // Read again after the run ended, not only on the first read.
  expect(api.sent.filter(one => one.method === 'GET' && one.path === '/_/api/projects/app').length).toBeGreaterThanOrEqual(2)
})
