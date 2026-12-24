// The Setup run's draft in the modal (#97), over a fake API: each file as a
// diff against the file as it is now, each command listed, Revise through
// the Side chat replacing the whole draft, and Approve.
import * as React from 'react'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { SetupSection } from '../setup.tsx'
import { fakeApi, PROJECT, setupWith, turnOf } from './fake-api.ts'
import type { Project, RunReply, SetupDraft } from '../../server/types.ts'

const SET_UP = { ...PROJECT, trackerProblem: "This tracker's Read, Edit and Create lines aren't single commands the UI can run." } as Project
const DRAFT: SetupDraft = {
  files: [
    { path: 'CLAUDE.md', before: '# App\n\nNotes.\n', contents: '# App\n\nNotes.\n\n## Agent skills\n' },
    { path: 'docs/agents/triage-labels.md', before: null, contents: '# Triage labels\n\n- needs-triage\n' },
  ],
  commands: [
    ['gh', 'label', 'create', 'needs-triage'],
    ['git', 'remote', 'add', 'origin', 'https://github.com/acme/app.git'],
  ],
}
const drafted = (draft: SetupDraft): RunReply => ({ message: '', evidence: [], isFinished: false, questions: [], info: 'Here is the draft.', setupDraft: draft })

let api: ReturnType<typeof fakeApi>
const user = () => userEvent.setup()

// The modal open on a Setup run waiting at `reply`.
const openAt = async (reply: RunReply) => {
  sessionStorage.setItem('setup-open:app', '1')
  api = fakeApi(null, { setup: setupWith(turnOf(null, reply)) })
  vi.stubGlobal('fetch', api.fetch)
  render(<SetupSection project={SET_UP} />)
  const dialog = await screen.findByRole('dialog', { name: 'Set up dev skills' })

  return { dialog, draft: await within(dialog).findByRole('region', { name: 'Setup draft' }) }
}
const rowsOf = (table: HTMLElement) => within(table).getAllByRole('row').map(one => one.textContent)

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('the draft shows each file as a diff against the file as it is now, a new file as all additions, and lists each command', async () => {
  const { draft } = await openAt(drafted(DRAFT))

  expect(rowsOf(within(draft).getByRole('table', { name: 'Changes to CLAUDE.md' }))).toEqual(['11 # App', '22 ', '33 Notes.', '4+', '5+## Agent skills'])
  expect(rowsOf(within(draft).getByRole('table', { name: 'New file docs/agents/triage-labels.md' }))).toEqual(['1+# Triage labels', '2+', '3+- needs-triage'])
  const commands = within(draft).getByRole('list', { name: 'Commands' })

  expect(within(commands).getAllByRole('listitem').map(one => one.textContent)).toEqual(['gh label create needs-triage', 'git remote add origin https://github.com/acme/app.git'])
  expect(draft).toHaveTextContent(/uncommitted/)
})

test('Approve sends the draft on screen for its writes, and the modal says they are being made', async () => {
  const { draft } = await openAt(drafted(DRAFT))
  const u = user()

  await u.click(within(draft).getByRole('button', { name: 'Approve and write' }))
  await waitFor(() => expect(api.to('setup-writes')).toEqual([{ id: 'setup-1', round: 1, isBillingAccepted: false }]))
  expect(api.sent.find(one => one.path.endsWith('/setup-writes'))?.path).toBe('/_/api/projects/app/project/setup/run/setup-writes')
  expect(await within(draft).findByText(/is making the approved writes/)).toBeTruthy()
  expect(within(draft).queryByRole('button', { name: 'Approve and write' })).toBeNull()
})

test('Revise goes through the Side chat, and the whole revised draft replaces the old one, with a fresh Approve', async () => {
  const { draft } = await openAt(drafted(DRAFT))
  const u = user()

  await u.click(within(draft).getByRole('button', { name: 'Revise' }))
  await u.type(within(draft).getByRole('textbox', { name: 'What to change' }), 'No remote, please.')
  await u.click(within(draft).getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(api.to('reply')).toHaveLength(1))
  expect(api.to('reply')[0]).toMatchObject({ id: 'setup-1', round: 1, text: 'No remote, please.' })
  expect(await within(draft).findByText(/is revising the draft/)).toBeTruthy()
  expect(within(draft).queryByRole('button', { name: 'Approve and write' })).toBeNull()

  api.replySetup(drafted({ ...DRAFT, commands: [['gh', 'label', 'create', 'needs-triage']] }))
  await act(() => vi.advanceTimersByTimeAsync(1100))
  await waitFor(() => expect(within(within(draft).getByRole('list', { name: 'Commands' })).getAllByRole('listitem')).toHaveLength(1))
  expect(draft).not.toHaveTextContent('git remote add')

  await u.click(within(draft).getByRole('button', { name: 'Approve and write' }))
  // Approve names the Round of the revised draft.
  await waitFor(() => expect(api.to('setup-writes')).toEqual([{ id: 'setup-1', round: 2, isBillingAccepted: false }]))
})

test('a draft with no command says so, and a Round of questions shows no draft', async () => {
  const { draft } = await openAt(drafted({ ...DRAFT, commands: [] }))

  expect(draft).toHaveTextContent('It runs no command.')
  cleanup()
  sessionStorage.clear()
  api = fakeApi(null, { setup: setupWith(turnOf(null, { message: '', evidence: [], isFinished: false, questions: [], info: '' })) })
  vi.stubGlobal('fetch', api.fetch)
  sessionStorage.setItem('setup-open:app', '1')
  render(<SetupSection project={SET_UP} />)
  const dialog = await screen.findByRole('dialog', { name: 'Set up dev skills' })

  await within(dialog).findByRole('region', { name: 'Rounds' })
  expect(within(dialog).queryByRole('region', { name: 'Setup draft' })).toBeNull()
})
