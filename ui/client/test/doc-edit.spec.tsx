// A glossary or ADR edit a groom Round proposes, in the flyout: its row names
// the file, its open card shows the edit as a diff, and the accept box is the
// one yes that writes it.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { GroomingFlyout } from '../flyout.tsx'
import { ask, fakeApi, IDEA, PROJECT, roundOf, runWith, turnOf } from './fake-api.ts'

const EDIT = { kind: 'doc-edit' as const, path: 'GLOSSARY.md', before: '# Glossary\n\n**Idea**: a thing.\n', after: '# Glossary\n\n**Idea**: a thing to build.\n' }
const ROUND = roundOf('', ask('Q1', 'Offline first'), ask('Q2', 'Define Idea', { change: EDIT }))

let api: ReturnType<typeof fakeApi>

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  api = fakeApi(runWith(turnOf(null, ROUND)))
  vi.stubGlobal('fetch', api.fetch)
  render(<GroomingFlyout project={PROJECT} idea={IDEA} isStarting={false} onClose={() => undefined} />)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('a row that proposes an edit names the file it edits', async () => {
  const row = await screen.findByRole('button', { name: /^Q2 / })

  expect(row).toHaveTextContent('Edits GLOSSARY.md')
  expect(screen.getByRole('button', { name: /^Q1 / })).not.toHaveTextContent('Edits')
})

test('the open card shows the edit as a diff: the lines it removes and the lines it adds', async () => {
  await userEvent.setup().click(await screen.findByRole('button', { name: /^Q2 / }))
  const diff = screen.getByRole('table', { name: 'Edit of GLOSSARY.md' })
  const rows = within(diff).getAllByRole('row').map(one => one.textContent)

  expect(rows).toEqual(['11 # Glossary', '22 ', '3−**Idea**: a thing.', '3+**Idea**: a thing to build.'])
})

test('accepting the edit sends an acceptance, and nothing of the edit itself', async () => {
  const user = userEvent.setup()

  await user.click(await screen.findByRole('checkbox', { name: 'Accept Q1' }))
  await user.click(screen.getByRole('checkbox', { name: 'Accept Q2' }))
  await user.click(screen.getByRole('button', { name: 'Submit' }))

  await waitFor(() => expect(api.sent.some(one => one.path.endsWith('/run/answer'))).toBe(true))
  const sent = api.sent.find(one => one.path.endsWith('/run/answer'))?.body as { answers: unknown[] }

  expect(sent.answers).toEqual([{ kind: 'accepted' }, { kind: 'accepted' }])
})
