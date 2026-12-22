// Attachments in answers and asides: files the user pastes or drops, kept in
// the run's own data folder and never the project, held to the types a run
// can read and 10 MB each, and opened to the run's file reading in that
// folder only.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { Fake } from './harness.ts'
import { TOKEN } from './harness.ts'
import { result, runOf, server, settled, start, tell } from './run-driver.ts'
import type { Attachment, SkillRun } from '../types.ts'

const ROUND = {
  info: 'Idea #42.',
  isFinished: false,
  questions: [
    { id: 'Q1', title: 'Look', text: 'How should it look?', recommended: 'Like today', choices: [] },
    { id: 'Q2', title: 'Data', text: 'Which data?', recommended: 'All', choices: [] },
  ],
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2, 3, 255])

const waiting = async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))

  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(ROUND))
  on.programs.at(-1)?.end()

  return { on, run: await settled(on) }
}

const attach = (on: Fake, run: SkillRun, name: string, body: Buffer | string) =>
  fetch(`${on.url}/_/api/projects/app/ideas/42/run/attachments/${run.id}`, {
    method: 'POST',
    headers: { cookie: `dev_skills_ui=${encodeURIComponent(TOKEN)}`, 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name) },
    body: typeof body === 'string' ? body : new Uint8Array(body),
  })

const attached = async (on: Fake, run: SkillRun, name: string, body: Buffer | string): Promise<Attachment> => {
  const answer = await attach(on, run, name, body)

  assert.equal(answer.status, 200, await answer.clone().text())

  return ((await answer.json()) as { attachment: Attachment }).attachment
}

// Paths as the fake keeps them, whatever the system's separator.
const slashed = (text: string) => text.replaceAll('\\', '/')

// The stored files, by path.
const stored = (on: Fake) => [...on.files.keys()].filter(path => path.includes('/attachments/'))

test('a pasted file is kept in the run\'s own data folder, never the project, and opens from there', async () => {
  const { on, run } = await waiting()
  const file = await attached(on, run, 'screen shot.png', PNG)

  assert.deepEqual({ name: file.name, type: file.type, size: file.size }, { name: 'screen shot.png', type: 'image/png', size: PNG.length })
  assert.equal(stored(on).length, 1)
  assert.match(stored(on)[0] ?? '', new RegExp(`^/data/skill-runs/[0-9a-f]{16}/attachments/idea-42/${run.id}/${file.id.replace('.', '\\.')}$`))
  assert.ok([...on.files.keys()].every(path => !path.startsWith('/repo/app/') || !path.includes(file.id)))

  const opened = await on.get(`/_/api/projects/app/ideas/42/run/attachments/${run.id}/${file.id}`)

  assert.equal(opened.status, 200)
  assert.equal(opened.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await opened.arrayBuffer()), PNG)
})

test('images, PDFs, Markdown, text, CSV, JSON and code files are taken; anything else is refused with a message', async () => {
  const { on, run } = await waiting()

  for (const name of ['a.png', 'b.JPG', 'c.jpeg', 'd.gif', 'e.webp', 'f.pdf', 'g.md', 'h.txt', 'i.csv', 'j.json', 'k.ts', 'l.py', 'm.go']) {
    assert.equal((await attach(on, run, name, 'x')).status, 200, name)
  }

  for (const name of ['virus.exe', 'page.html', 'icon.svg', 'archive.zip', 'no-extension']) {
    const answer = await attach(on, run, name, 'x')

    assert.equal(answer.status, 415, name)
    assert.match(((await answer.json()) as { error: string }).error, new RegExp(`${name.replace('.', '\\.')} can't be attached: only images \\(png, jpg, gif, webp\\) and documents`))
  }

  assert.equal(stored(on).length, 13)
})

