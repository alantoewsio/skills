// The grooming flyout in a browser, over a fake API: its sections, the
// question rows and how they open and close, the accept box, Submit and the
// Side chat, as the Interaction specs on Idea #8 describe them.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { GroomingFlyout } from '../flyout.tsx'
import { IdeaRow } from '../views.tsx'
import { ask, fakeApi, IDEA, lookupOf, PROJECT, roundOf, runWith, turnOf } from './fake-api.ts'

const ROUND_1 = roundOf('Idea #42 **Offline mode**.', ask('Q1', 'Offline first'), ask('Q2', 'Which store', { recommended: 'SQLite' }), ask('Q3', 'Sync how'))
const ROUND_2 = roundOf('Settled: SQLite.', ask('Q4', 'Ship when'))

let api: ReturnType<typeof fakeApi>
const user = () => userEvent.setup()

const mount = (run = runWith(turnOf(null, ROUND_1)), props: Partial<Parameters<typeof GroomingFlyout>[0]> = {}) => {
  api = fakeApi(run)
  vi.stubGlobal('fetch', api.fetch)
  const onClose = vi.fn()

  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={onClose} {...props} />)

  return { onClose }
}

const row = (id: string) => screen.getByRole('button', { name: new RegExp(`^${id} `) })
const accept = (id: string) => screen.getByRole('checkbox', { name: `Accept ${id}` })
const rounds = () => screen.getByRole('region', { name: 'Rounds' })

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('Groom starts a groom run and puts focus on the flyout title', async () => {
  api = fakeApi(null)
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting onClose={() => undefined} />)

  const started = () => api.sent.filter(one => one.method === 'POST' && one.path === '/_/api/projects/app/runs')

  await waitFor(() => expect(started()).toHaveLength(1))
  expect(started()[0]?.body).toMatchObject({ skill: 'groom', idea: IDEA })
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2 }))
})

