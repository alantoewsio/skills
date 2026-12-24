// The Permission mode dropdown (Idea #100, ticket #104): bottom-right of the
// flyout's footer, beside the token count, at every stage. Its choices come
// from the harness list; picking one saves it for the project.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { GroomingFlyout } from '../flyout.tsx'
import type { HarnessId, SkillRun } from '../../server/types.ts'
import { ask, fakeApi, IDEA, PROJECT, roundOf, runWith, turnOf } from './fake-api.ts'

let api: ReturnType<typeof fakeApi>

const mount = (run: SkillRun | null, harness: HarnessId | null = null) => {
  api = fakeApi(run, { harness })
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={() => undefined} />)
}

const footer = () => screen.findByRole('contentinfo')
const trigger = async () => within(await footer()).findByRole('combobox', { name: /Permission mode/ })
const saves = () => api.sent.filter(one => one.method === 'POST' && one.path.endsWith('/settings')).map(one => one.body)

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const GROOMING = runWith(turnOf(null, roundOf('Idea #42.', ask('Q1', 'Offline first'))))
const BUILDING: SkillRun = { ...runWith(turnOf(null, null)), id: 'build-1', skill: 'build', worktree: { path: '/data/worktrees/x/build-idea-42', branch: 'build/idea-42', base: 'main', lines: null }, pr: null } as SkillRun

test.each([
  ['before any run', null],
  ['while grooming', GROOMING],
  ['while building', BUILDING],
])('the dropdown sits in the footer beside the token count %s, showing the default', async (_, run) => {
  mount(run)
  const foot = await footer()

  await waitFor(async () => expect(await trigger()).toHaveTextContent('Auto'))
  expect(foot).toHaveTextContent('tokens')
})

test("it lists the harness's choices under a heading, each with its description, the current one checked", async () => {
  mount(null)
  await waitFor(async () => expect(await trigger()).toHaveTextContent('Auto'))
  await userEvent.click(await trigger())

  const menu = await screen.findByRole('listbox')
  const options = within(menu).getAllByRole('option')

  expect(menu).toHaveTextContent('Permission mode')
  expect(options.map(one => within(one).getByText(/./, { selector: '.perm-title' }).textContent)).toEqual(['Ask permissions', 'Accept edits', 'Auto', 'Bypass permissions'])
  expect(options[3]).toHaveTextContent('Never asks.')
  expect(options[2]).toHaveAttribute('aria-selected', 'true')
  expect(options[2]).toHaveTextContent('✓')
  expect(options[0]).toHaveAttribute('aria-selected', 'false')
  // The choice that never asks is in warning colour; the rest are not.
  expect(options.map(one => one.classList.contains('perm-danger'))).toEqual([false, false, false, true])
})

test("a project on Codex lists Codex's choices, with its default", async () => {
  mount(null, 'codex')
  await waitFor(async () => expect(await trigger()).toHaveTextContent('Approve for me'))
  await userEvent.click(await trigger())

  expect(within(await screen.findByRole('listbox')).getAllByRole('option').map(one => one.querySelector('.perm-title')?.textContent)).toEqual(['Ask for approval', 'Approve for me', 'Full access'])
})

test('picking a choice saves it for the project and shows it', async () => {
  mount(GROOMING)
  await waitFor(async () => expect(await trigger()).toHaveTextContent('Auto'))
  await userEvent.click(await trigger())
  await userEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: /Accept edits/ }))

  await waitFor(() => expect(saves()).toEqual([{ scope: 'project', permissionModes: { claude: 'acceptEdits' } }]))
  await waitFor(async () => expect(await trigger()).toHaveTextContent('Accept edits'))
})

