// The Tickets stage in the flyout (Stage panels Interaction spec, on Idea
// #8): Break into tickets on the Shared understanding card, the board of
// proposed tickets by dependency wave, each card opening to its body, with
// Approve and Revise, and the tickets once created.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { GroomingFlyout } from '../flyout.tsx'
import { TICKETS_ROUND_1, TICKETS_SUMMARY } from '../../server/test/grilling-rounds.ts'
import type { Answer, ProposedTicket, RunReply, RunTurn } from '../../server/types.ts'
import { fakeApi, IDEA, PROJECT, runWith, turnOf } from './fake-api.ts'
import { openStage } from './stages.ts'

let api: ReturnType<typeof fakeApi>

const YES: Answer = { kind: 'accepted' }
const asReply = (raw: object): RunReply => ({ message: '', evidence: [], ...(raw as Omit<RunReply, 'message' | 'evidence'>) }) as RunReply
const ROUND_1 = asReply({ ...TICKETS_ROUND_1, questions: TICKETS_ROUND_1.questions.map(question => ({ ...question, change: null })) })
const SUMMED = [turnOf(null, ROUND_1), turnOf([YES, YES, YES], asReply(TICKETS_SUMMARY))]

const ticket = (key: string, title: string, wave: number, blockedBy: string[] = []): ProposedTicket => ({ key, title, body: `## What to build\n\n**${title}**, end to end.`, blockedBy, wave })
const TICKETS = [ticket('T1', 'Local store', 1), ticket('T2', 'Sync queue', 2, ['T1']), ticket('T3', 'Offline banner', 2, ['T1'])]
const BOARD: RunTurn = { ...turnOf(null, asReply({ info: 'Three tickets.', isFinished: false, questions: [], summary: null, tickets: TICKETS })), step: 'tickets' }

const mount = (...turns: RunTurn[]) => {
  api = fakeApi(runWith(...turns))
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={() => undefined} />)
}

const user = () => userEvent.setup({ advanceTimers: ms => vi.advanceTimersByTime(ms) })
const panel = () => screen.findByRole('region', { name: 'Tickets' })
const poll = () => act(() => vi.advanceTimersByTimeAsync(1500))

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('with no spec, the switch stands for the tickets too: its default for a Cross-layer change, and flipped', async () => {
  for (const [layers, isFlipped, isVisual] of [[['Client', 'Server'], false, true], [['Client', 'Server'], true, false], [['Server'], true, true]] as const) {
    mount(turnOf(null, ROUND_1), turnOf([YES, YES, YES], asReply({ ...TICKETS_SUMMARY, layers, isCrossLayer: layers.length > 1 })))
    await screen.findByRole('region', { name: 'Shared understanding' })
    const rounds = screen.getByRole('region', { name: 'Rounds' })
    const toggle = within(rounds).getByRole('switch', { name: 'Include architecture visuals' })

    if (isFlipped) {
      await user().click(toggle)
    }

    await user().click(within(rounds).getByRole('button', { name: 'Break into tickets' }))
    expect(api.to('tickets')).toEqual([{ id: 'run-1', round: 2, isBillingAccepted: false, isVisual }])
    cleanup()
  }
})

test('Break into tickets runs the tickets step and shows the Tickets stage while it works', async () => {
  mount(...SUMMED)
  // The card's next stages are pinned to the foot of the Rounds section.
  await screen.findByRole('region', { name: 'Shared understanding' })

  await user().click(within(screen.getByRole('region', { name: 'Rounds' })).getByRole('button', { name: 'Break into tickets' }))

  expect(api.to('tickets')).toEqual([{ id: 'run-1', round: 2, isBillingAccepted: false, isVisual: false }])
  const shown = await panel()

  expect(within(shown).getByRole('status')).toHaveTextContent(/breaking the work into tickets/)
  expect(screen.getByRole('button', { name: 'Tickets' })).toHaveAttribute('aria-current', 'step')
})

test('the board shows the tickets by dependency wave, each card opening to its body', async () => {
  mount(...SUMMED, BOARD)
  await openStage('Tickets', user())
  const shown = await panel()
  // The board renders from the run: wait for both waves, not for a time.
  const waves = await waitFor(() => {
    const found = within(shown).getAllByRole('group')

    expect(found).toHaveLength(2)

    return found
  })

  expect(waves.map(wave => within(wave).getByRole('heading').textContent)).toEqual(['Wave 1', 'Wave 2'])
  expect(within(waves[1]!).getAllByRole('button').map(button => button.textContent)).toEqual(['T2 Sync queue', 'T3 Offline banner'])
  expect(within(shown).queryByText('Sync queue, end to end.', { exact: false })).toBeNull()

  const trigger = within(waves[1]!).getByRole('button', { name: 'T2 Sync queue' })

  await user().click(trigger)
  expect(trigger).toHaveAttribute('aria-expanded', 'true')
  expect(within(shown).getByText('Sync queue', { selector: 'strong' })).toBeVisible()
  expect(within(shown).getByText(/Blocked by T1/)).toBeTruthy()
})

