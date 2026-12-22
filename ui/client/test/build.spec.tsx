// Build it in the flyout (Stage panels Interaction spec, on Idea #8): it
// starts a Build run that goes on from grooming, shown as the next stage on
// the rail, with each permission prompt of its harness to allow or deny.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { GroomingFlyout } from '../flyout.tsx'
import { TICKETS_ROUND_1, TICKETS_SUMMARY } from '../../server/test/grilling-rounds.ts'
import type { HarnessId, RunReply } from '../../server/types.ts'
import { fakeApi, IDEA, PROJECT, runWith, turnOf } from './fake-api.ts'

let api: ReturnType<typeof fakeApi>

const asReply = (raw: object): RunReply => ({ message: '', evidence: [], ...(raw as Omit<RunReply, 'message' | 'evidence'>) }) as RunReply
const ROUND_1 = asReply({ ...TICKETS_ROUND_1, questions: TICKETS_ROUND_1.questions.map(question => ({ ...question, change: null })) })
const YES = { kind: 'accepted' as const }
const groomed = () => runWith(turnOf(null, ROUND_1), turnOf([YES, YES, YES], asReply(TICKETS_SUMMARY)))

const mount = (harness: HarnessId | null = null) => {
  api = fakeApi(groomed(), { harness })
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={() => undefined} />)
}

const buildIt = async () => {
  const card = await screen.findByRole('region', { name: 'Shared understanding' })

  return within(card).getByRole('button', { name: 'Build it' })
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

test('Build it starts a Build run and shows it as the stage after the Rounds', async () => {
  mount('claude')
  const rail = screen.getByRole('navigation', { name: 'Stages' })

  expect(within(rail).getByRole('button', { name: 'Build' })).toBeDisabled()
  await waitFor(async () => expect(await buildIt()).toBeEnabled())
  await userEvent.click(await buildIt())

  expect(api.sent.filter(one => one.method === 'POST' && one.path.endsWith('/runs')).map(one => one.body)).toEqual([{ skill: 'build', idea: IDEA, isBillingAccepted: false }])
  const panel = await screen.findByRole('region', { name: 'Build' })

  expect(within(rail).getByRole('button', { name: 'Build' })).toHaveAttribute('aria-current', 'step')
  expect(panel).toHaveTextContent('building in its own worktree')
  expect(panel).toHaveTextContent('build/idea-42')

  // The groom run it ended is still there, one stage back.
  await userEvent.click(within(rail).getByRole('button', { name: 'Rounds' }))
  expect(await screen.findByRole('region', { name: 'Shared understanding' })).toBeTruthy()
  expect(await buildIt()).toBeDisabled()
})

test('each permission prompt shows as a question, and Allow or Deny answers it', async () => {
  mount('claude')
  await waitFor(async () => expect(await buildIt()).toBeEnabled())
  await userEvent.click(await buildIt())
  await screen.findByRole('region', { name: 'Build' })

  api.ask({ id: 'p1', tool: 'Bash', text: 'Run the tests: npm test' })
  api.ask({ id: 'p2', tool: 'Write', text: 'src/offline.ts' })
  await tick()
  const first = await screen.findByRole('listitem', { name: 'Bash wants to: Run the tests: npm test' })
  const second = screen.getByRole('listitem', { name: 'Write wants to: src/offline.ts' })

  expect(screen.getByText('2 waiting on you')).toBeTruthy()
  await userEvent.click(within(first).getByRole('button', { name: 'Allow' }))
  await userEvent.click(within(second).getByRole('button', { name: 'Deny' }))

  expect(api.to('permit')).toEqual([
    { id: 'build-1', prompt: 'p1', allow: true },
    { id: 'build-1', prompt: 'p2', allow: false },
  ])
  await waitFor(() => expect(within(first).getByText('✓ Allowed')).toBeTruthy())
  expect(within(second).getByText('✗ Denied')).toBeTruthy()
})

test('on Codex, Build it is disabled and says why', async () => {
  mount('codex')
  await screen.findByRole('region', { name: 'Shared understanding' })
  const why = await screen.findByText(/Build isn't available on Codex/)
  const button = await buildIt()

  expect(button).toBeDisabled()
  expect(button).toHaveAttribute('aria-describedby', why.id)
})