test('the menu works by keyboard: open, move, pick, and Escape closes it with focus back on the trigger', async () => {
  mount(null)
  const user = userEvent.setup()
  const button = await trigger()

  await waitFor(() => expect(button).toHaveTextContent('Auto'))
  button.focus()
  await user.keyboard('{Enter}')
  await screen.findByRole('listbox')
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument())
  expect(button).toHaveFocus()
  expect(saves()).toEqual([])

  await user.keyboard('{ArrowDown}')
  await screen.findByRole('listbox')
  await user.keyboard('{ArrowDown}{Enter}')
  await waitFor(() => expect(saves()).toEqual([{ scope: 'project', permissionModes: { claude: 'bypassPermissions' } }]))
  expect(button).toHaveFocus()
})

// Auto unavailable (ticket #107): greyed out with its reason, never picked.
const NO_AUTO = "Your Claude plan doesn't include Auto."

test('when Auto is unavailable, it shows greyed out with its reason and clicking it saves nothing', async () => {
  api = fakeApi(null, { autoUnavailable: NO_AUTO })
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={() => undefined} />)
  await waitFor(async () => expect(await trigger()).toHaveTextContent('Auto'))
  await userEvent.click(await trigger())

  const menu = await screen.findByRole('listbox')
  const autoOption = within(menu).getByRole('option', { name: /^Auto/ })

  expect(autoOption).toHaveAttribute('aria-disabled', 'true')
  expect(autoOption).toHaveTextContent(NO_AUTO)
  expect(within(menu).getByRole('option', { name: /Accept edits/ })).not.toHaveAttribute('aria-disabled', 'true')

  await userEvent.click(autoOption)
  await userEvent.click(within(menu).getByRole('option', { name: /Ask permissions/ }))
  await waitFor(() => expect(saves()).toEqual([{ scope: 'project', permissionModes: { claude: 'default' } }]))
})

test('a Build turn that fell back from Auto shows the note on the run, with the reason', async () => {
  const turn = { ...turnOf(null, null), fallback: { mode: 'auto' as const, used: 'default', reason: NO_AUTO } }

  mount({ ...BUILDING, turns: [turn] })
  const panel = await screen.findByRole('region', { name: 'Build' })

  await waitFor(() => expect(within(panel).getByRole('note')).toHaveTextContent(`Auto is off for this turn: ${NO_AUTO} It runs in Ask permissions instead.`))
})

test("a refused mid-turn change names the modes by the harness's labels", async () => {
  const turn = { ...turnOf(null, null), fallback: { mode: 'bypassPermissions' as const, used: 'acceptEdits', reason: 'Claude refused it.' } }

  mount({ ...BUILDING, turns: [turn] })
  const panel = await screen.findByRole('region', { name: 'Build' })

  await waitFor(() => expect(within(panel).getByRole('note')).toHaveTextContent('Bypass permissions is off for this turn: Claude refused it. It runs in Accept edits instead.'))
})

test('with both harnesses installed and none chosen, no run can start, and no Permission mode is offered', async () => {
  api = fakeApi(null, { isCodexInstalled: true })
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={() => undefined} />)
  const foot = await footer()

  await waitFor(() => expect(foot).toHaveTextContent('tokens'))
  await waitFor(() => expect(api.sent.some(one => one.path === '/_/api/harnesses')).toBe(true))
  await vi.advanceTimersByTimeAsync(50)
  expect(within(foot).queryByRole('combobox', { name: /Permission mode/ })).not.toBeInTheDocument()
})

test("with both installed and Codex chosen, it offers Codex's choices, not the first harness listed", async () => {
  api = fakeApi(null, { harness: 'codex', isCodexInstalled: true })
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={() => undefined} />)

  await waitFor(async () => expect(await trigger()).toHaveTextContent('Approve for me'))
})

test('a Build turn that ran in its saved mode shows no note', async () => {
  mount(BUILDING)
  const panel = await screen.findByRole('region', { name: 'Build' })

  await waitFor(() => expect(panel).toHaveTextContent('build/idea-42'))
  expect(within(panel).queryByRole('note')).not.toBeInTheDocument()
})