test('the flyout has its stage rail, Rounds over the Side chat, each with a pinned header', async () => {
  mount()
  await screen.findByText('Offline first')
  const rail = screen.getByRole('navigation', { name: 'Stages' })

  expect(within(rail).getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual(['Rounds', 'Prototype', 'Spec', 'Tickets', 'Build', 'UAT'])
  expect(within(rail).getByRole('button', { name: 'Rounds' })).toBeEnabled()
  expect(within(rail).getByRole('button', { name: 'Build' })).toBeDisabled()
  expect(screen.getByRole('separator', { name: 'Resize Rounds and Side chat' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Collapse Rounds' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Collapse Side chat' })).toBeTruthy()
})

test('each question is a compact row: id, title, its text in plain words and the recommendation', async () => {
  mount()
  const q2 = await screen.findByRole('button', { name: /^Q2 / })

  expect(q2).toHaveTextContent('Q2')
  expect(q2).toHaveTextContent('Which store')
  expect(q2).toHaveTextContent('Which store? More about it in the ADR, and a second sentence that runs on.')
  expect(q2).toHaveTextContent('➡️ SQLite')
  expect(q2).toHaveAttribute('aria-expanded', 'false')
})

test('a row opens in place, and closes from its header, its description or Close, with focus back on the row', async () => {
  mount()
  const u = user()

  await u.click(await screen.findByRole('button', { name: /^Q1 / }))
  const title = screen.getByRole('button', { name: 'Offline first', expanded: true })

  // A link in the description leaves it open.
  await u.click(screen.getByRole('link', { name: 'the ADR' }))
  expect(screen.getByRole('button', { name: 'Offline first', expanded: true })).toBe(title)

  // The accept box and the answer field never close it.
  await u.click(screen.getByRole('textbox', { name: 'Your answer to Q1' }))
  await u.click(accept('Q1'))
  expect(screen.getByRole('button', { name: 'Offline first', expanded: true })).toBeTruthy()
  await u.click(accept('Q1'))

  await u.click(title)
  expect(document.activeElement).toBe(row('Q1'))

  await u.click(row('Q1'))
  await u.click(screen.getByText(/More about it in/, { selector: '.qcard-text p' }))
  expect(screen.queryByRole('button', { name: 'Offline first', expanded: true })).toBeNull()
  expect(document.activeElement).toBe(row('Q1'))

  await u.click(row('Q1'))
  await u.click(screen.getByRole('button', { name: 'Close Q1' }))
  expect(document.activeElement).toBe(row('Q1'))

  await u.click(row('Q1'))
  await u.click(screen.getByTestId('qcard-head-Q1'))
  expect(document.activeElement).toBe(row('Q1'))
})

test('accept hides and disables the typed answer, untick restores it, and hidden text is never sent', async () => {
  mount()
  const u = user()

  await u.click(await screen.findByRole('button', { name: /^Q1 / }))
  const field = screen.getByRole('textbox', { name: 'Your answer to Q1' })

  await u.type(field, 'Only on desktop')
  await u.click(accept('Q1'))
  expect(screen.queryByRole('textbox', { name: 'Your answer to Q1' })).toBeNull()
  expect(field).toBeDisabled()

  await u.click(accept('Q1'))
  const restored = screen.getByRole('textbox', { name: 'Your answer to Q1' })

  expect(restored).toHaveValue('Only on desktop')
  expect(document.activeElement).toBe(restored)

  await u.click(accept('Q1'))
  // The draft keeps it, hidden, so a reload can bring it back.
  await act(() => vi.advanceTimersByTimeAsync(600))
  await waitFor(() => expect(api.to('draft').at(-1)).toEqual({ id: 'run-1', round: 1, answers: [{ kind: 'accepted', hidden: 'Only on desktop' }, null, null] }))

  await u.click(accept('Q2'))
  await u.click(row('Q3'))
  await u.type(screen.getByRole('textbox', { name: 'Your answer to Q3' }), 'Nightly')
  await u.click(within(rounds()).getByRole('button', { name: 'Submit' }))

  await waitFor(() => expect(api.to('answer')).toHaveLength(1))
  expect(api.to('answer')[0]).toMatchObject({ answers: [{ kind: 'accepted' }, { kind: 'accepted' }, { kind: 'text', text: 'Nightly' }] })
  expect(JSON.stringify(api.to('answer'))).not.toContain('Only on desktop')
})

test('a row shows a check when accepted and the answer when typed', async () => {
  mount()
  const u = user()

  await u.click(accept(await screen.findByText('Q1').then(() => 'Q1')))
  expect(row('Q1')).toHaveTextContent('✓ Yes to offline first')
  await u.click(row('Q2'))
  await u.type(screen.getByRole('textbox', { name: 'Your answer to Q2' }), 'Files')
  await u.click(screen.getByRole('button', { name: 'Close Q2' }))
  expect(row('Q2')).toHaveTextContent('✎ You: Files')
})

test('drafts from the server come back: accepted with its hidden text, and typed answers', async () => {
  const run = runWith(turnOf(null, ROUND_1))

  run.turns[0]!.drafts = [{ kind: 'accepted', hidden: 'Kept' }, { kind: 'text', text: 'Files' }, null]
  mount(run)
  const u = user()

  await screen.findByText('Offline first')
  expect(accept('Q1')).toBeChecked()
  expect(row('Q2')).toHaveTextContent('✎ You: Files')
  await u.click(row('Q1'))
  await u.click(accept('Q1'))
  expect(screen.getByRole('textbox', { name: 'Your answer to Q1' })).toHaveValue('Kept')
})

test('a submitted Round collapses to one read-only line, and the next Round shows', async () => {
  const run = runWith(turnOf(null, ROUND_1), turnOf([{ kind: 'accepted' }, { kind: 'accepted' }, { kind: 'text', text: 'Nightly' }], ROUND_2))

  mount(run)
  const u = user()
  const line = await screen.findByRole('button', { name: 'Round 1: 3 questions, 2 accepted, 1 answered' })

  expect(row('Q4')).toBeTruthy()
  expect(screen.queryByRole('checkbox', { name: 'Accept Q1' })).toBeNull()
  await u.click(line)
  const past = screen.getByRole('list', { name: 'Round 1 as sent' })

  expect(within(past).getByText('Nightly')).toBeTruthy()
  expect(within(past).queryByRole('checkbox')).toBeNull()
  expect(within(past).queryByRole('textbox')).toBeNull()
})

test('the Side chat shows each reply’s info by Round, the earlier groups collapsed', async () => {
  mount(runWith(turnOf(null, ROUND_1), turnOf([{ kind: 'accepted' }, { kind: 'accepted' }, { kind: 'accepted' }], ROUND_2)))
  const chat = screen.getByRole('region', { name: 'Side chat' })

  await within(chat).findByText('Settled: SQLite.')
  expect(within(chat).getByRole('button', { name: 'Round 2' })).toHaveAttribute('aria-expanded', 'true')
  expect(within(chat).getByRole('button', { name: 'Round 1' })).toHaveAttribute('aria-expanded', 'false')
  await user().click(within(chat).getByRole('button', { name: 'Round 1' }))
  expect(within(chat).getByText('Offline mode', { selector: 'strong' })).toBeTruthy()
})

test('Close leaves the run going; Stop asks first', async () => {
  const { onClose } = mount()
  const u = user()

  await screen.findByText('Offline first')
  await u.click(screen.getByRole('button', { name: 'Close' }))
  expect(onClose).toHaveBeenCalled()
  expect(api.to('stop')).toHaveLength(0)

  await u.click(screen.getByRole('button', { name: 'Stop' }))
  const dialog = await screen.findByRole('alertdialog')

  await u.click(within(dialog).getByRole('button', { name: 'Keep going' }))
  expect(api.to('stop')).toHaveLength(0)
  await u.click(screen.getByRole('button', { name: 'Stop' }))
  await u.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Stop grooming' }))
  await waitFor(() => expect(api.to('stop')).toHaveLength(1))
})

test('an Idea row with a groom run going shows where it is, and the badge reopens the flyout', async () => {
  const onOpenRun = vi.fn()
  const [idea] = PROJECT.ideas

  render(<IdeaRow idea={idea!} run={{ idea: IDEA, state: 'waiting', skill: 'groom', round: 1, unanswered: 5 }} onOpenRun={onOpenRun} />)
  await user().click(screen.getByText('Grooming: Round 1, 5 unanswered'))
  expect(onOpenRun).toHaveBeenCalled()
  cleanup()
  render(<IdeaRow idea={idea!} run={{ idea: IDEA, state: 'working', skill: 'groom', round: 2, unanswered: 0 }} onOpenRun={onOpenRun} />)
  expect(screen.getByText('Grooming: Round 2, working')).toBeTruthy()
  cleanup()
  render(<IdeaRow idea={idea!} run={{ idea: IDEA, state: 'waiting', skill: 'check', round: 1, unanswered: 1 }} />)
  expect(screen.getByText('needs your answer')).toBeTruthy()
})

// ---------------------------------------------------------------- Lookups

const AT = '2026-12-22T12:00:00.000Z'
const submit = () => within(rounds()).getByRole('button', { name: 'Submit' })
const poll = () => act(() => vi.advanceTimersByTimeAsync(1100))

// Round 1 with two Lookups still running.
const looking = () => {
  const turn = turnOf(null, structuredClone(ROUND_1))

  turn.lookups = [lookupOf('l1', 'Read the ADRs'), lookupOf('l2', 'Search past Ideas')]

  return runWith(turn)
}

test('while Lookups run, the foot of the Round counts them, each with its label and running time, and Submit waits', async () => {
  vi.setSystemTime(new Date('2026-12-22T12:01:05.000Z'))
  mount(looking())
  const u = user()

  await screen.findByText('Offline first')
  const agents = screen.getByRole('list', { name: 'Running agents' })
  const items = within(agents).getAllByRole('listitem')

  expect(screen.getByText('2 agents running')).toHaveAttribute('aria-live', 'polite')
  expect(items[0]).toHaveTextContent('Read the ADRs')
  expect(items[0]).toHaveTextContent('1:05')
  expect(items[1]).toHaveTextContent('Search past Ideas')

  for (const id of ['Q1', 'Q2', 'Q3']) {
    await u.click(accept(id))
  }

  expect(submit()).toBeDisabled()
  expect(within(rounds()).getByText('Waiting for 2 Lookups')).toBeTruthy()

  api.change(turn => {
    turn.lookups = turn.lookups?.map(one => ({ ...one, endedAt: AT }))
  })
  await poll()
  await waitFor(() => expect(submit()).toBeEnabled())
  expect(screen.queryByRole('list', { name: 'Running agents' })).toBeNull()
  expect(within(rounds()).queryByText(/Waiting for/)).toBeNull()
})

test('a revised question is marked updated, its tick cleared, the typed answer kept, and its earlier wording collapsed and disabled', async () => {
  mount(looking())
  const u = user()

  await screen.findByText('Offline first')
  await u.click(accept('Q1'))
  await u.click(accept('Q3'))
  await u.click(row('Q2'))
  await u.type(screen.getByRole('textbox', { name: 'Your answer to Q2' }), 'Files')
  await u.click(screen.getByRole('button', { name: 'Close Q2' }))
  await act(() => vi.advanceTimersByTimeAsync(600))

  // A Lookup ends: the server revised Q1 and Q2 and kept what was typed.
  api.change(turn => {
    const [q1, q2] = turn.reply?.questions ?? []

    turn.reply!.questions[0] = { ...ask('Q1', 'Offline first, on every page'), mark: 'updated', earlier: [{ title: q1!.title, text: q1!.text, recommended: q1!.recommended, choices: q1!.choices }] }
    turn.reply!.questions[1] = { ...ask('Q2', 'Which store, and where'), mark: 'updated', earlier: [{ title: q2!.title, text: q2!.text, recommended: q2!.recommended, choices: q2!.choices }] }
    turn.drafts = [null, { kind: 'text', text: 'Files' }, { kind: 'accepted' }]
    turn.lookups = turn.lookups?.map(one => (one.id === 'l1' ? { ...one, endedAt: AT } : one))
  })
  await poll()

  await waitFor(() => expect(row('Q1')).toHaveTextContent('Offline first, on every page'))
  expect(row('Q1')).toHaveTextContent('updated')
  expect(accept('Q1')).not.toBeChecked()
  expect(row('Q2')).toHaveTextContent('updated')
  expect(row('Q2')).toHaveTextContent('✎ You: Files')
  // What the Lookup left alone keeps what was given here.
  expect(accept('Q3')).toBeChecked()
  expect(row('Q3')).not.toHaveTextContent('updated')

  await u.click(row('Q1'))
  const earlier = screen.getByRole('button', { name: 'Earlier wording' })

  expect(earlier).toHaveAttribute('aria-expanded', 'false')
  await u.click(earlier)
  expect(earlier).toHaveAttribute('aria-expanded', 'true')
  const before = screen.getByRole('group', { name: 'Earlier wording of Q1' })

  expect(before).toHaveAttribute('aria-disabled', 'true')
  expect(before).toHaveTextContent('Offline first')
  expect(before).toHaveTextContent('Yes to offline first')
  expect(within(before).queryByRole('checkbox')).toBeNull()
  expect(within(before).queryByRole('textbox')).toBeNull()
  // The card stays open.
  expect(screen.getByRole('button', { name: 'Offline first, on every page', expanded: true })).toBeTruthy()
})

test('a question a Lookup added is marked new; a withdrawn one stays greyed and is never sent', async () => {
  const turn = turnOf(null, roundOf('', ask('Q1', 'Offline first'), ask('Q2', 'Which store'), { ...ask('Q4', 'Migrate old data'), mark: 'new' }))

  turn.withdrawn = [ask('Q3', 'Sync how')]
  turn.drafts = [null, null, null]
  mount(runWith(turn))
  const u = user()

  await screen.findByText('Offline first')
  expect(row('Q4')).toHaveTextContent('new')
  const gone = screen.getByText('Sync how').closest('li')

  expect(gone).toHaveAttribute('aria-disabled', 'true')
  expect(gone).toHaveTextContent('withdrawn')
  expect(screen.queryByRole('checkbox', { name: 'Accept Q3' })).toBeNull()

  for (const id of ['Q1', 'Q2', 'Q4']) {
    await u.click(accept(id))
  }

  await u.click(submit())
  await waitFor(() => expect(api.to('answer')).toHaveLength(1))
  expect(api.to('answer')[0]).toMatchObject({ answers: [{ kind: 'accepted' }, { kind: 'accepted' }, { kind: 'accepted' }] })
})
