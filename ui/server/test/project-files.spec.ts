// Images a reply shows, and files it links to, from the project: served
// read-only from the project folder, and nothing outside it, whatever the
// path says (ticket #74). A file that is no image is served as plain text
// that can't run.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import { DATA, fake, registryWith } from './harness.ts'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

const setUp = async () => {
  const root = await mkdtemp(join(tmpdir(), 'project-files-'))
  const project = join(root, 'app')
  const outside = join(root, 'outside')

  after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(project, 'docs'), { recursive: true })
  await mkdir(outside)
  await writeFile(join(project, 'docs', 'shot.png'), PNG)
  await writeFile(join(project, 'docs', 'notes.txt'), 'not an image')
  await writeFile(join(project, 'docs', 'page.html'), '<script>alert(1)</script>')
  await writeFile(join(project, 'docs', 'blob.bin'), Buffer.from([1, 0, 2]))
  await writeFile(join(project, '.env.png'), PNG)
  await writeFile(join(outside, 'secret.png'), PNG)
  await symlink(outside, join(project, 'docs', 'away'), 'junction')

  const on = await fake({ files: { [`${DATA}/ui-registry.json`]: registryWith({ slug: 'app', path: project }) } })

  return { on, outside }
}

test('an image inside the project is served read-only, as an image', async () => {
  const { on } = await setUp()
  const res = await on.get('/_/api/projects/app/files/docs/shot.png')

  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), PNG)
  assert.equal((await on.post('/_/api/projects/app/files/docs/shot.png', {})).status, 404)
})

test('nothing outside the project is served, however the path leads there', async () => {
  const { on, outside } = await setUp()

  for (const path of [
    'docs/%2E%2E/%2E%2E/outside/secret.png',
    '..%2Foutside%2Fsecret.png',
    encodeURIComponent(join(outside, 'secret.png')),
    'docs/away/secret.png',
    '%2F%2Fhost%2Fshare%2Fshot.png',
  ]) {
    const res = await on.get(`/_/api/projects/app/files/${path}`)

    assert.equal(res.status, 404, path)
    assert.notEqual(res.headers.get('content-type'), 'image/png', path)
  }
})

test('a text file a reply links to is served as plain text that runs nothing, whatever its name says', async () => {
  const { on } = await setUp()

  for (const [path, text] of [
    ['docs/notes.txt', 'not an image'],
    ['docs/page.html', '<script>alert(1)</script>'],
  ]) {
    const res = await on.get(`/_/api/projects/app/files/${path}`)

    assert.equal(res.status, 200, path)
    assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8', path)
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
    assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'none'.*sandbox|sandbox.*default-src 'none'/)
    assert.equal(await res.text(), text)
  }
})

test('never a file that is not text, a hidden one or a folder', async () => {
  const { on } = await setUp()

  for (const path of ['docs/blob.bin', '.env.png', 'docs', 'docs/missing.png', 'docs/missing.md']) {
    assert.equal((await on.get(`/_/api/projects/app/files/${path}`)).status, 404, path)
  }

  assert.equal((await on.get('/_/api/projects/elsewhere/files/docs/shot.png')).status, 404)
})
