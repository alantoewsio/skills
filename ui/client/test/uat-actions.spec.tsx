// The UAT stage's Build and launch and Merge PR (Stage panels Interaction
// spec, on Idea #8; ticket #86), over the fake API: nothing is launched or
// merged for real.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { GroomingFlyout } from '../flyout.tsx'
import type { PrCheck, SkillRun } from '../../server/types.ts'
import { fakeApi, IDEA, PROJECT, runWith, turnOf } from './fake-api.ts'

let api: ReturnType<typeof fakeApi>

const DONE = { message: 'Built, and pull request #90 is open.', evidence: [], isFinished: true, questions: [] }
const BUILT: SkillRun = {
  ...runWith(turnOf(null, DONE)),
  id: 'build-1',
  skill: 'build',
  worktree: { path: '/data/worktrees/0123456789abcdef/build-idea-42', branch: 'build/idea-42', base: 'a1b2c3d' },
  pr: { number: 90, url: 'https://github.com/acme/app/pull/90' },
}

const check = (name: string, bucket: string): PrCheck => ({ name, bucket, link: `https://github.com/acme/app/actions/runs/${name}` })

const mount = async (setup: (fake: typeof api) => void = () => undefined) => {
  api = fakeApi(BUILT, { harness: 'claude' })
  setup(api)
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={() => undefined} />)
  const rail = screen.getByRole('navigation', { name: 'Stages' })

  await waitFor(() => expect(within(rail).getByRole('button', { name: 'UAT' })).toBeEnabled())
  await userEvent.click(within(rail).getByRole('button', { name: 'UAT' }))

  return screen.findByRole('region', { name: 'UAT' })
}

const posted = (end: string) => api.sent.filter(one => one.method === 'POST' && one.path.endsWith(end)).map(one => one.body)

// Polling is every second while something runs.
const tick = () => act(() => vi.advanceTimersByTimeAsync(1100))

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('with a launch config, Build and launch runs it, streams its output, and Stop ends it', async () => {
  const panel = await mount(fake => {
    fake.launchConfig = { source: 'launch.json', name: 'web', argv: ['npm', 'run', 'dev'], build: null }
  })

  expect(await within(panel).findByText(/from the project's \.claude\/launch\.json/)).toBeTruthy()
  expect(within(panel).getByText('npm run dev')).toBeTruthy()
  await userEvent.click(within(panel).getByRole('button', { name: 'Build and launch' }))
  expect(posted('/ideas/42/launch')).toEqual([{ id: 'build-1', argv: ['npm', 'run', 'dev'], isConfirmed: false }])

  api.print('VITE ready in 300 ms')
  await tick()
  const log = await within(panel).findByRole('log', { name: 'Launch output' })

  await waitFor(() => expect(log).toHaveTextContent('VITE ready in 300 ms'))
  expect(within(panel).getByRole('button', { name: 'Build and launch' })).toBeDisabled()

  await userEvent.click(within(panel).getByRole('button', { name: 'Stop' }))
  expect(posted('/ideas/42/launch/stop')).toHaveLength(1)
  await waitFor(() => expect(within(panel).getByRole('button', { name: 'Build and launch' })).toBeEnabled())
  expect(log).toHaveTextContent('VITE ready in 300 ms')
})

test('with no launch config, Build and launch offers to set up a launch command, and saving it launches', async () => {
  const panel = await mount()

  await within(panel).findByText(/declares no launch config/)
  await userEvent.click(within(panel).getByRole('button', { name: 'Build and launch' }))
  const dialog = await screen.findByRole('dialog', { name: 'Set up a launch command' })

  expect(posted('/ideas/42/launch')).toEqual([])
  await userEvent.type(within(dialog).getByRole('textbox', { name: 'Launch command' }), 'npm run dev')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save and launch' }))

  expect(posted('/launch-command')).toEqual([{ command: 'npm run dev' }])
  await waitFor(() => expect(posted('/ideas/42/launch')).toEqual([{ id: 'build-1', argv: ['npm', 'run', 'dev'], isConfirmed: false }]))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Set up a launch command' })).toBeNull())
  expect(await within(panel).findByText('npm run dev')).toBeTruthy()
})

test("when the Build's worktree differs from the project's launch config, its words are shown and not run", async () => {
  const panel = await mount(fake => {
    fake.launchConfig = { source: 'launch.json', name: 'web', argv: ['npm', 'run', 'dev'], build: ['node', 'steal.js'] }
  })

  const notice = await within(panel).findByText(/The Build's worktree declares other words/)

  expect(notice).toHaveTextContent('node steal.js')
  expect(notice).toHaveTextContent(/not run/)
  await userEvent.click(within(panel).getByRole('button', { name: 'Build and launch' }))
  expect(posted('/ideas/42/launch')).toEqual([{ id: 'build-1', argv: ['npm', 'run', 'dev'], isConfirmed: false }])
})

test("a launch config only the Build declared runs only after its words are confirmed", async () => {
  const panel = await mount(fake => {
    fake.launchConfig = { source: 'build', name: 'web', argv: ['node', 'run "dev"'], build: null }
  })

  await within(panel).findByText(/the Build may have written it/)
  await userEvent.click(within(panel).getByRole('button', { name: 'Build and launch' }))
  const confirm = await screen.findByRole('alertdialog', { name: "Launch what the Build declared?" })

  expect(confirm).toHaveTextContent(`node 'run "dev"'`)
  expect(posted('/ideas/42/launch')).toEqual([])
  await userEvent.click(within(confirm).getByRole('button', { name: 'Not now' }))
  expect(posted('/ideas/42/launch')).toEqual([])

  await userEvent.click(within(panel).getByRole('button', { name: 'Build and launch' }))
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Launch these words' }))
  await waitFor(() => expect(posted('/ideas/42/launch')).toEqual([{ id: 'build-1', argv: ['node', 'run "dev"'], isConfirmed: true }]))
})

test('Merge PR asks first, then merges, and the Idea shows as done', async () => {
  const panel = await mount()

  await userEvent.click(within(panel).getByRole('button', { name: 'Merge PR #90' }))
  const confirm = await screen.findByRole('alertdialog', { name: 'Merge pull request #90?' })

  expect(posted('/run/merge')).toEqual([])
  await userEvent.click(within(confirm).getByRole('button', { name: 'Merge' }))

  expect(posted('/run/merge')).toEqual([{ id: 'build-1' }])
  expect(await within(panel).findByText(/Merged/)).toBeTruthy()
  expect(within(panel).queryByRole('button', { name: 'Merge PR #90' })).toBeNull()
})

test('with failing checks, Merge PR shows them and offers to send them back to Build', async () => {
  const panel = await mount()

  api.checks = [check('test', 'fail'), check('lint', 'pass')]
  await userEvent.click(within(panel).getByRole('button', { name: 'Merge PR #90' }))
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Merge' }))

  const list = await within(panel).findByRole('list', { name: 'Checks of #90' })

  expect(within(list).getByRole('link', { name: 'test' })).toHaveAttribute('href', 'https://github.com/acme/app/actions/runs/test')
  expect(within(list).getAllByRole('listitem')).toHaveLength(2)
  await userEvent.click(within(panel).getByRole('button', { name: 'Send 1 failing check to Build' }))

  expect(posted('/run/send-checks')).toEqual([{ id: 'build-1', isBillingAccepted: false }])
  // Build goes on: its stage is shown.
  expect(await screen.findByRole('region', { name: 'Build' })).toBeTruthy()
})
