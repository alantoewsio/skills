// Build it in the flyout (Stage panels Interaction spec, on Idea #8): it
// starts a Build run that goes on from grooming, shown as the next stage on
// the rail, with each permission prompt of its harness to allow or deny.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { GroomingFlyout } from '../flyout.tsx'
import { TICKETS_ROUND_1, TICKETS_SUMMARY } from '../../server/test/grilling-rounds.ts'
import type { HarnessId, RunReply, SkillRun } from '../../server/types.ts'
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
  // The card's next stages are pinned to the foot of the Rounds section.
  await screen.findByRole('region', { name: 'Shared understanding' })

  return within(screen.getByRole('region', { name: 'Rounds' })).getByRole('button', { name: 'Build it' })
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

  api.ask({ id: 'p1', tool: 'Bash', text: 'npm test', said: 'Run the tests' })
  api.ask({ id: 'p2', tool: 'Write', text: 'src/offline.ts', edits: [{ path: 'src/offline.ts', before: '', after: 'export const offline = true' }] })
  await tick()
  const first = await screen.findByRole('listitem', { name: 'Bash wants to run: npm test' })
  const second = screen.getByRole('listitem', { name: 'Write wants to write: src/offline.ts' })

  // The command comes first; the agent's description is marked as its words.
  expect(within(first).getByLabelText('Command')).toHaveTextContent('npm test')
  expect(within(first).getByText(/The agent says:/)).toHaveTextContent('The agent says: Run the tests')
  // A write shows what it would write.
  expect(within(second).getByRole('table', { name: 'Write to src/offline.ts' })).toHaveTextContent('export const offline = true')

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

// The Build dashboard (#83): what works, how big the change is, how long it
// takes, with the time it waited on the user apart.
const MINUTE = 60_000
const AT = Date.parse('2026-12-22T12:00:00.000Z')
const later = (minutes: number) => new Date(AT + minutes * MINUTE).toISOString()
// The clock goes on as the test waits, so a time may be a second or so on.

const startBuild = async () => {
  mount('claude')
  await waitFor(async () => expect(await buildIt()).toBeEnabled())
  await userEvent.click(await buildIt())

  return screen.findByRole('region', { name: 'Build' })
}

test('while Build works, its dashboard shows the agent at work, the lines and files of its change, and the time with waiting apart', async () => {
  const panel = await startBuild()
  const run = api.run as SkillRun

  run.lines = { added: 6, removed: 1, changed: 2, files: 4, at: later(5) }
  api.ask({ id: 'p1', tool: 'Bash', text: 'npm test' })
  const [asked] = run.turns.at(-1)?.prompts ?? []

  if (asked !== undefined) {
    asked.askedAt = later(1)
    asked.answer = 'allowed'
    asked.answeredAt = later(3)
  }

  vi.setSystemTime(AT + 5 * MINUTE)
  await tick()
  const numbers = within(panel).getByRole('group', { name: 'Build numbers' })

  await waitFor(() => expect(numbers).toHaveTextContent('+6 added'))
  expect(numbers).toHaveTextContent('-1 removed')
  expect(numbers).toHaveTextContent('~2 changed')
  expect(numbers).toHaveTextContent('4 files')
  expect(numbers).toHaveTextContent(/5:0\d total/)
  expect(numbers).toHaveTextContent(/2:0\d waiting on you/)
  const agents = within(panel).getByRole('list', { name: 'Running agents' })

  expect(within(panel).getByText('1 agent running')).toBeTruthy()
  expect(within(agents).getByRole('listitem')).toHaveTextContent(/5:0\d/)

  // A prompt still asked counts as waiting until it is answered.
  api.ask({ id: 'p2', tool: 'Write', text: 'src/offline.ts' })
  const second = run.turns.at(-1)?.prompts?.[1]

  if (second !== undefined) {
    second.askedAt = later(4)
  }

  vi.setSystemTime(AT + 6 * MINUTE)
  await tick()
  await waitFor(() => expect(numbers).toHaveTextContent(/6:0\d total/))
  expect(numbers).toHaveTextContent(/4:0\d waiting on you/)
})

