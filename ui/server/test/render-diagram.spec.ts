// Making a diagram's page from the architecture-visuals template: the JSON
// goes into the template's architecture-data script, and a template with no
// such script can't show it, which is a problem the page is reported with.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { renderDiagram } from '../diagram.ts'

const DATA = JSON.stringify({ view: 'overlay' })

test('the JSON goes into the template slot', () => {
  const { html, problems } = renderDiagram('<p>before</p><script type="application/json" id="architecture-data">{"sample":true}</script>', DATA, 'board')

  assert.deepEqual(problems, [])
  assert.ok(html.includes('"view": "overlay"'))
  assert.ok(!html.includes('sample'))
})

test('a template with no architecture-data script is reported, not written as if it held the diagram', () => {
  const { problems } = renderDiagram('<p>No slot here.</p><script type="application/json" id="other">{"sample":true}</script>', DATA, 'board')

  assert.equal(problems.length, 1, problems.join('; '))
  assert.match(problems[0] ?? '', /architecture-data/)
})
