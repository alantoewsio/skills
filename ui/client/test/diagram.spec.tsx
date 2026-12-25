// The diagrams of a visual spec and tickets in the flyout: the Spec stage
// shows the change overlay inline at its top, and the Tickets stage the
// Issue board, each in an embedded frame with a link that opens it full
// size. A stage with no diagram shows none.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { GroomingFlyout } from '../flyout.tsx'
import { TICKETS_ROUND_1, TICKETS_SUMMARY } from '../../server/test/grilling-rounds.ts'
import type { Answer, DiagramWritten, RunReply, RunTurn } from '../../server/types.ts'
import { fakeApi, IDEA, PROJECT, runWith, turnOf } from './fake-api.ts'
import { openStage } from './stages.ts'

const YES: Answer = { kind: 'accepted' }
const asReply = (raw: object): RunReply => ({ message: '', evidence: [], ...(raw as Omit<RunReply, 'message' | 'evidence'>) }) as RunReply
const ROUND_1 = asReply({ ...TICKETS_ROUND_1, questions: TICKETS_ROUND_1.questions.map(question => ({ ...question, change: null })) })
const SUMMED = [turnOf(null, ROUND_1), turnOf([YES, YES, YES], asReply({ ...TICKETS_SUMMARY, layers: ['Client', 'Server'], isCrossLayer: true }))]

const SPEC = { title: 'Offline mode', body: '## Problem Statement\n\nWork offline.' }
const written = (view: DiagramWritten['view'], problems: string[] = []): DiagramWritten => ({ view, problems, error: null })
const DRAFT: RunTurn = { ...turnOf(null, asReply({ info: 'The spec.', isFinished: false, questions: [], summary: null, tickets: null, spec: SPEC })), step: 'spec', isVisual: true }
const BOARD: RunTurn = {
  ...turnOf(null, asReply({ info: 'One ticket.', isFinished: false, questions: [], summary: null, tickets: [{ key: 'T1', title: 'Local store', body: 'Store it.', blockedBy: [], wave: 1 }] })),
  step: 'tickets',
  isVisual: true,
}
const PAGES = '/_/api/projects/app/ideas/42/run/diagrams'

const mount = (...turns: RunTurn[]) => {
  vi.stubGlobal('fetch', fakeApi(runWith(...turns)).fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={() => undefined} />)
}

const user = () => userEvent.setup({ advanceTimers: ms => vi.advanceTimersByTime(ms) })
const stage = async (name: 'Spec' | 'Tickets') => {
  await openStage(name, user())

  return screen.findByRole('region', { name })
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('the Spec stage shows the change overlay inline at its top, with a link that opens it full size', async () => {
  mount(...SUMMED, { ...DRAFT, diagram: written('overlay') })
  const shown = await stage('Spec')
  const figure = within(shown).getByRole('figure', { name: 'Change overlay' })
  const frame = within(figure).getByTitle('Change overlay')

  expect(frame.tagName).toBe('IFRAME')
  // Its scripts run, with an opaque origin; `v` reloads it when it is rewritten.
  expect(frame).toHaveAttribute('sandbox', 'allow-scripts')
  expect(frame).toHaveAttribute('src', `${PAGES}/overlay?v=2`)
  const link = within(figure).getByRole('link', { name: /Open the change overlay full size/ })

  expect(link).toHaveAttribute('href', `${PAGES}/overlay`)
  expect(link).toHaveAttribute('target', '_blank')
  // At the top: before the draft.
  expect(figure.compareDocumentPosition(within(shown).getByRole('article', { name: 'Spec draft' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(within(shown).queryByRole('figure', { name: 'Issue board' })).toBeNull()
})

test('the Tickets stage shows the Issue board the same way, and not the overlay', async () => {
  mount(...SUMMED, { ...DRAFT, diagram: written('overlay') }, { ...BOARD, diagram: written('board') })
  const shown = await stage('Tickets')
  const figure = within(shown).getByRole('figure', { name: 'Issue board' })

  expect(within(figure).getByTitle('Issue board')).toHaveAttribute('src', `${PAGES}/board?v=3`)
  expect(within(figure).getByRole('link', { name: /Open the Issue board full size/ })).toHaveAttribute('href', `${PAGES}/board`)
  expect(within(shown).queryByRole('figure', { name: 'Change overlay' })).toBeNull()
})

test('a revised diagram reloads the frame, and a fix of it runs as the stage revising', async () => {
  const fixing: RunTurn = { ...turnOf(null, null), step: 'fix-diagram', fixes: 'spec', stage: 'spec' }

  mount(...SUMMED, { ...DRAFT, diagram: written('overlay', ['Delta modifies unknown "ghost"']) }, fixing)
  const shown = await stage('Spec')

  expect(within(shown).getByRole('status')).toHaveTextContent(/fixing the diagram/)
  expect(within(shown).getByTitle('Change overlay')).toHaveAttribute('src', `${PAGES}/overlay?v=2`)
  cleanup()

  mount(...SUMMED, { ...DRAFT, diagram: written('overlay') }, { ...turnOf(null, asReply({ info: 'Fixed.', isFinished: false, questions: [], summary: null, tickets: null })), step: 'fix-diagram', fixes: 'spec', diagram: written('overlay') })
  expect(within(await stage('Spec')).getByTitle('Change overlay')).toHaveAttribute('src', `${PAGES}/overlay?v=3`)
})

test('stages with no diagram show none', async () => {
  mount(...SUMMED, { ...DRAFT, isVisual: false }, { ...BOARD, isVisual: false })

  expect(within(await stage('Spec')).queryByRole('figure')).toBeNull()
  expect(within(await stage('Tickets')).queryByRole('figure')).toBeNull()
  expect(document.querySelector('iframe')).toBeNull()
})

test('a plain re-run after a visual one shows no diagram: only that of the current draft', async () => {
  mount(...SUMMED, { ...DRAFT, diagram: written('overlay') }, { ...BOARD, diagram: written('board') }, { ...BOARD, isVisual: false }, { ...DRAFT, isVisual: false })

  expect(within(await stage('Spec')).queryByRole('figure')).toBeNull()
  expect(within(await stage('Tickets')).queryByRole('figure')).toBeNull()
})
