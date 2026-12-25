// The grooming flyout in a browser, over a fake API: its sections, the
// question rows and how they open and close, the accept box, Submit and the
// Side chat, as the Interaction specs on Idea #8 describe them.
import * as React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { Composer } from '../composer.tsx'
import { GroomingFlyout } from '../flyout.tsx'
import { IdeaRow } from '../views.tsx'
import { ask, fakeApi, IDEA, lookupOf, NO_TOKENS, PROJECT, roundOf, runWith, turnOf } from './fake-api.ts'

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

  // The answer field never closes it.
  await u.click(screen.getByRole('textbox', { name: 'Your answer to Q1' }))
  expect(screen.getByRole('button', { name: 'Offline first', expanded: true })).toBeTruthy()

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
  await u.type(screen.getByRole('textbox', { name: 'Your answer to Q1' }), 'Only on desktop')
  await u.tab()
  await u.click(pencil('Q1'))
  await u.click(row('Q1'))
  const field = document.querySelector<HTMLElement>('.qcard .composer')!

  expect(screen.queryByRole('textbox', { name: 'Your answer to Q1' })).toBeNull()
  expect(field).toHaveAttribute('aria-disabled', 'true')
  expect(field).toHaveAttribute('contenteditable', 'false')

  await u.click(accept('Q1'))
  const restored = screen.getByRole('textbox', { name: 'Your answer to Q1' })

  expect(restored).toHaveTextContent('Only on desktop')
  expect(document.activeElement).toBe(restored)

  // The pencil ticks it again, and moves on to Q2.
  await u.click(pencil('Q1'))
  // The draft keeps it, hidden, so a reload can bring it back.
  await act(() => vi.advanceTimersByTimeAsync(600))
  await waitFor(() => expect(api.to('draft').at(-1)).toEqual({ id: 'run-1', round: 1, answers: [{ kind: 'accepted', hidden: 'Only on desktop' }, null, null] }))

  await u.click(accept('Q2'))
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
  expect(screen.getByRole('textbox', { name: 'Your answer to Q1' })).toHaveTextContent('Kept')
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

// Ticket #74: every piece of reply text through the one Markdown renderer.
const RICH = [
  'See **this**, `code` and [the docs](https://example.com/docs).',
  '',
  '| Store | Size |',
  '| --- | --- |',
  '| SQLite | small |',
  '',
  '<img src="x" onerror="alert(1)"> <script>alert(2)</script>',
  '',
  '[run](javascript:alert(3)) [local](file:///etc/passwd) [same site](/_/api/stop) [mail](mailto:a@example.com) [the plan](docs/plan.md#steps) [up](../secret.md)',
  '',
  '![shot](docs/shot.png) ![web](https://example.com/web.png) ![plain](http://example.com/plain.png)',
  '![abs](/etc/shot.png) ![win](C:/Users/shot.png) ![out](../shot.png) ![data](data:image/png;base64,AAAA) ![file](file:///shot.png)',
].join('\n')

const openCard = async (id: string) => {
  await user().click(await screen.findByRole('button', { name: new RegExp(`^${id} `) }))

  return screen.getByRole('button', { name: `Close ${id}` }).closest('li') as HTMLElement
}

const isSafe = (where: HTMLElement) => {
  expect(where.querySelector('script')).toBeNull()
  expect(where.querySelector('[onerror]')).toBeNull()
  expect(where).toHaveTextContent('<img src="x" onerror="alert(1)">')
  expect(within(where).getByRole('link', { name: 'the docs' })).toHaveAttribute('href', 'https://example.com/docs')
  expect(within(where).getByRole('link', { name: 'mail' })).toHaveAttribute('href', 'mailto:a@example.com')
  // A path inside the project leads to the file, served read-only.
  expect(within(where).getByRole('link', { name: 'the plan' })).toHaveAttribute('href', '/_/api/projects/app/files/docs/plan.md')
  for (const name of ['run', 'local', 'same site', 'up']) {
    expect(within(where).queryByRole('link', { name })).toBeNull()
    expect(where).toHaveTextContent(name)
  }

  const images = Object.fromEntries([...where.querySelectorAll('img')].map(img => [img.getAttribute('alt'), img.getAttribute('src')]))

  expect(images).toEqual({
    shot: '/_/api/projects/app/files/docs/shot.png',
    web: 'https://example.com/web.png',
    plain: 'http://example.com/plain.png',
  })
}

test('question text and its recommendation render Markdown with tables, and nothing in them can run or reach the machine', async () => {
  mount(runWith(turnOf(null, roundOf('', ask('Q1', 'Rich', { text: RICH, recommended: RICH })))))
  const card = await openCard('Q1')
  const [text, recommended] = [card.querySelector('.qcard-text') as HTMLElement, card.querySelector('.qcard-rec') as HTMLElement]

  for (const where of [text, recommended]) {
    expect(within(where).getByText('this', { selector: 'strong' })).toBeTruthy()
    expect(within(where).getByText('code', { selector: 'code' })).toBeTruthy()
    expect(within(where).getByRole('table')).toHaveTextContent('SQLite')
    isSafe(where)
  }
})