test('a file over 10 MB is refused with a message, and nothing is kept', async () => {
  const { on, run } = await waiting()
  const answer = await attach(on, run, 'big.png', Buffer.alloc(10 * 1024 * 1024 + 1))

  assert.equal(answer.status, 413)
  assert.match(((await answer.json()) as { error: string }).error, /big\.png is over 10 MB, so it wasn't attached/)
  assert.equal(stored(on).length, 0)
  assert.equal((await attach(on, run, 'just.png', Buffer.alloc(10 * 1024 * 1024))).status, 200)
})

test('a file is attached only to the Idea\'s run that is still going, and opened only from its own folder', async () => {
  const { on, run } = await waiting()
  const file = await attached(on, run, 'a.txt', 'hello')

  assert.equal((await attach(on, { ...run, id: '00000000-0000-4000-8000-000000000000' }, 'a.txt', 'x')).status, 404)
  assert.equal((await on.get(`/_/api/projects/app/ideas/42/run/attachments/${run.id}/..%2F..%2Fidea-42.json`)).status, 404)
  assert.equal((await on.get(`/_/api/projects/app/ideas/42/run/attachments/${run.id}/nothing.txt`)).status, 404)
  const opened = await on.get(`/_/api/projects/app/ideas/42/run/attachments/${run.id}/${file.id}`)

  assert.equal(opened.headers.get('content-type'), 'text/plain; charset=utf-8')
  assert.equal(await opened.text(), 'hello')
  await tell(on, 'stop', { id: run.id })
  assert.equal((await attach(on, run, 'late.txt', 'x')).status, 409)
})

test('an answer with attachments is sent with their paths, and Claude may read that folder and nothing more', async () => {
  const { on, run } = await waiting()
  const image = await attached(on, run, 'mock.png', PNG)
  const notes = await attached(on, run, 'notes.md', '# Notes')
  const sent = await tell(on, 'answer', {
    id: run.id,
    round: run.turns.length,
    answers: [{ kind: 'text', text: 'Like this picture', attachments: [image] }, { kind: 'text', text: '', attachments: [notes] }],
  })

  assert.equal(sent.status, 200, await sent.clone().text())
  const [, second] = on.programs
  const argv = (second?.argv ?? []).map(slashed)
  const input = slashed(second?.input ?? '')
  const dirs = argv.flatMap((arg, at) => (arg === '--add-dir' ? [argv[at + 1] ?? ''] : []))
  const folder = dirs.find(dir => dir.includes('/attachments/')) ?? ''

  assert.match(folder, new RegExp(`^/data/skill-runs/[0-9a-f]{16}/attachments/idea-42/${run.id}$`))
  assert.deepEqual(dirs, ['/plugin', folder])
  assert.equal(argv[argv.indexOf('--tools') + 1], 'Read,Glob,Grep,Skill')
  assert.match(input, /To Q1, in their own words:\n\nLike this picture\n/)
  assert.ok(input.includes(`${folder}/${image.id} (mock.png, image/png)`))
  assert.ok(input.includes(`${folder}/${notes.id} (notes.md, text/markdown)`))
  assert.match(input, /read each with your file tools/)
})

test('a turn with nothing attached reads no attachment folder', async () => {
  const { on, run } = await waiting()

  await tell(on, 'answer', { id: run.id, round: run.turns.length, answers: [{ kind: 'accepted' }, { kind: 'accepted' }] })
  const argv = (on.programs[1]?.argv ?? []).map(slashed)

  assert.deepEqual(argv.flatMap((arg, at) => (arg === '--add-dir' ? [argv[at + 1]] : [])), ['/plugin'])
})

test('an aside may carry attachments too, and drafts keep them, hidden ones included', async () => {
  const { on, run } = await waiting()
  const image = await attached(on, run, 'mock.png', PNG)
  const draft = await tell(on, 'draft', { id: run.id, round: run.turns.length, answers: [{ kind: 'accepted', hidden: '', attachments: [image] }, { kind: 'text', text: 'see', attachments: [image] }] })

  assert.equal(draft.status, 200)
  assert.deepEqual(((await draft.json()) as { run: SkillRun }).run.turns.at(-1)?.drafts, [{ kind: 'accepted', hidden: '', attachments: [image] }, { kind: 'text', text: 'see', attachments: [image] }])

  // A hidden attachment is never sent.
  assert.equal((await tell(on, 'answer', { id: run.id, round: run.turns.length, answers: [{ kind: 'accepted', hidden: '', attachments: [image] }, { kind: 'accepted' }] })).status, 400)

  const aside = await tell(on, 'reply', { id: run.id, round: run.turns.length, text: 'What about this?', attachments: [image], answers: [null, null] })

  assert.equal(aside.status, 200, await aside.clone().text())
  assert.ok(slashed(on.programs[1]?.input ?? '').includes(`/${image.id} (mock.png, image/png)`))
  assert.equal((on.programs[1]?.argv ?? []).map(slashed).filter(arg => arg.includes('/attachments/')).length, 1)
})

test('an attachment is named by its stored id only: one that leads out of the folder, or was never stored, is refused', async () => {
  const { on, run } = await waiting()
  const image = await attached(on, run, 'mock.png', PNG)
  const answer = (attachment: unknown) => tell(on, 'answer', { id: run.id, round: run.turns.length, answers: [{ kind: 'text', text: 'x', attachments: [attachment] }, { kind: 'accepted' }] })

  assert.equal((await answer({ ...image, id: '../../idea-42.json' })).status, 400)
  assert.equal((await answer({ ...image, id: 'ffffffffffffffff.png' })).status, 400)
  assert.equal((await answer({ ...image, extra: 1 })).status, 400)
  assert.equal((await answer(image)).status, 200)
})

test('files said in the Side chat while a turn works wait in the queue with the words, and go with them', async () => {
  const { on, run } = await waiting()
  const image = await attached(on, run, 'mock.png', PNG)

  await tell(on, 'answer', { id: run.id, round: run.turns.length, answers: [{ kind: 'accepted' }, { kind: 'accepted' }] })
  const queued = await tell(on, 'reply', { id: run.id, round: 2, text: 'And this?', attachments: [image], answers: [] })

  assert.equal(queued.status, 200, await queued.clone().text())
  assert.deepEqual(((await queued.json()) as { run: SkillRun }).run.queued, [{ text: 'And this?', round: 2, attachments: [image] }])

  on.programs.at(-1)?.print(result(ROUND))
  on.programs.at(-1)?.end()
  for (let tries = 0; tries < 200 && on.programs.length < 3; tries += 1) {
    await new Promise(resolve => setTimeout(resolve, 5))
  }

  assert.ok(slashed(on.programs[2]?.input ?? '').includes(`/${image.id} (mock.png, image/png)`))
  assert.equal((on.programs[2]?.argv ?? []).map(slashed).filter(arg => arg.includes('/attachments/')).length, 1)
})