test('Approve creates the tickets on the board', async () => {
  mount(...SUMMED, BOARD)
  await openStage('Tickets', user())
  const shown = await panel()

  await user().click(within(shown).getByRole('button', { name: 'Approve and create' }))

  expect(api.to('create-tickets')).toEqual([{ id: 'run-1', round: 3, isBillingAccepted: false }])
  expect(within(shown).getByRole('status')).toHaveTextContent(/creating the tickets/)
  expect(within(shown).queryByRole('button', { name: 'Approve and create' })).toBeNull()
})

test('Revise sends what to change to the grooming conversation, and the revised board replaces the old', async () => {
  mount(...SUMMED, BOARD)
  await openStage('Tickets', user())
  const shown = await panel()
  const typing = user()

  await typing.click(within(shown).getByRole('button', { name: 'Revise' }))
  const field = within(shown).getByRole('textbox', { name: 'What to change' })

  expect(field).toHaveFocus()
  await typing.type(field, 'Merge T2 into T1.')
  await typing.click(within(shown).getByRole('button', { name: 'Send' }))

  expect(api.to('reply')).toEqual([{ id: 'run-1', round: 3, text: 'Merge T2 into T1.', answers: [], isBillingAccepted: false }])

  api.reply(asReply({ info: 'Merged.', isFinished: false, questions: [], summary: null, tickets: [ticket('T1', 'Local store and sync', 1)] }))
  await poll()

  expect(await within(shown).findByRole('button', { name: 'T1 Local store and sync' })).toBeTruthy()
  expect(within(shown).queryByRole('button', { name: 'T2 Sync queue' })).toBeNull()
})

test('created tickets say so, with what GitHub shows, and offer no Approve', async () => {
  const created: RunTurn = {
    ...turnOf(null, asReply({ info: 'Published #101 to #103.', isFinished: true, questions: [], summary: null, tickets: null })),
    step: 'create-tickets',
    change: { kind: 'idea-status', idea: IDEA, from: 'grooming', to: 'has-tickets' },
    written: { idea: { statuses: ['has-tickets'], isOpen: true, linked: [101, 102, 103] }, error: null, isAsAccepted: true },
  }

  mount(...SUMMED, BOARD, created)
  await openStage('Tickets', user())
  const shown = await panel()

  expect(within(shown).getByText('created')).toBeTruthy()
  expect(shown).toHaveTextContent('#42 is now has-tickets, linking #101, #102, #103.')
  expect(within(shown).queryByRole('button', { name: 'Approve and create' })).toBeNull()
  expect(within(shown).getByRole('button', { name: 'T1 Local store' })).toBeTruthy()
})

test('tickets created with no spec show the pull request of the mapped model, with Retry merge when it did not merge', async () => {
  const created: RunTurn = {
    ...turnOf(null, asReply({ info: 'Published #101 to #103.', isFinished: true, questions: [], summary: null, tickets: null })),
    step: 'create-tickets',
    change: { kind: 'idea-status', idea: IDEA, from: 'grooming', to: 'has-tickets' },
    written: { idea: { statuses: ['has-tickets'], isOpen: true, linked: [101, 102, 103] }, error: null, isAsAccepted: true },
    docs: { files: ['docs/architecture/model.json'], pr: { number: 77, url: 'https://github.com/acme/app/pull/77' }, isMerged: false, error: 'its checks failed' },
  }

  mount(...SUMMED, BOARD, created)
  await openStage('Tickets', user())
  const shown = await panel()
  const alert = within(shown).getByRole('alert')

  expect(alert).toHaveTextContent('its checks failed')
  expect(alert).toHaveTextContent(/tickets are created all the same/)
  await user().click(within(alert).getByRole('button', { name: 'Retry merge' }))

  expect(api.to('merge-docs')).toEqual([{ id: 'run-1', round: 4 }])
  expect(await within(shown).findByText(/merged/)).toBeTruthy()
})

test('the Tickets stage stays disabled on the rail until the work is broken into tickets', async () => {
  mount(...SUMMED)
  await screen.findByRole('region', { name: 'Shared understanding' })

  expect(screen.getByRole('button', { name: 'Tickets' })).toBeDisabled()
})

test('a board arriving moves no focus', async () => {
  mount(...SUMMED, { ...turnOf(null, null), step: 'tickets' })
  await openStage('Tickets', user())
  await panel()
  const focused = document.activeElement

  api.reply(BOARD.reply!)
  await poll()
  await within(await panel()).findByRole('button', { name: 'Approve and create' })

  expect(document.activeElement).toBe(focused)
})
