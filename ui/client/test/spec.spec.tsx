// The Spec stage in the flyout (Stage panels Interaction spec, on Idea #8):
// Write the spec on the Shared understanding card, the draft rendered with
// Approve and Revise, then the spec once published, with the glossary and
// ADR pull request merged, or failed with its reason and Retry merge.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { GroomingFlyout } from '../flyout.tsx'
import { TICKETS_ROUND_1, TICKETS_SUMMARY } from '../../server/test/grilling-rounds.ts'
import type { Answer, DocsLanding, RunReply, RunTurn } from '../../server/types.ts'
import { fakeApi, IDEA, PROJECT, runWith, turnOf } from './fake-api.ts'
import { openStage } from './stages.ts'

let api: ReturnType<typeof fakeApi>

const YES: Answer = { kind: 'accepted' }
const asReply = (raw: object): RunReply => ({ message: '', evidence: [], ...(raw as Omit<RunReply, 'message' | 'evidence'>) }) as RunReply
const ROUND_1 = asReply({ ...TICKETS_ROUND_1, questions: TICKETS_ROUND_1.questions.map(question => ({ ...question, change: null })) })
const SUMMED = [turnOf(null, ROUND_1), turnOf([YES, YES, YES], asReply(TICKETS_SUMMARY))]

const SPEC = { title: 'Offline mode', body: '## Problem Statement\n\nThe app needs **a network** to work.' }
const DRAFT: RunTurn = { ...turnOf(null, asReply({ info: 'The spec.', isFinished: false, questions: [], summary: null, tickets: null, spec: SPEC })), step: 'spec' }
const PR = { number: 77, url: 'https://github.com/acme/app/pull/77' }

const publishedWith = (docs: DocsLanding | null): RunTurn => ({
  ...turnOf(null, asReply({ info: 'Published #90.', isFinished: false, questions: [], summary: null, tickets: null })),
  step: 'create-spec',
  change: { kind: 'idea-status', idea: IDEA, from: 'grooming', to: 'has-spec' },
  written: { idea: { statuses: ['has-spec'], isOpen: true, linked: [90] }, error: null, isAsAccepted: true },
  docs,
})

const mount = (...turns: RunTurn[]) => {
  api = fakeApi(runWith(...turns))
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={() => undefined} />)
}