test('choices render as Markdown on their chips, and a chip still fills the answer with the choice as written', async () => {
  mount(runWith(turnOf(null, roundOf('', ask('Q1', 'Store', { choices: ['**Postgres** with `pgx`', '<b>raw</b> [site](javascript:alert(1))'] })))))
  const card = await openCard('Q1')
  const chips = within(card).getByRole('group', { name: 'Other answers to Q1' })
  const [first, second] = within(chips).getAllByRole('button')

  expect(within(first!).getByText('Postgres', { selector: 'strong' })).toBeTruthy()
  expect(within(first!).getByText('pgx', { selector: 'code' })).toBeTruthy()
  expect(second).toHaveTextContent('<b>raw</b> site')
  expect(second!.querySelector('b, a')).toBeNull()
  await user().click(first!)
  const field = within(card).getByRole('textbox', { name: 'Your answer to Q1' })

  expect(within(field).getByText('Postgres', { selector: 'strong' })).toBeTruthy()
  expect(within(field).getByText('pgx', { selector: 'code' })).toBeTruthy()
})

test('Side chat entries render the same Markdown, just as safely', async () => {
  mount(runWith(turnOf(null, roundOf(RICH, ask('Q1', 'Offline first')))))
  await screen.findByText('Offline first')
  const chat = screen.getByRole('region', { name: 'Side chat' })
  const entry = chat.querySelector('.chat-entry') as HTMLElement

  expect(within(entry).getByRole('table')).toHaveTextContent('SQLite')
  isSafe(entry)
})

test('the footer counts the tokens of every stage, cache reads apart, and hovering the total breaks it down by stage', async () => {
  api = fakeApi(runWith(turnOf(null, ROUND_1)))
  api.tokens = { ...NO_TOKENS, rounds: { input: 12_300, output: 4_500, cacheRead: 250_000 }, spec: { input: 700, output: 300, cacheRead: 0 } }
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={() => undefined} />)

  const footer = await screen.findByRole('contentinfo')

  await waitFor(() => expect(footer).toHaveTextContent('17.8k tokens'))
  expect(footer).toHaveTextContent('13k in')
  expect(footer).toHaveTextContent('4.8k out')
  expect(footer).toHaveTextContent('250k cache reads')
  expect(footer).not.toHaveTextContent('$')

  const total = within(footer).getByRole('button', { name: /17\.8k tokens/ })

  await user().hover(total)
  const breakdown = await screen.findByRole('tooltip')
  const rows = within(breakdown).getAllByRole('row').map(one => one.textContent)

  expect(rows).toEqual([
    'StageInOutCache reads',
    'Rounds12.3k4.5k250k',
    'Prototype000',
    'Spec7003000',
    'Tickets000',
    'Build000',
    'UAT000',
  ])
})

test('the footer shows the tokens so far while the run works', async () => {
  api = fakeApi(runWith(turnOf(null, null)))
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={() => undefined} />)
  const footer = await screen.findByRole('contentinfo')

  await waitFor(() => expect(footer).toHaveTextContent('0 tokens'))
  api.tokens = { ...NO_TOKENS, rounds: { input: 900, output: 100, cacheRead: 0 } }
  await act(() => vi.advanceTimersByTimeAsync(1500))
  await waitFor(() => expect(footer).toHaveTextContent('1k tokens'))
})

test('a groom run that would be billed to an API key warns first, and starts only on Go on anyway', async () => {
  api = fakeApi(null)
  api.isApiKey = true
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting onClose={() => undefined} />)

  expect(await screen.findByRole('alert')).toHaveTextContent('billed to it')
  expect(api.run).toBeNull()
  await user().click(screen.getByRole('button', { name: 'Go on anyway' }))

  await waitFor(() => expect(api.run).not.toBeNull())
  const started = api.sent.filter(one => one.method === 'POST' && one.path === '/_/api/projects/app/runs').map(one => one.body)

  expect(started).toEqual([
    { skill: 'groom', idea: IDEA, isBillingAccepted: false },
    { skill: 'groom', idea: IDEA, isBillingAccepted: true },
  ])
})

test('Accept remaining ticks only the unanswered questions, and Undo unticks only what it ticked', async () => {
  mount()
  const u = user()

  await u.click(await screen.findByRole('button', { name: /^Q1 / }))
  await u.type(screen.getByRole('textbox', { name: 'Your answer to Q1' }), 'Files')
  await u.click(screen.getByRole('button', { name: 'Close Q1' }))
  await u.click(accept('Q2'))
  expect(screen.getByText('1 unanswered')).toBeTruthy()

  const bulk = screen.getByRole('button', { name: 'Accept remaining recommendations' })

  await u.click(bulk)
  expect(pencil('Q1')).toBeTruthy()
  expect(accept('Q2')).toBeChecked()
  expect(accept('Q3')).toBeChecked()
  expect(screen.queryByText(/unanswered/)).toBeNull()
  expect(document.activeElement).toBe(bulk)
  expect(bulk).toHaveTextContent('Undo accept remaining')

  await u.click(bulk)
  expect(accept('Q2')).toBeChecked()
  expect(accept('Q3')).not.toBeChecked()
  expect(row('Q1')).toHaveTextContent('✎ You: Files')
  expect(bulk).toHaveTextContent('Accept remaining recommendations')
  expect(screen.getByText('1 unanswered')).toBeTruthy()
})

