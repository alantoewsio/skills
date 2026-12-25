// The Prototype stage in the flyout (Side chat and Stage panels Interaction
// specs, on Idea #8): Prototype on the Shared understanding card runs the
// prototype step; each page shows in the Side chat as a link that opens in
// the browser and a live, sandboxed thumbnail; the Prototype stage lists the
// pages, rejected ones marked, and once the spec starts, the ones kept on
// prototype/idea-<n> or why they couldn't be.
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { GroomingFlyout } from '../flyout.tsx'
import { TICKETS_ROUND_1, TICKETS_SUMMARY } from '../../server/test/grilling-rounds.ts'
import type { Answer, PageWritten, PrototypesKept, RunReply, RunTurn } from '../../server/types.ts'
import { fakeApi, IDEA, PROJECT, runWith, turnOf } from './fake-api.ts'
import { openStage } from './stages.ts'

let api: ReturnType<typeof fakeApi>

const YES: Answer = { kind: 'accepted' }
const asReply = (raw: object): RunReply => ({ message: '', evidence: [], ...(raw as Omit<RunReply, 'message' | 'evidence'>) }) as RunReply
const ROUND_1 = asReply({ ...TICKETS_ROUND_1, questions: TICKETS_ROUND_1.questions.map(question => ({ ...question, change: null })) })
const SUMMED = [turnOf(null, ROUND_1), turnOf([YES, YES, YES], asReply(TICKETS_SUMMARY))]
const QUIET = asReply({ info: 'Two takes on the board.', isFinished: false, questions: [], summary: null, tickets: null, spec: null })

const pageOf = (name: string, title: string, over: Partial<PageWritten> = {}): PageWritten => ({
  name,
  title,
  path: `.scratch/prototypes/idea-42/${name}.html`,
  isRejected: false,
  isWritten: true,
  error: null,
  ...over,
})
const BUILT: RunTurn = { ...turnOf(null, QUIET), step: 'prototype', pages: [pageOf('board', 'Board view'), pageOf('list', 'List view')] }
const REJECTED: RunTurn = {
  ...turnOf(null, asReply({ info: 'Dropped the list.', isFinished: false, questions: [], summary: null, tickets: null })),
  aside: { text: 'Drop the list.', round: 2 },
  pages: [pageOf('list', 'List view', { isRejected: true, isWritten: false })],
}
const URL_OF = (name: string) => `https://github.com/acme/app/blob/prototype/idea-42/.scratch/prototypes/idea-42/${name}.html`
const specWith = (kept: PrototypesKept): RunTurn => ({ ...turnOf(null, null), step: 'spec', kept })
const HREF = (name: string) => `/_/api/projects/app/ideas/${IDEA}/run/prototypes/${name}`

const mount = (...turns: RunTurn[]) => {
  api = fakeApi(runWith(...turns))
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={() => undefined} />)
}