const user = () => userEvent.setup({ advanceTimers: ms => vi.advanceTimersByTime(ms) })
const panel = () => screen.findByRole('region', { name: 'Spec' })
const poll = () => act(() => vi.advanceTimersByTimeAsync(1500))
const toSpec = async () => {
  await openStage('Spec', user())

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

test('Write the spec runs the spec step and shows the Spec stage while it works', async () => {
  mount(...SUMMED)
  // The card's next stages are pinned to the foot of the Rounds section.
  await screen.findByRole('region', { name: 'Shared understanding' })

  await user().click(within(screen.getByRole('region', { name: 'Rounds' })).getByRole('button', { name: 'Write the spec' }))

  expect(api.to('spec')).toEqual([{ id: 'run-1', round: 2, isBillingAccepted: false, isVisual: false }])
  const shown = await panel()

  expect(within(shown).getByRole('status')).toHaveTextContent(/writing the spec/)
  expect(screen.getByRole('button', { name: 'Spec' })).toHaveAttribute('aria-current', 'step')
})

// The shared understanding, judged a Cross-layer change, or one layer only.
const summedWith = (layers: string[]) => [turnOf(null, ROUND_1), turnOf([YES, YES, YES], asReply({ ...TICKETS_SUMMARY, layers, isCrossLayer: layers.length > 1 }))]
const visualSwitch = () => within(screen.getByRole('region', { name: 'Rounds' })).getByRole('switch', { name: 'Include architecture visuals' })
const writeSpec = () => user().click(within(screen.getByRole('region', { name: 'Rounds' })).getByRole('button', { name: 'Write the spec' }))

test('Include architecture visuals is on for a Cross-layer change, and Write the spec then runs the visual spec', async () => {
  mount(...summedWith(['Client', 'Server']))
  await screen.findByRole('region', { name: 'Shared understanding' })

  expect(visualSwitch()).toBeChecked()
  await writeSpec()

  expect(api.to('spec')).toEqual([{ id: 'run-1', round: 2, isBillingAccepted: false, isVisual: true }])
})

test('Include architecture visuals is off for a change to one layer, and can be flipped before starting', async () => {
  mount(...summedWith(['Server']))
  await screen.findByRole('region', { name: 'Shared understanding' })

  expect(visualSwitch()).not.toBeChecked()
  await user().click(visualSwitch())
  expect(visualSwitch()).toBeChecked()
  await writeSpec()

  expect(api.to('spec')).toEqual([{ id: 'run-1', round: 2, isBillingAccepted: false, isVisual: true }])
})

test('a Cross-layer change flipped off runs the plain spec', async () => {
  mount(...summedWith(['Client', 'Server']))
  await screen.findByRole('region', { name: 'Shared understanding' })

  await user().click(visualSwitch())
  await writeSpec()

  expect(api.to('spec')).toEqual([{ id: 'run-1', round: 2, isBillingAccepted: false, isVisual: false }])
})

test('after a visual spec, Break into tickets runs the visual tickets, with no switch to say otherwise', async () => {
  mount(...summedWith(['Server']), { ...DRAFT, isVisual: true }, publishedWith(null))
  const shown = await toSpec()

  expect(within(shown).queryByRole('switch')).toBeNull()
  await user().click(within(shown).getByRole('button', { name: 'Break into tickets' }))

  expect(api.to('tickets')).toEqual([{ id: 'run-1', round: 4, isBillingAccepted: false, isVisual: true }])
})

test('after a plain spec, Break into tickets runs the plain tickets, even for a Cross-layer change', async () => {
  mount(...summedWith(['Client', 'Server']), DRAFT, publishedWith(null))
  const shown = await toSpec()

  await user().click(within(shown).getByRole('button', { name: 'Break into tickets' }))

  expect(api.to('tickets')).toEqual([{ id: 'run-1', round: 4, isBillingAccepted: false, isVisual: false }])
})

test('the draft is shown rendered, with its title, Approve and Revise', async () => {
  mount(...SUMMED, DRAFT)
  const shown = await toSpec()

  // The draft renders once the run is read: wait for it, not for a time.
  expect(await within(shown).findByRole('heading', { name: 'Offline mode' })).toBeTruthy()
  expect(within(shown).getByRole('heading', { name: 'Problem Statement' })).toBeTruthy()
  expect(within(shown).getByText('a network', { selector: 'strong' })).toBeTruthy()
  expect(within(shown).getByRole('button', { name: 'Approve and publish' })).toBeEnabled()
  expect(within(shown).getByRole('button', { name: 'Revise' })).toBeEnabled()
})

test('Approve publishes the draft', async () => {
  mount(...SUMMED, DRAFT)
  const shown = await toSpec()

  await user().click(within(shown).getByRole('button', { name: 'Approve and publish' }))

  expect(api.to('create-spec')).toEqual([{ id: 'run-1', round: 3, isBillingAccepted: false }])
  expect(within(shown).getByRole('status')).toHaveTextContent(/publishing the spec/)
  expect(within(shown).queryByRole('button', { name: 'Approve and publish' })).toBeNull()
})

test('Revise sends what to change to the grooming conversation, and the revised draft replaces the old', async () => {
  mount(...SUMMED, DRAFT)
  const shown = await toSpec()
  const typing = user()

  await typing.click(within(shown).getByRole('button', { name: 'Revise' }))
  const field = within(shown).getByRole('textbox', { name: 'What to change' })

  expect(field).toHaveFocus()
  await typing.type(field, 'Add Further Notes.')
  await typing.click(within(shown).getByRole('button', { name: 'Send' }))

  expect(api.to('reply')).toEqual([{ id: 'run-1', round: 3, text: 'Add Further Notes.', answers: [], isBillingAccepted: false }])
  expect(within(shown).getByRole('status')).toHaveTextContent(/revising the spec/)

  api.reply(asReply({ info: 'Added.', isFinished: false, questions: [], summary: null, tickets: null, spec: { ...SPEC, body: `${SPEC.body}\n\n## Further Notes\n\nNone.` } }))
  await poll()

  expect(await within(shown).findByRole('heading', { name: 'Further Notes' })).toBeTruthy()
})

test('a published spec with its pull request merged says so, and offers no Approve', async () => {
  mount(...SUMMED, DRAFT, publishedWith({ files: ['GLOSSARY.md'], pr: PR, isMerged: true, error: null }))
  const shown = await toSpec()

  expect(within(shown).getByText('published')).toBeTruthy()
  expect(shown).toHaveTextContent('#42 is now has-spec, linking #90.')
  expect(within(shown).getByRole('link', { name: '#77' })).toHaveAttribute('href', PR.url)
  expect(shown).toHaveTextContent(/merged/)
  expect(within(shown).queryByRole('button', { name: 'Approve and publish' })).toBeNull()
  expect(within(shown).queryByRole('button', { name: 'Retry merge' })).toBeNull()
  // The spec stays to be read.
  expect(within(shown).getByRole('heading', { name: 'Problem Statement' })).toBeTruthy()
})

test('a published spec offers the next steps on its own screen, and Break into tickets opens the Tickets stage', async () => {
  mount(...SUMMED, DRAFT, publishedWith({ files: ['GLOSSARY.md'], pr: PR, isMerged: true, error: null }))
  const shown = await toSpec()

  // Write the spec has nothing left to do, and Prototype comes before it.
  expect(within(shown).queryByRole('button', { name: 'Write the spec' })).toBeNull()
  expect(within(shown).queryByRole('button', { name: 'Prototype' })).toBeNull()
  expect(within(shown).getByRole('button', { name: 'Build it' })).toBeEnabled()

  await user().click(within(shown).getByRole('button', { name: 'Break into tickets' }))

  expect(api.to('tickets')).toEqual([{ id: 'run-1', round: 4, isBillingAccepted: false, isVisual: false }])
  expect(screen.getByRole('button', { name: 'Tickets' })).toHaveAttribute('aria-current', 'step')
})

test('opened from a next step on the Idea page, the flyout starts that stage on its screen', async () => {
  api = fakeApi(runWith(...SUMMED, DRAFT, publishedWith(null)))
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} intent={{ stage: 'tickets', n: 1 }} onClose={() => undefined} />)

  await waitFor(() => expect(api.to('tickets')).toEqual([{ id: 'run-1', round: 4, isBillingAccepted: false, isVisual: false }]))
  expect(screen.getByRole('button', { name: 'Tickets' })).toHaveAttribute('aria-current', 'step')
})

