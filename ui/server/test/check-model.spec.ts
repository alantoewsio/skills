// What counts as an Architecture Model, as the architecture-visuals skill's
// MODEL.md shapes it: checked before a mapping turn's model is written.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { checkModel } from '../architecture-model.ts'
import { MODEL } from './architecture-model.ts'

const problemsOf = (model: unknown): string[] => {
  const checked = checkModel(JSON.stringify(model))

  return 'problems' in checked ? checked.problems : []
}

test('a model in MODEL.md shape checks out', () => {
  assert.deepEqual(problemsOf(MODEL), [])
})

test('an edge runs only between components, externals and actors, never to or from a layer', () => {
  const actors = [{ id: 'user', name: 'User' }]

  assert.deepEqual(problemsOf({ ...MODEL, actors, edges: [...MODEL.edges, { from: 'user', to: 'web', kind: 'call' }] }), [])

  for (const edge of [
    { from: 'web', to: 'server', kind: 'call' },
    { from: 'client', to: 'api', kind: 'call' },
  ]) {
    const problems = problemsOf({ ...MODEL, edges: [edge] })

    assert.equal(problems.length, 1, problems.join('; '))
    assert.match(problems[0] ?? '', /(client|server)/)
  }
})