test('changing a question the bulk toggle ticked ends its undo, and it is disabled with nothing left', async () => {
  mount()
  const u = user()

  await screen.findByText('Offline first')
  const bulk = screen.getByRole('button', { name: 'Accept remaining recommendations' })

  await u.click(bulk)
  await u.click(accept('Q3'))
  expect(bulk).toHaveTextContent('Accept remaining recommendations')
  expect(accept('Q1')).toBeChecked()
  await u.click(bulk)
  expect(bulk).toHaveTextContent('Undo accept remaining')
  await u.click(bulk)
  expect(accept('Q3')).not.toBeChecked()
  expect(accept('Q1')).toBeChecked()
  await u.click(accept('Q3'))
  expect(bulk).toBeDisabled()
})

test('Submit with unanswered questions asks first; Go back focuses the first unanswered accept box', async () => {
  mount()
  const u = user()

  await u.click(accept(await screen.findByText('Q1').then(() => 'Q1')))
  expect(screen.getByText('2 unanswered')).toBeTruthy()
  await u.click(within(rounds()).getByRole('button', { name: 'Submit' }))
  const dialog = await screen.findByRole('alertdialog')

  expect(dialog).toHaveTextContent('Accept the recommendation for the 2 unanswered questions?')
  await u.click(within(dialog).getByRole('button', { name: 'Go back' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(accept('Q2')))
  expect(api.to('answer')).toHaveLength(0)

  await u.click(within(rounds()).getByRole('button', { name: 'Submit' }))
  await u.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Accept and send' }))
  await waitFor(() => expect(api.to('answer')).toHaveLength(1))
  expect(api.to('answer')[0]).toMatchObject({ answers: [{ kind: 'accepted' }, { kind: 'accepted' }, { kind: 'accepted' }] })
})

// A question that changes a doc or the Idea's status is accepted one by one
// (story 64): neither bulk path ticks it.
const WITH_CHANGE = roundOf(
  'Idea #42 **Offline mode**.',
  ask('Q1', 'Offline first'),
  ask('Q2', 'Move to has-spec', { change: { kind: 'idea-status', idea: IDEA, from: 'grooming', to: 'has-spec' } }),
  ask('Q3', 'Sync how'),
)

test('Accept remaining skips a question that carries a change: it stays to accept one by one', async () => {
  mount(runWith(turnOf(null, WITH_CHANGE)))
  const u = user()

  await screen.findByText('Offline first')
  await u.click(screen.getByRole('button', { name: 'Accept remaining recommendations' }))
  expect(accept('Q1')).toBeChecked()
  expect(accept('Q2')).not.toBeChecked()
  expect(accept('Q3')).toBeChecked()
  expect(screen.getByText('1 unanswered')).toBeTruthy()

  // Only a change question left: there is nothing for the bulk toggle to tick.
  await u.click(screen.getByRole('button', { name: 'Undo accept remaining' }))
  await u.click(accept('Q1'))
  await u.click(accept('Q3'))
  expect(screen.getByRole('button', { name: 'Accept remaining recommendations' })).toBeDisabled()
})

test('Submit with an unanswered change question sends nothing and asks for it one by one', async () => {
  mount(runWith(turnOf(null, WITH_CHANGE)))
  const u = user()

  await screen.findByText('Offline first')
  await u.click(within(rounds()).getByRole('button', { name: 'Submit' }))
  const dialog = await screen.findByRole('alertdialog')

  expect(dialog).toHaveTextContent('Answer Q2 first')
  expect(within(dialog).queryByRole('button', { name: 'Accept and send' })).toBeNull()
  await u.click(within(dialog).getByRole('button', { name: 'Go back' }))
  await waitFor(() => expect(document.activeElement).toBe(accept('Q2')))
  expect(accept('Q1')).not.toBeChecked()

  await u.click(accept('Q2'))
  await u.click(within(rounds()).getByRole('button', { name: 'Submit' }))
  const asked = await screen.findByRole('alertdialog')

  expect(asked).toHaveTextContent('Accept the recommendation for the 2 unanswered questions?')
  await u.click(within(asked).getByRole('button', { name: 'Accept and send' }))
  await waitFor(() => expect(api.to('answer')).toHaveLength(1))
  expect(api.to('answer')[0]).toMatchObject({ answers: [{ kind: 'accepted' }, { kind: 'accepted' }, { kind: 'accepted' }] })
})

test('Submit with every question answered sends without asking', async () => {
  mount()
  const u = user()

  await screen.findByText('Offline first')
  await u.click(screen.getByRole('button', { name: 'Accept remaining recommendations' }))
  await u.click(within(rounds()).getByRole('button', { name: 'Submit' }))
  await waitFor(() => expect(api.to('answer')).toHaveLength(1))
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

// ---------------------------------------------------------------- Moving on
// Answering the open question closes it and opens the next unanswered one.
const opened = () => screen.queryAllByRole('button', { name: /^Close / }).map(button => button.getAttribute('aria-label')!.slice('Close '.length))
const field = (id: string) => screen.getByRole('textbox', { name: `Your answer to ${id}` })

test('ticking Accept in the open card opens the next unanswered question, focus in its answer', async () => {
  mount()
  const u = user()

  await u.click(await screen.findByRole('button', { name: /^Q1 / }))
  await u.click(accept('Q1'))
  expect(opened()).toEqual(['Q2'])
  expect(document.activeElement).toBe(field('Q2'))
})

test('typing an answer and tabbing out of the field opens the next unanswered question', async () => {
  mount()
  const u = user()

  await u.click(await screen.findByRole('button', { name: /^Q2 / }))
  await u.type(field('Q2'), 'Files')
  await u.tab()
  expect(opened()).toEqual(['Q3'])
  expect(row('Q2')).toHaveTextContent('✎ You: Files')
  expect(document.activeElement).toBe(field('Q3'))
})

test('leaving an empty field, or one with only spaces, does nothing', async () => {
  mount()
  const u = user()

  await u.click(await screen.findByRole('button', { name: /^Q1 / }))
  await u.click(field('Q1'))
  await u.tab()
  expect(opened()).toEqual(['Q1'])
  await u.type(field('Q1'), '   ')
  await u.tab()
  expect(opened()).toEqual(['Q1'])
})

test('moving focus into the field\'s attachment controls does not move on', async () => {
  mount()
  const u = user()

  await u.click(await screen.findByRole('button', { name: /^Q1 / }))
  await u.type(field('Q1'), 'Like this')
  pasteFiles(field('Q1'), png())
  await waitFor(() => expect(thumbnails()).toHaveLength(1))
  await u.tab({ shift: true })
  expect(document.activeElement).toBe(thumbnails()[0])
  expect(opened()).toEqual(['Q1'])
})

test('a chip fills the field and focuses it without moving on; leaving the field then moves on', async () => {
  mount()
  const u = user()

  await u.click(await screen.findByRole('button', { name: /^Q1 / }))
  await u.click(screen.getByRole('button', { name: 'Later' }))
  expect(opened()).toEqual(['Q1'])
  expect(document.activeElement).toBe(field('Q1'))
  expect(field('Q1')).toHaveTextContent(/^Later$/)

  // Another chip while the field holds text still stays.
  await u.click(screen.getByRole('button', { name: 'No' }))
  expect(opened()).toEqual(['Q1'])
  expect(document.activeElement).toBe(field('Q1'))

  await u.tab()
  expect(opened()).toEqual(['Q2'])
})

test('bulk accept and ticking a collapsed row open no card', async () => {
  mount()
  const u = user()

  await screen.findByText('Offline first')
  await u.click(accept('Q1'))
  expect(opened()).toEqual([])
  await u.click(screen.getByRole('button', { name: 'Accept remaining recommendations' }))
  expect(opened()).toEqual([])
})

test('next wraps round to earlier unanswered questions, skips withdrawn ones, and includes ones that propose a change', async () => {
  const turn = turnOf(null, WITH_CHANGE)

  turn.withdrawn = [ask('Q5', 'Old one')]
  mount(runWith(turn))
  const u = user()

  await screen.findByText('Offline first')
  await u.click(row('Q3'))
  await u.click(accept('Q3'))
  expect(opened()).toEqual(['Q1'])
  await u.click(accept('Q1'))
  // Q2 proposes a change, and is next all the same.
  expect(opened()).toEqual(['Q2'])
})

test('with every question answered, no card is open and Submit has focus', async () => {
  mount()
  const u = user()

  await screen.findByText('Offline first')
  await u.click(accept('Q1'))
  await u.click(accept('Q2'))
  await u.click(row('Q3'))
  await u.type(field('Q3'), 'Nightly')
  await u.tab()
  expect(opened()).toEqual([])
  expect(document.activeElement).toBe(within(rounds()).getByRole('button', { name: 'Submit' }))
})

test('after a Lookup revises or adds questions, moving on still lands on an unanswered question', async () => {
  const turn = turnOf(null, structuredClone(ROUND_1))

  turn.lookups = [lookupOf('l1', 'Read the ADRs')]
  mount(runWith(turn))
  const u = user()

  await screen.findByText('Offline first')
  await u.click(accept('Q2'))
  await u.click(accept('Q3'))
  await act(() => vi.advanceTimersByTimeAsync(600))

  // The Lookup revises Q3, clearing its tick, and adds Q4 after it.
  api.change(next => {
    const q3 = next.reply!.questions[2]!

    next.reply!.questions[2] = { ...ask('Q3', 'Sync how, and when'), mark: 'updated', earlier: [{ title: q3.title, text: q3.text, recommended: q3.recommended, choices: q3.choices }] }
    next.reply!.questions.push({ ...ask('Q4', 'Migrate old data'), mark: 'new' })
    next.drafts = [null, { kind: 'accepted' }, null, null]
    next.lookups = next.lookups?.map(one => ({ ...one, endedAt: '2026-12-22T12:00:00.000Z' }))
  })
  await act(() => vi.advanceTimersByTimeAsync(1100))
  await waitFor(() => expect(row('Q3')).toHaveTextContent('Sync how, and when'))

  await u.click(row('Q1'))
  await u.click(accept('Q1'))
  expect(opened()).toEqual(['Q3'])
  await u.click(accept('Q3'))
  expect(opened()).toEqual(['Q4'])
})

// ---------------------------------------------------------------- Own words
// A question answered in the user's own words shows a pencil for its accept box.
const pencil = (id: string) => screen.getByRole('button', { name: `Answered ${id} in your own words. Accept the recommendation instead` })

test('the row and the card show the checkbox when empty, the green check when accepted and the pencil in own words', async () => {
  mount()
  const u = user()

  await screen.findByText('Offline first')
  expect(accept('Q1')).not.toBeChecked()
  await u.click(accept('Q1'))
  expect(accept('Q1')).toBeChecked()

  await u.click(row('Q2'))
  expect(accept('Q2')).not.toBeChecked()
  await u.type(field('Q2'), 'Files')
  expect(pencil('Q2')).toHaveClass('qpencil')
  expect(screen.queryByRole('checkbox', { name: 'Accept Q2' })).toBeNull()
  await u.tab()
  expect(pencil('Q2').closest('.qrow')).toBeTruthy()
  expect(row('Q2')).toHaveTextContent('✎ You: Files')
})

test('the pencil accepts and hides the text; unticking brings the text back', async () => {
  const run = runWith(turnOf(null, ROUND_1))

  run.turns[0]!.drafts = [null, { kind: 'text', text: 'Files' }, null]
  mount(run)
  const u = user()

  await screen.findByText('Offline first')
  await u.click(pencil('Q2'))
  expect(accept('Q2')).toBeChecked()
  expect(document.activeElement).toBe(accept('Q2'))
  expect(row('Q2')).toHaveTextContent('✓ SQLite')
  await act(() => vi.advanceTimersByTimeAsync(600))
  await waitFor(() => expect(api.to('draft').at(-1)).toEqual({ id: 'run-1', round: 1, answers: [null, { kind: 'accepted', hidden: 'Files' }, null] }))

  await u.click(accept('Q2'))
  expect(pencil('Q2')).toBeTruthy()
  await u.click(row('Q2'))
  expect(field('Q2')).toHaveTextContent(/^Files$/)
})

test('the pencil in an open card accepts and moves on to the next unanswered question', async () => {
  mount()
  const u = user()

  await u.click(await screen.findByRole('button', { name: /^Q1 / }))
  await u.type(field('Q1'), 'Desktop only')
  await u.click(pencil('Q1'))
  expect(opened()).toEqual(['Q2'])
  expect(accept('Q1')).toBeChecked()
})

test('clearing the field brings the checkbox back, and the question counts as unanswered', async () => {
  mount()
  const u = user()

  await u.click(await screen.findByRole('button', { name: /^Q1 / }))
  await u.type(field('Q1'), 'No')
  expect(pencil('Q1')).toBeTruthy()
  expect(screen.getByText('2 unanswered')).toBeTruthy()
  await u.type(field('Q1'), '{Backspace}{Backspace}')
  expect(accept('Q1')).not.toBeChecked()
  expect(screen.getByText('3 unanswered')).toBeTruthy()
})

test('the pencil is named for what it does and works with Space and Enter', async () => {
  const run = runWith(turnOf(null, ROUND_1))

  run.turns[0]!.drafts = [{ kind: 'text', text: 'Desktop' }, { kind: 'text', text: 'Files' }, null]
  mount(run)
  const u = user()

  await screen.findByText('Offline first')
  pencil('Q1').focus()
  await u.keyboard(' ')
  expect(accept('Q1')).toBeChecked()
  pencil('Q2').focus()
  await u.keyboard('{Enter}')
  expect(accept('Q2')).toBeChecked()
  // The check that takes its place unticks the same way.
  await u.keyboard(' ')
  expect(pencil('Q2')).toBeTruthy()
})

// ---------------------------------------------------------------- The Markdown composer
const answerField = async (id: string) => {
  await user().click(await screen.findByRole('button', { name: new RegExp(`^${id} `) }))

  return screen.getByRole('textbox', { name: `Your answer to ${id}` })
}

test('typing a closing mark formats in place, and the Markdown is what is sent', async () => {
  mount()
  const field = await answerField('Q3')
  const u = user()

  await u.type(field, 'Use **SQLite** now')
  expect(within(field).getByText('SQLite', { selector: 'strong' })).toBeTruthy()
  expect(field).not.toHaveTextContent('*')
  await u.type(field, ', *always*, `db.sqlite` and [[the docs](https://example.com/d)')
  expect(within(field).getByText('always', { selector: 'em' })).toBeTruthy()
  expect(within(field).getByText('db.sqlite', { selector: 'code' })).toBeTruthy()
  expect(within(field).getByText('the docs', { selector: 'a' })).toBeTruthy()

  await u.click(accept('Q1'))
  await u.click(accept('Q2'))
  await u.click(within(rounds()).getByRole('button', { name: 'Submit' }))
  await waitFor(() => expect(api.to('answer')).toHaveLength(1))
  expect(api.to('answer')[0]).toMatchObject({ answers: [{ kind: 'accepted' }, { kind: 'accepted' }, { kind: 'text', text: 'Use **SQLite** now, *always*, `db.sqlite` and [the docs](https://example.com/d)' }] })
})

test('a lone star, or stars round spaces, stay as typed', async () => {
  mount()
  const field = await answerField('Q3')

  await user().type(field, '2 * 3 * 4 and *x')
  expect(within(field).queryByText(/./, { selector: 'em' })).toBeNull()
  expect(field).toHaveTextContent('2 * 3 * 4 and *x')
})

test('`- ` or `1. ` at a line start begins a list, and Enter makes new lines and items', async () => {
  mount()
  const field = await answerField('Q3')
  const u = user()

  await u.type(field, 'Steps:{Enter}- one{Enter}two{Enter}{Enter}1. first{Enter}second{Enter}{Enter}Done - really')
  expect(within(field).getAllByRole('listitem').map(item => item.textContent?.replace(/\u200b/g, ''))).toEqual(['one', 'two', 'first', 'second'])
  expect(field.querySelector('ul')).not.toBeNull()
  expect(field.querySelector('ol')).not.toBeNull()

  await u.click(screen.getByRole('button', { name: 'Close Q3' }))
  await act(() => vi.advanceTimersByTimeAsync(600))
  await waitFor(() => expect(api.to('draft').at(-1)).toMatchObject({ answers: [null, null, { kind: 'text', text: 'Steps:\n\n- one\n- two\n\n1. first\n2. second\n\nDone - really' }] }))
})

test('Ctrl/Cmd+B and Ctrl/Cmd+I toggle bold and italic', async () => {
  mount()
  const field = await answerField('Q3')
  const u = user()

  await u.type(field, 'plain ')
  await u.keyboard('{Control>}b{/Control}loud{Control>}b{/Control} then {Meta>}i{/Meta}soft{Meta>}i{/Meta} end')
  expect(within(field).getByText('loud', { selector: 'strong' })).toBeTruthy()
  expect(within(field).getByText('soft', { selector: 'em' })).toBeTruthy()

  // On a selection: formats it, and again takes it off.
  const word = Array.from(field.childNodes).find(node => node.nodeType === Node.TEXT_NODE && node.textContent!.includes('end'))!
  const range = document.createRange()

  range.setStart(word, word.textContent!.indexOf('end'))
  range.setEnd(word, word.textContent!.indexOf('end') + 3)
  document.getSelection()!.removeAllRanges()
  document.getSelection()!.addRange(range)
  await u.keyboard('{Control>}b{/Control}')
  expect(within(field).getByText('end', { selector: 'strong' })).toBeTruthy()
  await u.keyboard('{Control>}b{/Control}')
  expect(within(field).queryByText('end', { selector: 'strong' })).toBeNull()

  await u.click(screen.getByRole('button', { name: 'Close Q3' }))
  await act(() => vi.advanceTimersByTimeAsync(600))
  await waitFor(() => expect(api.to('draft').at(-1)).toMatchObject({ answers: [null, null, { kind: 'text', text: 'plain **loud** then *soft* end' }] }))
})

test('pasted Markdown is formatted at once, and raw HTML stays text', async () => {
  mount()
  const field = await answerField('Q3')
  const u = user()

  await u.click(field)
  await u.paste('Keep **this** and <b onclick="x()">that</b> ')
  expect(within(field).getByText('this', { selector: 'strong' })).toBeTruthy()
  expect(field.querySelector('b')).toBeNull()
  expect(field).toHaveTextContent('Keep this and <b onclick="x()">that</b>')

  await u.paste('\n- one\n- two')
  expect(within(field).getAllByRole('listitem').map(item => item.textContent)).toEqual(['one', 'two'])

  await u.click(screen.getByRole('button', { name: 'Close Q3' }))
  await act(() => vi.advanceTimersByTimeAsync(600))
  await waitFor(() => expect(api.to('draft').at(-1)).toMatchObject({ answers: [null, null, { kind: 'text', text: 'Keep **this** and <b onclick="x()">that</b>\n\n- one\n- two' }] }))
})

test('the field grows from one line to ten, then scrolls', async () => {
  mount()
  const field = await answerField('Q3')

  expect(field).toHaveAttribute('aria-multiline', 'true')
  expect(field.style.minHeight).toContain('1lh')
  expect(field.style.maxHeight).toContain('10lh')
  expect(field.style.overflowY).toBe('auto')
  expect(field.style.height).toBe('')
})

test('a choice chip fills the field with that choice and clears accept', async () => {
  mount()
  const u = user()

  await u.click(accept(await screen.findByText('Q1').then(() => 'Q1')))
  await u.click(row('Q1'))
  await u.click(screen.getByRole('button', { name: 'Later' }))
  expect(pencil('Q1')).toBeTruthy()
  const field = screen.getByRole('textbox', { name: 'Your answer to Q1' })

  expect(field).toHaveTextContent(/^Later$/)
  await u.type(field, ' **please**')
  await u.click(screen.getByRole('button', { name: 'No' }))
  expect(field).toHaveTextContent(/^No$/)

  await u.click(accept('Q2'))
  await u.click(accept('Q3'))
  await u.click(within(rounds()).getByRole('button', { name: 'Submit' }))
  await waitFor(() => expect(api.to('answer')).toHaveLength(1))
  expect(api.to('answer')[0]).toMatchObject({ answers: [{ kind: 'text', text: 'No' }, { kind: 'accepted' }, { kind: 'accepted' }] })
})

test('with a send action, Enter sends and Shift+Enter starts a new line, focus staying put', async () => {
  const sent: string[] = []

  function Chat() {
    const [text, setText] = React.useState('')

    return (
      <Composer
        label="Message"
        placeholder="Say something"
        value={text}
        onChange={setText}
        onSend={() => {
          sent.push(text)
          setText('')
        }}
      />
    )
  }

  render(<Chat />)
  const field = screen.getByRole('textbox', { name: 'Message' })
  const u = user()

  expect(field).toHaveAttribute('data-placeholder', 'Say something')
  await u.type(field, 'one{Shift>}{Enter}{/Shift}**two**{Enter}')
  expect(sent).toEqual(['one\n**two**'])
  expect(field).toHaveTextContent(/^$/)
  expect(document.activeElement).toBe(field)
})

const chat = () => screen.getByRole('region', { name: 'Side chat' })
const chatField = () => within(chat()).getByRole('textbox', { name: 'Message the run' })

test('the Side chat field sends on Enter, starts a new line on Shift+Enter, and keeps focus', async () => {
  mount()
  const u = user()

  await screen.findByText('Offline first')
  await u.click(chatField())
  await u.keyboard('Why SQLite?{Shift>}{Enter}{/Shift}And offline?')
  expect(chatField()).toHaveTextContent(/Why SQLite\?\s*And offline\?/)
  expect(api.to('reply')).toHaveLength(0)

  await u.keyboard('{Enter}')
  await waitFor(() => expect(api.to('reply')).toHaveLength(1))
  expect(api.to('reply')[0]).toMatchObject({ id: 'run-1', round: 1, text: expect.stringMatching(/^Why SQLite\?\n+And offline\?$/) })
  expect(chatField()).toHaveTextContent(/^$/)
  expect(document.activeElement).toBe(chatField())
  // What the user said shows in the Round's group.
  expect(within(chat()).getByText(/Why SQLite\?/, { selector: '.chat-you *' })).toBeTruthy()
})

test('sending from the Side chat saves the open Round’s drafts first and never submits them', async () => {
  mount()
  const u = user()

  await u.click(await screen.findByRole('button', { name: /^Q1 / }))
  await u.type(screen.getByRole('textbox', { name: 'Your answer to Q1' }), 'Only on desktop')
  await u.click(accept('Q2'))
  // Sent before the typing pause has saved them.
  await u.type(chatField(), 'Why?{Enter}')

  await waitFor(() => expect(api.to('reply')).toHaveLength(1))
  expect(api.to('reply')[0]).toMatchObject({ answers: [{ kind: 'text', text: 'Only on desktop' }, { kind: 'accepted' }, null] })
  expect(api.to('answer')).toHaveLength(0)
})

test('a message sent while the run works shows as queued, in the group of the Round it was sent in', async () => {
  mount(runWith(turnOf(null, ROUND_1), turnOf([{ kind: 'accepted' }, { kind: 'accepted' }, { kind: 'accepted' }], null)))
  const u = user()

  await u.type(await within(chat()).findByRole('textbox', { name: 'Message the run' }), 'Ship it in March.{Enter}')
  await waitFor(() => expect(api.to('reply')).toHaveLength(1))
  expect(api.to('reply')[0]).toMatchObject({ round: 2, text: 'Ship it in March.', answers: [] })

  const entry = await within(chat()).findByText('Ship it in March.')
  const group = entry.closest('.chat-group') as HTMLElement

  expect(within(group).getByRole('button', { name: 'Round 2' })).toBeTruthy()
  expect(entry.closest('.chat-you')).toHaveTextContent('queued')
})

test('a message the run was sent shows in the group of the Round it was said in, not as queued', async () => {
  const aside = { ...turnOf(null, ROUND_1), aside: { text: 'Why SQLite?', round: 1 } }

  mount(runWith(turnOf(null, ROUND_1), aside))
  const entry = await within(chat()).findByText('Why SQLite?')
  const group = entry.closest('.chat-group') as HTMLElement

  expect(within(group).getByRole('button', { name: 'Round 1' })).toBeTruthy()
  expect(entry.closest('.chat-you')).not.toHaveTextContent('queued')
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

// ---------------------------------------------------------------- Attachments
const png = (name = 'mock.png') => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], name, { type: 'image/png' })
const pasteFiles = (field: HTMLElement, ...files: File[]) => fireEvent.paste(field, { clipboardData: { files, types: ['Files'], getData: () => '' } })
const thumbnails = () => screen.queryAllByRole('link', { name: /\.(png|md|txt)$/ })

test('pasted or dropped files show as thumbnails above the text, each opening the file, and are sent with the answer', async () => {
  mount()
  const field = await answerField('Q3')
  const u = user()

  await u.type(field, 'Like this')
  pasteFiles(field, png())
  fireEvent.drop(field, { dataTransfer: { files: [new File(['# Notes'], 'notes.md', { type: 'text/markdown' })], types: ['Files'] } })
  await waitFor(() => expect(thumbnails()).toHaveLength(2))

  const [image, notes] = thumbnails()
  const list = screen.getByRole('list', { name: 'Attachments to Your answer to Q3' })

  // Above the text, before it in the tab order.
  expect(list.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(image).toHaveAttribute('href', `/_/api/projects/app/ideas/42/run/attachments/run-1/${'1'.padStart(16, '0')}.png`)
  expect(image).toHaveAttribute('target', '_blank')
  expect(image?.querySelector('img')).toHaveAttribute('src', image?.getAttribute('href'))
  expect(notes).toHaveTextContent('notes.md')
  expect(field).toHaveTextContent(/^Like this$/)

  await u.click(accept('Q1'))
  await u.click(accept('Q2'))
  await u.click(within(rounds()).getByRole('button', { name: 'Submit' }))
  await waitFor(() => expect(api.to('answer')).toHaveLength(1))
  expect(api.to('answer')[0]).toMatchObject({
    answers: [{ kind: 'accepted' }, { kind: 'accepted' }, { kind: 'text', text: 'Like this', attachments: [{ name: 'mock.png', type: 'image/png', size: 4 }, { name: 'notes.md', type: 'text/markdown' }] }],
  })
})

test('the x removes a thumbnail, and so do Delete and Backspace on a focused one, focus moving on', async () => {
  mount()
  const field = await answerField('Q3')
  const u = user()

  pasteFiles(field, png('one.png'), png('two.png'), png('three.png'))
  await waitFor(() => expect(thumbnails()).toHaveLength(3))

  await u.click(screen.getByRole('button', { name: 'Remove two.png' }))
  expect(thumbnails().map(one => one.textContent)).toEqual(['one.png', 'three.png'])

  thumbnails()[0]?.focus()
  await u.keyboard('{Delete}')
  expect(thumbnails().map(one => one.textContent)).toEqual(['three.png'])
  expect(document.activeElement).toBe(thumbnails()[0])
  await u.keyboard('{Backspace}')
  expect(thumbnails()).toHaveLength(0)
  expect(document.activeElement).toBe(field)

  await act(() => vi.advanceTimersByTimeAsync(600))
  await waitFor(() => expect(api.to('draft').at(-1)).toMatchObject({ answers: [null, null, null] }))
})

test('a file only attached counts as an answer, and a ticked accept box hides it and never sends it', async () => {
  mount()
  const field = await answerField('Q3')
  const u = user()

  pasteFiles(field, png())
  await waitFor(() => expect(thumbnails()).toHaveLength(1))
  expect(screen.getByText('2 unanswered')).toBeTruthy()

  await u.click(accept('Q3'))
  await u.click(row('Q3'))
  expect(thumbnails()).toHaveLength(0)
  await act(() => vi.advanceTimersByTimeAsync(600))
  await waitFor(() => expect(api.to('draft').at(-1)).toMatchObject({ answers: [null, null, { kind: 'accepted', hidden: '', attachments: [{ name: 'mock.png' }] }] }))
  await u.click(accept('Q3'))
  expect(thumbnails()).toHaveLength(1)
  await u.click(accept('Q3'))

  await u.click(accept('Q1'))
  await u.click(accept('Q2'))
  await u.click(within(rounds()).getByRole('button', { name: 'Submit' }))
  await waitFor(() => expect(api.to('answer')).toHaveLength(1))
  expect(api.to('answer')[0]).toEqual(expect.objectContaining({ answers: [{ kind: 'accepted' }, { kind: 'accepted' }, { kind: 'accepted' }] }))
})

test('a file over 10 MB, or of a type a run can\'t read, is refused with a message and never sent', async () => {
  mount()
  const field = await answerField('Q3')

  pasteFiles(field, new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'huge.png', { type: 'image/png' }))
  expect(await screen.findByRole('alert')).toHaveTextContent("huge.png is over 10 MB, so it wasn't attached.")
  pasteFiles(field, new File(['MZ'], 'setup.exe'))
  expect(await screen.findByRole('alert')).toHaveTextContent("setup.exe can't be attached: only images (png, jpg, gif, webp) and documents (pdf, md, txt, csv, json and code files).")
  expect(thumbnails()).toHaveLength(0)
  expect(api.sent.filter(one => one.path.includes('/attachments/'))).toHaveLength(0)
})

test('files pasted into the Side chat field show as thumbnails and go with the message', async () => {
  mount()
  const u = user()

  await screen.findByText('Offline first')
  await u.click(chatField())
  pasteFiles(chatField(), png())
  await waitFor(() => expect(within(chat()).getAllByRole('link', { name: 'mock.png' })).toHaveLength(1))
  await u.keyboard('Like this?{Enter}')
  await waitFor(() => expect(api.to('reply')).toHaveLength(1))
  expect(api.to('reply')[0]).toMatchObject({ text: 'Like this?', attachments: [{ name: 'mock.png', type: 'image/png' }] })
  expect(within(chat()).queryAllByRole('link', { name: 'mock.png' })).toHaveLength(0)
})