test('a pull request that did not merge shows its reason and Retry merge, the spec still published', async () => {
  mount(...SUMMED, DRAFT, publishedWith({ files: ['GLOSSARY.md'], pr: PR, isMerged: false, error: 'its checks failed' }))
  const shown = await toSpec()
  const alert = within(shown).getByRole('alert')

  expect(within(shown).getByText('published')).toBeTruthy()
  expect(alert).toHaveTextContent('its checks failed')
  expect(within(alert).getByRole('link', { name: '#77' })).toHaveAttribute('href', PR.url)

  await user().click(within(alert).getByRole('button', { name: 'Retry merge' }))

  expect(api.to('merge-docs')).toEqual([{ id: 'run-1', round: 4 }])
  expect(await within(shown).findByText(/merged/)).toBeTruthy()
  expect(within(shown).queryByRole('button', { name: 'Retry merge' })).toBeNull()
})

test('a grooming with no accepted edit says there is no pull request', async () => {
  mount(...SUMMED, DRAFT, publishedWith(null))
  const shown = await toSpec()

  expect(shown).toHaveTextContent(/no glossary or ADR edit/i)
})

test('the Spec stage stays disabled on the rail until the spec is written', async () => {
  mount(...SUMMED)
  await screen.findByRole('region', { name: 'Shared understanding' })

  expect(screen.getByRole('button', { name: 'Spec' })).toBeDisabled()
})

