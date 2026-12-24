// The end of grilling in the flyout: the "Shared understanding" card pinned
// above the Rounds, revised through the Side chat, offering the next stages
// (Stage panels Interaction spec, on Idea #8). The replies are the grilling
// corpus fixtures the server's tests use.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { GroomingFlyout } from '../flyout.tsx'
import { TICKETS_ROUND_1, TICKETS_ROUND_2, TICKETS_SUMMARY, TICKETS_SUMMARY_REVISED } from '../../server/test/grilling-rounds.ts'
import type { Answer, RunReply } from '../../server/types.ts'
import { fakeApi, IDEA, PROJECT, runWith, turnOf } from './fake-api.ts'

let api: ReturnType<typeof fakeApi>

const YES: Answer = { kind: 'accepted' }
const asReply = (raw: object): RunReply => ({ message: '', evidence: [], ...(raw as Omit<RunReply, 'message' | 'evidence'>) }) as RunReply
const ROUND_1 = asReply({ ...TICKETS_ROUND_1, questions: TICKETS_ROUND_1.questions.map(question => ({ ...question, change: null })) })
const ROUND_2 = asReply({ ...TICKETS_ROUND_2, questions: TICKETS_ROUND_2.questions.map(question => ({ ...question, change: null })) })
const rounds = () => [turnOf(null, ROUND_1), turnOf([YES, YES, YES], ROUND_2)]

const mount = (...turns: ReturnType<typeof turnOf>[]) => {
  api = fakeApi(runWith(...turns))
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={() => undefined} />)
}

const card = () => screen.findByRole('region', { name: 'Shared understanding' })

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('a summary shows as the Shared understanding card, pinned above the Rounds', async () => {
  mount(...rounds(), turnOf([YES, YES], asReply(TICKETS_SUMMARY)))
  const shown = await card()
  const section = screen.getByRole('region', { name: 'Rounds' })

  expect(within(shown).getByRole('heading', { name: 'Shared understanding' })).toBeTruthy()
  expect(shown).toHaveTextContent("Which tickets are shown. An Idea's tickets are the issues it links")
  expect(within(shown).getByText('Which tickets are shown.').tagName).toBe('STRONG')
  // Above every Round of the section.
  const pastRound = within(section).getByText(/^Round 1:/)

  expect(shown.compareDocumentPosition(pastRound) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(within(shown).getByText(/Side chat/)).toBeTruthy()
})

test('the card offers Prototype, Write the spec, Break into tickets and Build it', async () => {
  mount(...rounds(), turnOf([YES, YES], asReply(TICKETS_SUMMARY)))
  await card()
  // Its next stages are pinned to the foot of the Rounds section.
  const foot = screen.getByRole('region', { name: 'Rounds' }).querySelector<HTMLElement>('.section-foot')!

  expect(within(foot).getAllByRole('button').map(button => button.textContent)).toEqual(['Prototype', 'Write the spec', 'Break into tickets', 'Build it'])
})

test('a revision from the Side chat replaces the summary; a reply that only talks keeps it', async () => {
  const revised = { ...turnOf(null, asReply(TICKETS_SUMMARY_REVISED)), aside: { text: "A cycle mustn't break the table.", round: 3 } }
  const talked = { ...turnOf(null, asReply({ info: 'Glad it reads right.', isFinished: false, questions: [], summary: null })), aside: { text: 'Thanks.', round: 4 } }

  mount(...rounds(), turnOf([YES, YES], asReply(TICKETS_SUMMARY)), revised, talked)
  const shown = await card()

  expect(shown).toHaveTextContent("Cycles. A cycle in the blocked-by links doesn't break the table")
  expect(screen.getAllByRole('region', { name: 'Shared understanding' })).toHaveLength(1)
})

test('no card while the Rounds go on', async () => {
  mount(...rounds())
  await screen.findByText('Drop the per-ticket diff')

  expect(screen.queryByRole('region', { name: 'Shared understanding' })).toBeNull()
})

test('the card arriving moves no focus', async () => {
  mount(...rounds(), turnOf([YES, YES], null))
  await screen.findByText(/^Round 2:/)
  const focused = document.activeElement

  api.reply(asReply(TICKETS_SUMMARY))
  await act(() => vi.advanceTimersByTimeAsync(1500))
  await waitFor(async () => expect(await card()).toBeTruthy())

  expect(document.activeElement).toBe(focused)
})
