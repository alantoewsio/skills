// The guidance around a Setup run (#98), over a fake API: the modal's note
// on uncommitted files, its note on a tracker other than GitHub, and the
// Ideas pages' tracker-problem message linking to the Status page's setup
// button.
import * as React from 'react'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { useRoute } from '../router.ts'
import { SetupSection } from '../setup.tsx'
import { TrackerProblem } from '../setup-notes.tsx'
import { IdeaDetail } from '../views.tsx'
import { ask, fakeApi, PROJECT, roundOf, setupWith, turnOf } from './fake-api.ts'
import type { Answer, Project, RunReply, SkillRun, Tracker } from '../../server/types.ts'

const PROBLEM = 'No docs/agents/issue-tracker.md here.'
const NEEDS_GITHUB = "The UI's Ideas, PRs and Issues pages need GitHub. With this tracker they won't work for this project."
const withLocal = (dirtyFiles: number, over: Partial<Project> = {}): Project => ({ ...PROJECT, trackerProblem: PROBLEM, local: { ...PROJECT.local, dirtyFiles }, ...over }) as Project
const ROUND_1 = roundOf('Found **origin** at github.com/acme/app.', ask('Q1', 'Issue tracker', { recommended: 'GitHub', choices: ['GitLab', 'Local markdown', 'Other'] }))
const YES: Answer = { kind: 'accepted' }
// The reply after the tracker Round, naming the tracker the user chose.
const chose = (tracker: Tracker | null): RunReply => ({ ...roundOf('Next, the triage labels.', ask('Q2', 'Triage labels', { recommended: 'Keep the defaults' })), tracker })

let api: ReturnType<typeof fakeApi>

const mount = (project: Project, setup: SkillRun | null = null) => {
  api = fakeApi(null, { setup })
  vi.stubGlobal('fetch', api.fetch)

  return render(<SetupSection project={project} />)
}

const openModal = async () => {
  await userEvent.click(await screen.findByRole('button', { name: /Set up dev skills|resume/ }))

  return screen.findByRole('dialog', { name: 'Set up dev skills' })
}

beforeEach(() => {
  sessionStorage.clear()
  history.replaceState(null, '', '/')
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('a project with uncommitted files starts setup, and the modal gives their number', async () => {
  mount(withLocal(3))
  const dialog = await openModal()

  await waitFor(() => expect(api.sent.some(one => one.method === 'POST' && one.path === '/_/api/projects/app/runs')).toBe(true))
  expect(within(dialog).getByText(/3 uncommitted files/)).toBeInTheDocument()
})

test('one uncommitted file is one file, and a clean folder has no note', async () => {
  mount(withLocal(1))
  expect(within(await openModal()).getByText(/1 uncommitted file\b/)).toBeInTheDocument()
  cleanup()
  sessionStorage.clear()
  mount(withLocal(0))
  const dialog = await openModal()

  expect(within(dialog).queryByText(/uncommitted/)).toBeNull()
})

test('once the user picks a tracker other than GitHub, the modal says the Ideas, PRs and Issues pages need GitHub', async () => {
  for (const tracker of ['gitlab', 'local', 'other'] as const) {
    mount(withLocal(0), setupWith(turnOf(null, ROUND_1), turnOf([{ kind: 'choice', choice: 0 }], chose(tracker))))
    expect(within(await openModal()).getByText(NEEDS_GITHUB)).toBeInTheDocument()
    cleanup()
    sessionStorage.clear()
  }
})

test('picking GitHub, or not having picked yet, shows no tracker note', async () => {
  mount(withLocal(0), setupWith(turnOf(null, ROUND_1)))
  let dialog = await openModal()

  await within(dialog).findByText('Issue tracker')
  expect(within(dialog).queryByText(NEEDS_GITHUB)).toBeNull()
  cleanup()
  sessionStorage.clear()
  mount(withLocal(0), setupWith(turnOf(null, ROUND_1), turnOf([YES], chose('github'))))
  dialog = await openModal()
  await within(dialog).findByText('Triage labels')
  expect(within(dialog).queryByText(NEEDS_GITHUB)).toBeNull()
})

test('the tracker note follows the latest choice: a later reply with no tracker keeps it, switching to GitHub drops it', async () => {
  const later = (tracker: Tracker | null) => turnOf([YES], { ...roundOf('More.', ask('Q3', 'Domain docs')), tracker })

  mount(withLocal(0), setupWith(turnOf(null, ROUND_1), turnOf([YES], chose('gitlab')), later(null)))
  expect(within(await openModal()).getByText(NEEDS_GITHUB)).toBeInTheDocument()
  cleanup()
  sessionStorage.clear()
  mount(withLocal(0), setupWith(turnOf(null, ROUND_1), turnOf([YES], chose('gitlab')), later('github')))
  const dialog = await openModal()

  await within(dialog).findByText('Domain docs')
  expect(within(dialog).queryByText(NEEDS_GITHUB)).toBeNull()
})

// The Ideas and Status pages as the app switches between them.
function Pages({ project }: { project: Project }) {
  const { section } = useRoute()

  return section === 'ideas' ? <IdeaDetail project={project} idea={project.ideas[0]!} onOpenPr={() => undefined} /> : <SetupSection project={project} />
}

test('an Idea page’s tracker problem links to the Status page, where the setup button takes the focus', async () => {
  const project = withLocal(0)

  api = fakeApi(null)
  vi.stubGlobal('fetch', api.fetch)
  history.replaceState(null, '', '/app/ideas/42')
  window.dispatchEvent(new PopStateEvent('popstate'))
  render(<Pages project={project} />)
  const notice = screen.getByText(PROBLEM, { exact: false })
  const link = within(notice).getByRole('link', { name: 'Set up dev skills on the Status page' })

  expect(notice).not.toHaveTextContent('/setup-dev-skills')
  await userEvent.click(link)
  const button = await screen.findByRole('button', { name: 'Set up dev skills' })

  expect(location.pathname).toBe('/app/')
  await waitFor(() => expect(button).toHaveFocus())
  // Landed once: a reload stays put.
  expect(location.hash).toBe('')
  expect(starts()).toHaveLength(0)
})

test('a project with no tracker problem has no message to link', () => {
  render(<TrackerProblem project={withLocal(0, { trackerProblem: null })} />)
  expect(screen.queryByRole('link')).toBeNull()
})

const starts = () => api.sent.filter(one => one.method === 'POST' && one.path === '/_/api/projects/app/runs')
