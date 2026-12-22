// UAT in the flyout (Stage panels Interaction spec, on Idea #8, ticket #85):
// with the Build's pull request open, Generate test plan runs in the Build
// conversation, the plan shows as a checklist with Pass and Fail per step and
// a note on failure, and Send failures to Build sends the failed steps back.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { GroomingFlyout } from '../flyout.tsx'
import type { RunReply, SkillRun, UatPlan } from '../../server/types.ts'
import { fakeApi, IDEA, PROJECT, runWith, turnOf } from './fake-api.ts'

let api: ReturnType<typeof fakeApi>

const done = (message: string): RunReply => ({ message, evidence: [], isFinished: true, questions: [] })
const PR = { number: 90, url: 'https://github.com/acme/app/pull/90' }

const BUILT: SkillRun = {
  ...runWith(turnOf(null, done('Built, and pull request #90 is open.'))),
  id: 'build-1',
  skill: 'build',
  worktree: { path: '/data/worktrees/0123456789abcdef/build-idea-42', branch: 'build/idea-42', base: 'a1b2c3d' },
  pr: PR,
}

const PLAN: UatPlan = {
  comment: 777,
  url: `${PR.url}#issuecomment-777`,
  steps: [
    { n: 1, area: 'Offline banner', action: 'Turn the network off', expected: 'a banner says you are offline', checks: '#65 story 3', result: null, note: '' },
    { n: 2, area: 'Offline banner', action: 'Edit a note offline', expected: 'the edit is kept', checks: '#65 story 4', result: null, note: '' },
    { n: 3, area: 'Sync', action: 'Turn the network on', expected: 'the edit syncs within a minute', checks: '#65 story 5', result: null, note: '' },
  ],
  covered: ['Queueing edits while offline: `src/queue.test.ts`'],
}

const mount = (run: SkillRun = BUILT) => {
  api = fakeApi(run, { harness: 'claude' })
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={() => undefined} />)
}

const rail = () => screen.getByRole('navigation', { name: 'Stages' })

const openUat = async () => {
  await waitFor(() => expect(within(rail()).getByRole('button', { name: 'UAT' })).toBeEnabled())
  await userEvent.click(within(rail()).getByRole('button', { name: 'UAT' }))

  return screen.findByRole('region', { name: 'UAT' })
}

// Polling is every second while the run works.
const tick = () => act(() => vi.advanceTimersByTimeAsync(1100))

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('the UAT stage is reached only once the Build has opened its pull request', async () => {
  mount({ ...BUILT, pr: null })
  await screen.findByRole('region', { name: 'Build' })

  expect(within(rail()).getByRole('button', { name: 'UAT' })).toBeDisabled()
})

test('Generate test plan runs in the Build conversation, and the plan shows as a checklist', async () => {
  mount()
  const panel = await openUat()

  expect(panel).toHaveTextContent('No test plan yet.')
  await userEvent.click(within(panel).getByRole('button', { name: 'Generate test plan' }))

  expect(api.to('uat-plan')).toEqual([{ id: 'build-1', round: 1, isBillingAccepted: false }])
  expect(await within(panel).findByText(/is writing the test plan/)).toBeTruthy()
  expect(within(rail()).getByRole('button', { name: 'UAT' }).querySelector('.pulse')).not.toBeNull()

  api.plan = PLAN
  api.reply(done('The UAT plan is on pull request #90: 3 steps.'))
  await tick()

  const step = await within(panel).findByRole('listitem', { name: 'Step 2: Edit a note offline' })

  expect(within(panel).getByRole('region', { name: 'Offline banner' })).toBeTruthy()
  expect(within(panel).getByRole('region', { name: 'Sync' })).toBeTruthy()
  expect(step).toHaveTextContent('Expected: the edit is kept')
  expect(step).toHaveTextContent('Checks: #65 story 4')
  expect(within(step).getByRole('button', { name: 'Pass' })).toHaveAttribute('aria-pressed', 'false')
  expect(within(panel).getByRole('link', { name: 'its UAT plan comment' })).toHaveAttribute('href', PLAN.url)
  expect(within(panel).getByRole('button', { name: 'Send failures to Build' })).toBeDisabled()
})

test('Pass and Fail edit the pull request comment, and a failure takes a note', async () => {
  mount()
  api.plan = PLAN
  const panel = await openUat()
  const first = await within(panel).findByRole('listitem', { name: 'Step 1: Turn the network off' })

  await userEvent.click(within(first).getByRole('button', { name: 'Pass' }))
  await waitFor(() => expect(within(first).getByRole('button', { name: 'Pass' })).toHaveAttribute('aria-pressed', 'true'))

  const second = within(panel).getByRole('listitem', { name: 'Step 2: Edit a note offline' })

  await userEvent.click(within(second).getByRole('button', { name: 'Fail' }))
  const note = await within(second).findByRole('textbox', { name: 'What went wrong in step 2' })

  await waitFor(() => expect(note).toHaveFocus())
  await userEvent.type(note, 'The edit was lost on reload{Enter}')

  expect(api.to('uat-step')).toEqual([
    { id: 'build-1', step: 1, result: 'pass', note: '' },
    { id: 'build-1', step: 2, result: 'fail', note: '' },
    { id: 'build-1', step: 2, result: 'fail', note: 'The edit was lost on reload' },
  ])
  await waitFor(() => expect(within(panel).getByText('1 passed, 1 failed, 1 to try')).toBeTruthy())
})

test('Left and Right move between Pass and Fail', async () => {
  mount()
  api.plan = PLAN
  const panel = await openUat()
  const first = await within(panel).findByRole('listitem', { name: 'Step 1: Turn the network off' })

  within(first).getByRole('button', { name: 'Pass' }).focus()
  await userEvent.keyboard('{ArrowRight}')
  expect(within(first).getByRole('button', { name: 'Fail' })).toHaveFocus()
  await userEvent.keyboard('{ArrowLeft}')
  expect(within(first).getByRole('button', { name: 'Pass' })).toHaveFocus()
})

test('Send failures to Build sends the failed steps back, and says the Idea is in development', async () => {
  mount()
  api.plan = { ...PLAN, steps: PLAN.steps.map(step => (step.n === 2 ? { ...step, result: 'fail', note: 'The edit was lost' } : step)) }
  const panel = await openUat()
  const send = await within(panel).findByRole('button', { name: 'Send failures to Build' })

  await waitFor(() => expect(send).toBeEnabled())
  await userEvent.click(send)

  expect(api.to('uat-failures')).toEqual([{ id: 'build-1', round: 1, isBillingAccepted: false }])
  expect(await within(panel).findByText(/Failures sent to Build/)).toHaveTextContent('development')
  expect(within(panel).getByRole('button', { name: 'Send failures to Build' })).toBeDisabled()
  // Build is the stage at work again.
  expect(within(rail()).getByRole('button', { name: 'Build' }).querySelector('.pulse')).not.toBeNull()
})