const user = () => userEvent.setup({ advanceTimers: ms => vi.advanceTimersByTime(ms) })
const panel = () => screen.findByRole('region', { name: 'Prototype' })
const chat = () => screen.findByRole('region', { name: 'Side chat' })
const poll = () => act(() => vi.advanceTimersByTimeAsync(1500))
const rail = () => screen.getByRole('navigation', { name: 'Stages' })
const toPrototype = async () => {
  await openStage('Prototype', user())

  return panel()
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('Prototype on the Shared understanding runs the prototype step and shows the Prototype stage while it works', async () => {
  mount(...SUMMED)
  // The card's next stages are pinned to the foot of the Rounds section.
  await screen.findByRole('region', { name: 'Shared understanding' })

  await user().click(within(screen.getByRole('region', { name: 'Rounds' })).getByRole('button', { name: 'Prototype' }))

  expect(api.to('prototype')).toEqual([{ id: 'run-1', round: 2, isBillingAccepted: false }])
  const shown = await panel()

  expect(within(shown).getByRole('status')).toHaveTextContent(/building the prototypes/)
  expect(within(rail()).getByRole('button', { name: 'Prototype' })).toHaveAttribute('aria-current', 'step')
})

test('each page shows in the Side chat as a link that opens in the browser and a live thumbnail in a sandbox', async () => {
  mount(...SUMMED, BUILT)
  const side = await chat()
  const link = await within(side).findByRole('link', { name: /Board view/ })

  expect(link).toHaveAttribute('href', HREF('board'))
  expect(link).toHaveAttribute('target', '_blank')
  expect(link.getAttribute('rel')).toMatch(/noopener/)

  const frame = within(side).getByTitle('Board view')

  expect(frame.tagName).toBe('IFRAME')
  // Scripts run, in an opaque origin: never allow-same-origin.
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
  expect(frame.getAttribute('src')).toMatch(new RegExp(`^${HREF('board')}\\?v=\\d+$`))
  // The link is the one tab stop; the thumbnail is not.
  expect(frame).toHaveAttribute('tabindex', '-1')
  expect(within(side).getByRole('link', { name: /List view/ })).toHaveAttribute('href', HREF('list'))
})

test('the Prototype stage lists every page, the ones rejected in the Side chat marked, and says how to change them', async () => {
  mount(...SUMMED, BUILT, REJECTED)
  const shown = await toPrototype()
  const board = within(shown).getByRole('listitem', { name: 'Board view' })
  const list = within(shown).getByRole('listitem', { name: 'List view' })

  expect(within(board).getByText('in review')).toBeTruthy()
  expect(within(board).getByRole('link', { name: /Board view/ })).toHaveAttribute('href', HREF('board'))
  expect(within(list).getByText('rejected')).toBeTruthy()
  expect(shown).toHaveTextContent(/Side chat/)
  expect(shown).toHaveTextContent(/Write the spec keeps every prototype you have not rejected/)
  // The rejection shows in the Side chat too, in its group.
  const side = await chat()

  for (const head of within(side).getAllByRole('button', { expanded: false })) {
    await user().click(head)
  }

  expect(await within(side).findByText(/Rejected: List view/)).toBeTruthy()
})

test('once the spec starts, the kept pages link to their branch', async () => {
  mount(...SUMMED, BUILT, REJECTED, specWith({ branch: 'prototype/idea-42', pages: [{ name: 'board', title: 'Board view', url: URL_OF('board') }], commit: 'proto222', error: null }))
  const shown = await toPrototype()
  const board = within(shown).getByRole('listitem', { name: 'Board view' })

  expect(within(board).getByText('kept')).toBeTruthy()
  expect(within(board).getByRole('link', { name: /on prototype\/idea-42/ })).toHaveAttribute('href', URL_OF('board'))
  expect(within(within(shown).getByRole('listitem', { name: 'List view' })).getByText('rejected')).toBeTruthy()
})

test('prototypes that could not be kept say why', async () => {
  mount(...SUMMED, BUILT, specWith({ branch: 'prototype/idea-42', pages: [{ name: 'board', title: 'Board view', url: URL_OF('board') }], commit: null, error: "prototype/idea-42 couldn't be pushed (Permission denied)" }))
  const shown = await toPrototype()

  expect(within(shown).getByRole('alert')).toHaveTextContent(/Permission denied/)
})

test('the Prototype stage stays disabled on the rail until a prototype is asked for', async () => {
  mount(...SUMMED)
  await screen.findByRole('region', { name: 'Shared understanding' })

  expect(within(rail()).getByRole('button', { name: 'Prototype' })).toBeDisabled()
})

test('pages arriving move no focus', async () => {
  mount(...SUMMED, { ...turnOf(null, null), step: 'prototype' })
  await toPrototype()
  const focused = document.activeElement

  api.reply(QUIET)
  api.change(turn => {
    turn.pages = [pageOf('board', 'Board view')]
  })
  await poll()
  await within(await panel()).findByRole('listitem', { name: 'Board view' })

  expect(document.activeElement).toBe(focused)
})