test("the dashboard lists each running sub-agent beside the Build's main agent, by its label", async () => {
  const panel = await startBuild()
  const run = api.run as SkillRun
  const turn = run.turns.at(-1)

  if (turn !== undefined) {
    turn.agents = [
      { id: 'toolu_a', label: 'Write the offline tests', startedAt: later(1), endedAt: null },
      { id: 'toolu_b', label: 'Explore', startedAt: later(1), endedAt: later(2) },
    ]
  }

  vi.setSystemTime(AT + 3 * MINUTE)
  await tick()
  await waitFor(() => expect(within(panel).getByText('2 agents running')).toBeTruthy())
  const agents = within(panel).getByRole('list', { name: 'Running agents' })

  expect(within(agents).getAllByRole('listitem')).toHaveLength(2)
  expect(agents).toHaveTextContent('Write the offline tests')
  expect(agents).not.toHaveTextContent('Explore')
})

test('the numbers stay on the finished Build, with no agent at work', async () => {
  const panel = await startBuild()
  const run = api.run as SkillRun

  run.lines = { added: 12, removed: 3, changed: 1, files: 2, at: later(8) }
  vi.setSystemTime(AT + 8 * MINUTE)
  api.reply(asReply({ message: 'Built.', isFinished: true, questions: [] }))
  run.endedAt = later(8)
  const last = run.turns.at(-1)

  if (last !== undefined) {
    last.endedAt = later(8)
  }

  await tick()
  await waitFor(() => expect(panel).toHaveTextContent('The Build is finished.'))
  vi.setSystemTime(AT + 60 * MINUTE)
  await tick()
  const numbers = within(panel).getByRole('group', { name: 'Build numbers' })

  expect(numbers).toHaveTextContent('+12 added')
  expect(numbers).toHaveTextContent('2 files')
  expect(numbers).toHaveTextContent('8:00 total')
  expect(numbers).not.toHaveTextContent('waiting on you')
  expect(within(panel).getByText('Idle')).toBeTruthy()
  expect(within(panel).queryByRole('list', { name: 'Running agents' })).toBeNull()
})

test('on another stage, the numbers show in a band above the footer while Build runs, and go when it ends', async () => {
  await startBuild()
  const run = api.run as SkillRun

  run.lines = { added: 6, removed: 1, changed: 2, files: 4, at: later(2) }
  vi.setSystemTime(AT + 2 * MINUTE)
  await tick()
  expect(screen.queryByRole('region', { name: 'Build progress' })).toBeNull()

  await userEvent.click(within(screen.getByRole('navigation', { name: 'Stages' })).getByRole('button', { name: 'Rounds' }))
  const band = await screen.findByRole('region', { name: 'Build progress' })

  expect(band).toHaveTextContent('1 agent running')
  expect(band).toHaveTextContent('+6')
  expect(band).toHaveTextContent('4 files')
  expect(band).toHaveTextContent(/2:0\d/)
  // Between the flyout's body and its token footer.
  expect(band.previousElementSibling).toHaveClass('fly-body')
  expect(band.nextElementSibling).toHaveClass('fly-foot')

  api.reply(asReply({ message: 'Built.', isFinished: true, questions: [] }))
  await tick()
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Build progress' })).toBeNull())
})

test('a question of the Build counts as waiting on the user, from its reply to the next turn', async () => {
  const panel = await startBuild()
  const run = api.run as SkillRun

  vi.setSystemTime(AT + 3 * MINUTE)
  api.reply(asReply({ message: 'Which store?', isFinished: false, questions: [] }))
  const first = run.turns.at(-1)

  if (first !== undefined) {
    first.endedAt = later(3)
  }

  run.state = 'waiting'
  vi.setSystemTime(AT + 7 * MINUTE)
  await tick()
  const numbers = within(panel).getByRole('group', { name: 'Build numbers' })

  await waitFor(() => expect(numbers).toHaveTextContent(/7:0\d total/))
  expect(numbers).toHaveTextContent(/4:0\d waiting on you/)
  expect(within(panel).getByText('Idle')).toBeTruthy()

  // Answered at 7: the next turn works, and the four minutes stay apart.
  run.turns.push({ ...turnOf([], null), startedAt: later(7) })
  run.state = 'working'
  vi.setSystemTime(AT + 9 * MINUTE)
  // A waiting run isn't polled: the page reads it again, as on focus.
  act(() => {
    window.dispatchEvent(new Event('focus'))
  })
  await tick()
  await waitFor(() => expect(numbers).toHaveTextContent(/9:0\d total/))
  expect(numbers).toHaveTextContent(/4:00 waiting on you/)
})
