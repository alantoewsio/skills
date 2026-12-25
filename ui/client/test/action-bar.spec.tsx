// Each stage's action row, pinned to the foot of the stage section (ticket
// #113): outside the scrolling content, above the drag handle to the Side
// chat, and hidden while the section is collapsed. Over the fake API.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { GroomingFlyout } from '../flyout.tsx'
import { SetupSection } from '../setup.tsx'
import { TICKETS_ROUND_1, TICKETS_SUMMARY } from '../../server/test/grilling-rounds.ts'
import type { Answer, Project, ProposedTicket, RunReply, RunTurn, SkillRun } from '../../server/types.ts'
import { ask, fakeApi, IDEA, PROJECT, roundOf, runWith, setupWith, turnOf } from './fake-api.ts'
import { openStage } from './stages.ts'

let api: ReturnType<typeof fakeApi>

const YES: Answer = { kind: 'accepted' }
const asReply = (raw: object): RunReply => ({ message: '', evidence: [], ...(raw as Omit<RunReply, 'message' | 'evidence'>) }) as RunReply
const ROUND_1 = asReply({ ...TICKETS_ROUND_1, questions: TICKETS_ROUND_1.questions.map(question => ({ ...question, change: null })) })
const SUMMED = [turnOf(null, ROUND_1), turnOf([YES, YES, YES], asReply(TICKETS_SUMMARY))]
const SPEC = { title: 'Offline mode', body: '## Problem Statement\n\nThe app needs **a network** to work.' }
const DRAFT: RunTurn = { ...turnOf(null, asReply({ info: 'The spec.', isFinished: false, questions: [], summary: null, tickets: null, spec: SPEC })), step: 'spec' }
const ticket = (key: string, title: string, wave: number): ProposedTicket => ({ key, title, body: `## What to build\n\n**${title}**.`, blockedBy: [], wave })
const BOARD: RunTurn = { ...turnOf(null, asReply({ info: 'Two tickets.', isFinished: false, questions: [], summary: null, tickets: [ticket('T1', 'Local store', 1), ticket('T2', 'Sync queue', 1)] })), step: 'tickets' }
const BUILT: SkillRun = {
  ...runWith(turnOf(null, { message: 'Built, and pull request #90 is open.', evidence: [], isFinished: true, questions: [] })),
  id: 'build-1',
  skill: 'build',
  worktree: { path: '/data/worktrees/0123456789abcdef/build-idea-42', branch: 'build/idea-42', base: 'a1b2c3d' },
  pr: { number: 90, url: 'https://github.com/acme/app/pull/90' },
}

const mount = (run: SkillRun, options: Parameters<typeof fakeApi>[1] = {}) => {
  api = fakeApi(run, options)
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={() => undefined} />)
}

