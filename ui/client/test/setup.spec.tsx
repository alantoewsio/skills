// The Status page's setup button and the Setup run's modal (#96), over a
// fake API: the button's three states, the modal's Rounds and Side chat,
// closing without stopping, resuming (after a reload too) and Stop.
import * as React from 'react'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { SetupSection } from '../setup.tsx'
import { ask, fakeApi, PROJECT, roundOf, setupWith, turnOf } from './fake-api.ts'
import type { Project, SkillRun } from '../../server/types.ts'

const PROBLEM = 'No docs/agents/issue-tracker.md here. Run /setup-dev-skills first.'
const BROKEN = { ...PROJECT, trackerProblem: PROBLEM } as Project
const SET_UP = { ...PROJECT, trackerProblem: null } as Project
const FINDINGS = 'Found **origin** at github.com/acme/app.'
const ROUND_1 = roundOf(FINDINGS, ask('Q1', 'Issue tracker', { recommended: 'GitHub' }), ask('Q2', 'Releases repo', { recommended: 'This repo' }))

let api: ReturnType<typeof fakeApi>
const user = () => userEvent.setup()

const mount = (project: Project, setup: SkillRun | null = null) => {
  api = fakeApi(null, { setup })
  vi.stubGlobal('fetch', api.fetch)

  return render(<SetupSection project={project} />)
}

const starts = () => api.sent.filter(one => one.method === 'POST' && one.path === '/_/api/projects/app/runs')
const modal = () => screen.findByRole('dialog', { name: 'Set up dev skills' })
// The setup button on the page, not one inside the modal.
const button = (name: string | RegExp) => screen.findByRole('button', { name })

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('with a tracker problem and no Setup run, a primary Set up dev skills sits beside the problem', async () => {
  mount(BROKEN)
  const setUp = await button('Set up dev skills')
  const notice = screen.getByText(PROBLEM)

  expect(setUp).toHaveClass('btn-primary')
  expect(notice.closest('.setup')).toContainElement(setUp)
})

test('with no tracker problem and no unfinished run, a quiet Re-run setup', async () => {
  mount(SET_UP, { ...setupWith(turnOf(null, { ...ROUND_1, questions: [], isFinished: true })), state: 'finished' })
  const again = await button('Re-run setup')

  expect(again).not.toHaveClass('btn-primary')
  expect(screen.queryByText(PROBLEM)).toBeNull()
})

test('while a Setup run is unfinished the button reads Setup in progress: resume, whatever the tracker says', async () => {
  mount(BROKEN, setupWith(turnOf(null, ROUND_1)))
  expect(await button('Setup in progress: resume')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Set up dev skills' })).toBeNull()
  cleanup()
  mount(SET_UP, setupWith(turnOf(null, null)))
  expect(await button('Setup in progress: resume')).toBeTruthy()
})

test('Set up dev skills starts a Setup run and opens it in the modal, with the Side chat and the Rounds', async () => {
  mount(BROKEN)
  const u = user()

  await u.click(await button('Set up dev skills'))
  await waitFor(() => expect(starts()).toHaveLength(1))
  expect(starts()[0]?.body).toEqual({ skill: 'setup', isBillingAccepted: false })
  const dialog = await modal()

  expect(within(dialog).getByRole('region', { name: 'Rounds' })).toBeTruthy()
  expect(within(dialog).getByRole('region', { name: 'Side chat' })).toBeTruthy()
  expect(within(dialog).getByText(/is reading the project/)).toBeTruthy()
  api.replySetup(ROUND_1)
  await act(() => vi.advanceTimersByTimeAsync(1100))
  await within(dialog).findByText('Issue tracker')
  expect(within(within(dialog).getByRole('region', { name: 'Side chat' })).getByText('origin', { selector: 'strong' })).toBeTruthy()
})

test('the modal takes each answer by recommendation or in the user’s own words', async () => {
  mount(BROKEN, setupWith(turnOf(null, ROUND_1)))
  const u = user()

  await u.click(await button('Setup in progress: resume'))
  const dialog = await modal()
  const rounds = within(dialog).getByRole('region', { name: 'Rounds' })

  await u.click(await within(dialog).findByRole('checkbox', { name: 'Accept Q1' }))
  await u.click(within(dialog).getByRole('button', { name: /^Q2 / }))
  await u.type(within(dialog).getByRole('textbox', { name: 'Your answer to Q2' }), 'acme/releases')
  await u.click(within(rounds).getByRole('button', { name: 'Submit' }))
  await waitFor(() => expect(api.to('answer')).toHaveLength(1))
  expect(api.to('answer')[0]).toMatchObject({ id: 'setup-1', round: 1, answers: [{ kind: 'accepted' }, { kind: 'text', text: 'acme/releases' }] })
  expect(api.sent.find(one => one.path.endsWith('/run/answer'))?.path).toBe('/_/api/projects/app/project/setup/run/answer')
  // Resuming started nothing new.
  expect(starts()).toHaveLength(0)
})

test('closing the modal leaves the run going; the button resumes it where it was', async () => {
  mount(BROKEN)
  const u = user()

  await u.click(await button('Set up dev skills'))
  await modal()
  api.replySetup(ROUND_1)
  await act(() => vi.advanceTimersByTimeAsync(1100))
  await screen.findByText('Issue tracker')
  await u.click(within(await modal()).getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(api.to('stop')).toHaveLength(0)
  await u.click(await button('Setup in progress: resume'))
  expect(within(await modal()).getByText('Issue tracker')).toBeTruthy()
  expect(starts()).toHaveLength(1)
})

test('after a reload the modal opens again where it was, and once closed the button still resumes it', async () => {
  const page = mount(BROKEN, setupWith(turnOf(null, ROUND_1)))
  const u = user()

  await u.click(await button('Setup in progress: resume'))
  await modal()
  page.unmount()
  render(<SetupSection project={BROKEN} />)
  expect(within(await modal()).getByText('Issue tracker')).toBeTruthy()
  await u.click(within(await modal()).getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  cleanup()
  render(<SetupSection project={BROKEN} />)
  expect(await button('Setup in progress: resume')).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(starts()).toHaveLength(0)
})

test('Stop inside the modal asks first, ends the run, and the button goes back to its setup state', async () => {
  mount(BROKEN, setupWith(turnOf(null, ROUND_1)))
  const u = user()

  await u.click(await button('Setup in progress: resume'))
  const dialog = await modal()

  await u.click(within(dialog).getByRole('button', { name: 'Stop' }))
  await u.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Keep going' }))
  expect(api.to('stop')).toHaveLength(0)
  await u.click(within(dialog).getByRole('button', { name: 'Stop' }))
  await u.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Stop setup' }))
  await waitFor(() => expect(api.to('stop')).toEqual([{ id: 'setup-1' }]))
  expect(await within(dialog).findByText(/This setup was stopped/)).toBeTruthy()
  expect(within(dialog).queryByRole('button', { name: 'Stop' })).toBeNull()
  await u.click(within(await modal()).getByRole('button', { name: 'Close' }))
  expect(await button('Set up dev skills')).toBeTruthy()
})
