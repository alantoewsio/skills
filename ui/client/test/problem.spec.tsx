// The page shown when a project can't be read: the fix, Try again, and
// Restart or Stop.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, test, vi } from 'vitest'

import { App } from '../App.tsx'
import type { Problem } from '../../server/types.ts'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const PROBLEM: Problem = {
  title: 'This project has no commits yet',
  detail: 'git rev-parse: fatal',
  folder: '/repo/app',
  steps: [{ text: 'Make a first commit:', command: 'git commit' }],
  restart: 'button',
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

// A server that fails every read with `problem`. `on` answers a POST, and
// may change `state.instance` (null: no server answers).
const failing = (problem: Problem | undefined, on: (verb: string, state: { instance: string | null }) => Response) => {
  const state = { instance: 'one' as string | null }
  const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
    if (state.instance === null) {
      throw new TypeError('Failed to fetch')
    }

    return path === '/_/health'
      ? json({ instance: state.instance })
      : init?.method === 'POST'
        ? on(path.split('/').at(-1) ?? '', state)
        : json({ error: 'git rev-parse: fatal', problem }, 500)
  })

  vi.stubGlobal('fetch', fetcher)

  return { state, fetcher }
}

test('it shows what went wrong and the fix, and Try again reads again', async () => {
  const { fetcher } = failing({ ...PROBLEM, restart: null }, () => json({}))

  render(<App />)
  expect(await screen.findByRole('heading', { name: 'This project has no commits yet' })).toBeVisible()
  expect(screen.getByRole('button', { name: /git commit/ })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Restart the UI' })).toBeNull()

  const before = fetcher.mock.calls.length

  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(fetcher.mock.calls.length).toBeGreaterThan(before))
})

test('Restart the UI reloads the page once a new server answers', async () => {
  const reload = vi.spyOn(location, 'reload').mockImplementation(() => undefined)

  failing(PROBLEM, (_verb, state) => {
    setTimeout(() => (state.instance = 'two'), 50)

    return json({ restarting: true })
  })
  render(<App />)
  await userEvent.click(await screen.findByRole('button', { name: 'Restart the UI' }))
  expect(reload).not.toHaveBeenCalled()
  expect(screen.getByText(/Restarting/)).toBeVisible()
  await waitFor(() => expect(reload).toHaveBeenCalledOnce())
})

test('a refused restart says why and offers Stop, which then says how to start again', async () => {
  // The first server to have this page may be too old to know a restart.
  failing(undefined, (verb, state) => {
    if (verb === 'restart') {
      return json({ error: 'Not found.' }, 404)
    }

    state.instance = null

    return json({ stopping: true })
  })
  render(<App />)
  expect(screen.queryByRole('button', { name: 'Stop the UI' })).toBeNull()
  await userEvent.click(await screen.findByRole('button', { name: 'Restart the UI' }))
  expect(await screen.findByText(/can't restart itself/)).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Stop the UI' }))
  expect(await screen.findByRole('heading', { name: 'The UI is stopped' })).toBeVisible()
  expect(screen.getByRole('button', { name: /\/dev-skills-ui/ })).toBeVisible()
})

test('a page with no server behind it says to run the command', async () => {
  failing(PROBLEM, () => json({})).state.instance = null
  render(<App />)
  expect(await screen.findByRole('heading', { name: "The UI's server isn't running" })).toBeVisible()
  expect(screen.getByRole('button', { name: /\/dev-skills-ui/ })).toBeVisible()
})
