import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fake, TOKEN } from './harness.ts'
import { projectFiles, repo } from './fixture.ts'

test('a request without the cookie gets 401, but /_/health answers anyone', async () => {
  const server = await fake({ files: projectFiles(), answers: repo() })

  assert.equal((await fetch(`${server.url}/_/api/projects`)).status, 401)
  assert.equal((await fetch(`${server.url}/app/`)).status, 401)

  const health = await fetch(`${server.url}/_/health`)

  assert.equal(health.status, 200)
  assert.deepEqual(await health.json(), { app: 'dev-skills-ui', version: '9.9.9', host: '127.0.0.1', port: 4747, instance: 'server-1' })
})

test('the token in the opened URL sets an HTTP-only cookie once and leaves the address', async () => {
  const server = await fake({ files: projectFiles(), answers: repo() })
  const answer = await fetch(`${server.url}/app/?token=${TOKEN}`, { redirect: 'manual' })

  assert.equal(answer.status, 302)
  assert.equal(answer.headers.get('location'), '/app/')
  assert.match(answer.headers.get('set-cookie') ?? '', /^dev_skills_ui=.+; HttpOnly; SameSite=Strict; Path=\//)

  const cookie = (answer.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
  const page = await fetch(`${server.url}/app/`, { headers: { cookie } })

  assert.equal(page.status, 200)
  assert.match(await page.text(), /<div id="root">/)
})

test('a wrong token is refused, and so is a cookie from before a rotation', async () => {
  const server = await fake({ files: projectFiles(), answers: repo(), token: 'rotated-token-abcdefghijklmnop' })

  assert.equal((await fetch(`${server.url}/app/?token=wrong`, { redirect: 'manual' })).status, 401)
  // The cookie the old token set.
  assert.equal((await server.get('/_/api/projects')).status, 401)
})

test('the command authenticates with a Bearer header', async () => {
  const server = await fake({ files: projectFiles(), answers: repo() })
  const answer = await fetch(`${server.url}/_/api/projects`, { headers: { authorization: `Bearer ${TOKEN}` } })

  assert.equal(answer.status, 200)
})

test('a write from another site is refused', async () => {
  const server = await fake({ files: projectFiles(), answers: repo() })
  const answer = await fetch(`${server.url}/_/api/projects/app/actions/project.refresh`, {
    method: 'POST',
    headers: { cookie: `dev_skills_ui=${TOKEN}`, origin: 'https://evil.example', 'content-type': 'application/json' },
    body: '{}',
  })

  assert.equal(answer.status, 403)
  assert.equal(server.ran.length, 0)
})

test('stop asks the server to stop', async () => {
  const server = await fake({ files: projectFiles(), answers: repo() })

  assert.equal((await server.post('/_/api/stop', {})).status, 200)
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(server.stopped(), true)
})
