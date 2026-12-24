// The Idea page's Next steps: the stages it can start, each opening the
// grooming flyout on its screen, then the skill commands to copy, collapsed.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, test, vi } from 'vitest'

import { IdeaDetail } from '../views.tsx'
import { TICKETS_ROUND_1, TICKETS_SUMMARY } from '../../server/test/grilling-rounds.ts'
import type { Answer, Idea, RunReply, RunTurn, SkillRun } from '../../server/types.ts'
import { fakeApi, IDEA, PROJECT, runWith, turnOf } from './fake-api.ts'

const YES: Answer = { kind: 'accepted' }
const asReply = (raw: object): RunReply => ({ message: '', evidence: [], ...(raw as Omit<RunReply, 'message' | 'evidence'>) }) as RunReply
const ROUND_1 = asReply({ ...TICKETS_ROUND_1, questions: TICKETS_ROUND_1.questions.map(question => ({ ...question, change: null })) })
const SUMMED: RunTurn[] = [turnOf(null, ROUND_1), turnOf([YES, YES, YES], asReply(TICKETS_SUMMARY))]

const ideaWith = (over: Partial<Idea>): Idea => ({ ...PROJECT.ideas[0]!, ...over })

const mount = (run: SkillRun | null, idea: Idea) => {
  const api = fakeApi(run)
  const onNext = vi.fn()

  vi.stubGlobal('fetch', api.fetch)
  render(<IdeaDetail project={{ ...PROJECT, ideas: [idea] }} idea={idea} onOpenPr={() => undefined} onNext={onNext} />)

  return onNext
}

const section = () => screen.findByRole('region', { name: 'Next steps' })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('a grooming at its Shared understanding offers every next stage, and a click opens the flyout to start it', async () => {
  const onNext = mount(runWith(...SUMMED), ideaWith({ commands: ['/to-spec-idea 42'] }))
  const shown = await section()
  const buttons = await within(shown).findAllByRole('button', { name: /Prototype|Write the spec|Break into tickets|Build it/ })

  expect(buttons.map(button => button.textContent)).toEqual(['Prototype', 'Write the spec', 'Break into tickets', 'Build it'])

  await userEvent.click(within(shown).getByRole('button', { name: 'Break into tickets' }))

  expect(onNext).toHaveBeenCalledWith('tickets')
})

test('an Idea with a spec and no grooming going offers Build it', async () => {
  const onNext = mount(null, ideaWith({ status: 'has-spec', linked: [90], commands: ['/to-tickets-idea 42', '/implement-idea 42'] }))
  const shown = await section()

  await userEvent.click(await within(shown).findByRole('button', { name: 'Build it' }))

  expect(onNext).toHaveBeenCalledWith('build')
  expect(within(shown).queryByRole('button', { name: 'Break into tickets' })).toBeNull()
})

test('the commands to copy are collapsed under Copy commands', async () => {
  mount(null, ideaWith({ status: 'new', commands: ['/groom-idea 42'] }))
  const shown = await section()
  const toggle = within(shown).getByRole('button', { name: 'Copy commands' })

  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(within(shown).queryByText('/groom-idea 42')).toBeNull()

  await userEvent.click(toggle)

  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(within(shown).getByText('/groom-idea 42')).toBeVisible()
})

test('tickets whose create left the Idea short of has-tickets can be broken down again; once it moved, only Build it is left', async () => {
  const board: RunTurn = { ...turnOf(null, asReply({ info: 'One ticket.', isFinished: false, questions: [], summary: null, tickets: [{ key: 'T1', title: 'Local store', body: 'Store.', blockedBy: [], wave: 1 }] })), step: 'tickets' }
  const created = (isAsAccepted: boolean): RunTurn => ({
    ...turnOf(null, asReply({ info: 'Created.', isFinished: false, questions: [], summary: null, tickets: null })),
    step: 'create-tickets',
    change: { kind: 'idea-status', idea: IDEA, from: 'grooming', to: 'has-tickets' },
    written: { idea: { statuses: [isAsAccepted ? 'has-tickets' : 'grooming'], isOpen: true, linked: [] }, error: null, isAsAccepted },
  })
  const names = async () => (await within(await section()).findAllByRole('button', { name: /Prototype|Write the spec|Break into tickets|Build it/ })).map(button => button.textContent)

  mount(runWith(...SUMMED, board, created(false)), ideaWith({}))
  expect(await names()).toContain('Break into tickets')
  cleanup()

  mount(runWith(...SUMMED, board, created(true)), ideaWith({}))
  expect(await names()).toEqual(['Build it'])
})