test('a draft arriving moves no focus', async () => {
  mount(...SUMMED, { ...turnOf(null, null), step: 'spec' })
  await toSpec()
  const focused = document.activeElement

  api.reply(DRAFT.reply!)
  await poll()
  await within(await panel()).findByRole('button', { name: 'Approve and publish' })

  expect(document.activeElement).toBe(focused)
})

// A map-architecture step, mapping before the visual spec or tickets.
const mapping = (mapsFor: 'spec' | 'tickets'): RunTurn => ({ ...turnOf(null, null), step: 'map-architecture', mapsFor, stage: mapsFor })
const mapped = (mapsFor: 'spec' | 'tickets', problems: string[]): RunTurn => ({
  ...turnOf(null, asReply({ info: 'Mapped.', isFinished: false, questions: [], summary: null, tickets: null })),
  step: 'map-architecture',
  mapsFor,
  stage: mapsFor,
  mapped: { path: 'docs/architecture/model.json', problems },
})
const rail = () => screen.getByRole('navigation', { name: 'Stages' })

test('while the architecture is mapped before a visual spec, the rail shows Mapping architecture as busy', async () => {
  mount(...summedWith(['Client', 'Server']), mapping('spec'))
  const shown = await toSpec()
  const button = within(rail()).getByRole('button', { name: 'Spec', description: 'Mapping architecture' })

  expect(button.querySelector('.pulse')).not.toBeNull()
  expect(within(shown).getByRole('status')).toHaveTextContent(/mapping the architecture/)
})

test('mapping before visual tickets keeps the Tickets stage busy the same way', async () => {
  mount(...summedWith(['Client', 'Server']), mapping('tickets'))
  await openStage('Tickets', user())
  const shown = await screen.findByRole('region', { name: 'Tickets' })

  expect(within(rail()).getByRole('button', { name: 'Tickets', description: 'Mapping architecture' }).querySelector('.pulse')).not.toBeNull()
  expect(within(shown).getByRole('status')).toHaveTextContent(/mapping the architecture/)
})

test('once the visual spec runs, the rail no longer says Mapping architecture', async () => {
  mount(...summedWith(['Client', 'Server']), mapped('spec', []), { ...turnOf(null, null), step: 'spec', isVisual: true })
  const shown = await toSpec()

  expect(within(rail()).getByRole('button', { name: 'Spec' })).not.toHaveAccessibleDescription('Mapping architecture')
  expect(within(shown).getByRole('status')).toHaveTextContent(/writing the spec/)
  expect(within(shown).queryByRole('alert')).toBeNull()
})

test('a model the mapping gave that was dropped shows a notice naming its problems, and the spec goes on', async () => {
  mount(...summedWith(['Client', 'Server']), mapped('spec', ['it has no mappedAt commit', 'an edge from api to nowhere ends at nowhere, which the model doesn\'t have']), { ...DRAFT, isVisual: true })
  const shown = await toSpec()
  const notice = within(shown).getByRole('alert')

  expect(notice).toHaveTextContent(/without diagrams/)
  expect(notice).toHaveTextContent(/no mappedAt commit/)
  expect(notice).toHaveTextContent(/ends at nowhere/)
  expect(within(shown).getByRole('article', { name: 'Spec draft' })).toBeInTheDocument()
})
