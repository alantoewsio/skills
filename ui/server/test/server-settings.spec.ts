import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DATA, fake } from './harness.ts'
import type { Fake } from './harness.ts'
import type { ServerSettings } from '../types.ts'

const SAVED = `${DATA}/server-settings.json`

const read = async (server: Fake) => (await (await server.get('/_/api/server-settings')).json()) as ServerSettings

test('the server waits 24 idle hours before it stops, until someone changes that', async () => {
  const server = await fake()

  assert.deepEqual(await read(server), { idleHours: 24 })
  assert.equal(server.files.has(SAVED), false)
  server.pass(24 * 60)
  assert.equal(await server.isIdleTooLong(), false)
  server.pass(1)
  assert.equal(await server.isIdleTooLong(), true)
})

test('a saved idle time applies from the next check, and outlives a restart', async () => {
  const server = await fake()
  const answer = await server.post('/_/api/server-settings', { idleHours: 2 })

  assert.equal(answer.status, 200)
  assert.deepEqual(await answer.json(), { idleHours: 2 })
  server.pass(2 * 60 + 1)
  assert.equal(await server.isIdleTooLong(), true)

  const next = await fake({ files: Object.fromEntries(server.files) })

  assert.deepEqual(await read(next), { idleHours: 2 })
})

test('an idle time that is not one is refused and saves nothing', async () => {
  const server = await fake()

  for (const body of [null, {}, { idleHours: 0 }, { idleHours: -1 }, { idleHours: 1.5 }, { idleHours: '24' }, { idleHours: 721 }]) {
    assert.equal((await server.post('/_/api/server-settings', body)).status, 400, JSON.stringify(body))
  }

  assert.equal(server.files.has(SAVED), false)
})

test('an unreadable settings file means the default', async () => {
  for (const text of ['{ not json', 'null', '{"idleHours":"soon"}', '{"idleHours":0}']) {
    assert.deepEqual(await read(await fake({ files: { [SAVED]: text } })), { idleHours: 24 })
  }
})