const user = () => userEvent.setup({ advanceTimers: ms => vi.advanceTimersByTime(ms) })
// The foot of the stage section, where its action row is pinned.
const footOf = (section: HTMLElement) => section.querySelector<HTMLElement>(':scope > .section-foot')
const expectPinned = (section: HTMLElement, element: HTMLElement) => {
  expect(element.closest('.section-foot')).toBe(footOf(section))
  expect(element.closest('.section-scroll')).toBeNull()
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('the Rounds Submit bar, with its unanswered count, is pinned below the scrolling questions', async () => {
  mount(runWith(turnOf(null, roundOf('Idea #42.', ask('Q1', 'Offline first'), ask('Q2', 'Which store')))))
  await screen.findByText('Offline first')
  const rounds = screen.getByRole('region', { name: 'Rounds' })

  expectPinned(rounds, within(rounds).getByRole('button', { name: 'Submit' }))
  expectPinned(rounds, within(rounds).getByRole('button', { name: 'Accept remaining recommendations' }))
  expectPinned(rounds, within(rounds).getByText('2 unanswered'))
  expect(within(rounds).getByText('Offline first').closest('.section-scroll')).not.toBeNull()
})

test('the foot sits after the scroll area and above the drag handle to the Side chat', async () => {
  mount(runWith(turnOf(null, roundOf('Idea #42.', ask('Q1', 'Offline first')))))
  await screen.findByText('Offline first')
  const rounds = screen.getByRole('region', { name: 'Rounds' })
  const foot = footOf(rounds)!
  const handle = screen.getByRole('separator', { name: 'Resize Rounds and Side chat' })

  expect(foot.previousElementSibling).toHaveClass('section-scroll')
  expect(foot.compareDocumentPosition(handle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('collapsing the stage section hides its action bar, and expanding brings it back', async () => {
  mount(runWith(turnOf(null, roundOf('Idea #42.', ask('Q1', 'Offline first')))))
  await screen.findByText('Offline first')
  const rounds = screen.getByRole('region', { name: 'Rounds' })

  expect(footOf(rounds)).toBeVisible()
  await user().click(screen.getByRole('button', { name: 'Collapse Rounds' }))
  await waitFor(() => expect(footOf(rounds)).not.toBeVisible())
  await user().click(screen.getByRole('button', { name: 'Expand Rounds' }))
  await waitFor(() => expect(footOf(rounds)).toBeVisible())
})

test('the Shared understanding’s Next buttons are pinned in the Rounds foot', async () => {
  mount(runWith(...SUMMED))
  const card = await screen.findByRole('region', { name: 'Shared understanding' })
  const rounds = screen.getByRole('region', { name: 'Rounds' })

  expect(card.closest('.section-scroll')).not.toBeNull()
  expectPinned(rounds, within(rounds).getByRole('button', { name: 'Write the spec' }))
  expectPinned(rounds, within(rounds).getByRole('button', { name: 'Build it' }))
})

test('the Spec’s Approve and Revise are pinned, and the revise form takes their place until it is closed', async () => {
  mount(runWith(...SUMMED, DRAFT))
  await openStage('Spec', user())
  const spec = await screen.findByRole('region', { name: 'Spec' })

  expectPinned(spec, within(spec).getByRole('button', { name: 'Approve and publish' }))
  expect(within(spec).getByRole('article', { name: 'Spec draft' }).closest('.section-scroll')).not.toBeNull()
  await user().click(within(spec).getByRole('button', { name: 'Revise' }))
  expectPinned(spec, within(spec).getByRole('textbox', { name: 'What to change' }))
  expectPinned(spec, within(spec).getByRole('button', { name: 'Send' }))
  expect(within(spec).queryByRole('button', { name: 'Approve and publish' })).toBeNull()
  await user().click(within(spec).getByRole('button', { name: 'Cancel' }))
  expectPinned(spec, within(spec).getByRole('button', { name: 'Approve and publish' }))
  expectPinned(spec, within(spec).getByRole('button', { name: 'Revise' }))
})

test('the Tickets’ Approve and Revise are pinned, and the revise form takes their place until it is closed', async () => {
  mount(runWith(...SUMMED, BOARD))
  await openStage('Tickets', user())
  const tickets = await screen.findByRole('region', { name: 'Tickets' })

  expectPinned(tickets, await within(tickets).findByRole('button', { name: 'Approve and create' }))
  await user().click(within(tickets).getByRole('button', { name: 'Revise' }))
  expectPinned(tickets, within(tickets).getByRole('textbox', { name: 'What to change' }))
  expect(within(tickets).queryByRole('button', { name: 'Approve and create' })).toBeNull()
  await user().click(within(tickets).getByRole('button', { name: 'Cancel' }))
  expectPinned(tickets, within(tickets).getByRole('button', { name: 'Approve and create' }))
})

test('UAT’s three rows are one pinned bar, and each button keeps its behaviour', async () => {
  mount(BUILT, { harness: 'claude' })
  await openStage('UAT', user())
  const uat = await screen.findByRole('region', { name: 'UAT' })
  const generate = await within(uat).findByRole('button', { name: 'Generate test plan' })
  const launch = await within(uat).findByRole('button', { name: 'Build and launch' })
  const merge = within(uat).getByRole('button', { name: 'Merge PR #90' })

  for (const button of [generate, launch, merge]) {
    expectPinned(uat, button)
  }

  await user().click(merge)
  await user().click(await screen.findByRole('button', { name: 'Not yet' }))
  await user().click(generate)
  await waitFor(() => expect(api.sent.some(one => one.method === 'POST' && one.path.endsWith('/uat-plan'))).toBe(true))
})

test('Build keeps its actions in its scrolling content, with nothing pinned', async () => {
  mount(BUILT, { harness: 'claude' })
  await openStage('Build', user())
  const build = await screen.findByRole('region', { name: 'Build' })

  expect(footOf(build)).toBeEmptyDOMElement()
})

test('the setup run’s Rounds keep the Submit bar inline', async () => {
  api = fakeApi(null, { setup: setupWith(turnOf(null, roundOf('Found it.', ask('Q1', 'Issue tracker', { recommended: 'GitHub' })))) })
  vi.stubGlobal('fetch', api.fetch)
  render(<SetupSection project={{ ...PROJECT, trackerProblem: null } as Project} />)
  await user().click(await screen.findByRole('button', { name: /Setup in progress/ }))
  const dialog = await screen.findByRole('dialog', { name: 'Set up dev skills' })
  const rounds = within(dialog).getByRole('region', { name: 'Rounds' })
  const submit = await within(rounds).findByRole('button', { name: 'Submit' })

  expect(submit.closest('.section-scroll')).not.toBeNull()
})
