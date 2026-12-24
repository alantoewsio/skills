// Moving between Ideas on one Idea page keeps one Check panel and one Next
// steps section: neither is left behind from an Idea shown before.
import { cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, test, vi } from 'vitest'

import { IdeaDetail } from '../views.tsx'
import type { Idea } from '../../server/types.ts'
import { fakeApi, PROJECT } from './fake-api.ts'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('showing one Idea after another leaves one Check panel and one Next steps section', async () => {
  vi.stubGlobal('fetch', fakeApi(null).fetch)
  const ideas: Idea[] = [1, 2, 3, 4].map(id => ({ ...PROJECT.ideas[0]!, id, name: `Idea ${id}`, commands: [`/groom-idea ${id}`] }))
  const project = { ...PROJECT, ideas }
  const page = (idea: Idea) => <IdeaDetail project={project} idea={idea} onOpenPr={() => undefined} />
  const { rerender } = render(page(ideas[0]!))

  for (const idea of ideas.slice(1)) {
    rerender(page(idea))
  }

  await screen.findByRole('heading', { name: /Idea 4/ })

  expect(screen.getAllByRole('region', { name: 'Check' })).toHaveLength(1)
  expect(screen.getAllByRole('region', { name: 'Next steps' })).toHaveLength(1)
})
