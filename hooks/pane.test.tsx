import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine, Mounted } from 'claude-code/testing'

const PANE = {
  plugin: 'dev-skills',
  component: 'Pane',
  requestId: 'dev-skills',
  props: {
    title: 'Dev skills',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const TRACKER_DOC =
  '- **List by status**: `gh issue list --label idea --label idea:<status> --state all --limit 1000 --json number,title,body,createdAt`.'

const LISTS: Record<string, unknown[]> = {
  new: [
    { number: 9, title: 'offline mode', body: 'Score: 3\nLinked: none\n\nWorks offline.', createdAt: '2026-12-02T10:00:00Z' },
    { number: 30, title: 'sync', body: 'Score: 2\nLinked: none\n\nSyncs.', createdAt: '2026-12-06T10:00:00Z' },
  ],
  planning: [{ number: 5, title: 'ui plugin', body: 'Score: 0\nLinked: none\n\nA pane.', createdAt: '2026-12-01T21:21:03Z' }],
  grooming: [{ number: 12, title: 'dark mode', body: 'Score: 7\nLinked: none\n\nA dark theme.', createdAt: '2026-12-03T10:00:00Z' }],
  'has-spec': [{ number: 14, title: 'statuses', body: 'Score: 5\nLinked: #15\n\nMore statuses.', createdAt: '2026-12-04T10:00:00Z' }],
  'has-tickets': [
    { number: 20, title: 'export csv', body: 'Score: 4\nLinked: #21\n\nCSV out.', createdAt: '2026-12-05T10:00:00Z' },
    { number: 22, title: 'tag filter', body: 'Score: 1\nLinked: #23, #24\n\nFilter by tag.', createdAt: '2026-12-05T11:00:00Z' },
  ],  uat: [{ number: 40, title: 'csv import', body: 'Score: 6\nLinked: #41\n\nCSV in.', createdAt: '2026-12-07T10:00:00Z' }],
}

const MANIFEST = '{"name":"dev-skills","version":"1.5.0-dev","skills":["./skills/planning/add-idea","./skills/engineering/tdd"]}'

const SKILLS: Record<string, string> = {
  'add-idea': '---\nname: add-idea\ndescription: "Capture an idea."\ndisable-model-invocation: true\n---\n',
  tdd: '---\nname: tdd\ndescription: Test-driven development.\n---\n',
}

// A tracker doc whose Read and Edit lines the pane can run itself (ADR 0007).
const WRITABLE_DOC = [
  '- **Read**: `gh issue view <n> --json number,title,body,labels,state,createdAt`.',
  TRACKER_DOC,
  '- **Edit name, description, score or links**: write the title and the whole body back in one command, every body line you are not changing kept as it was: `gh issue edit <n> --title "<name>" --body "<body>"`.',
].join('\n')

type Run = { command: string; args: string }
type Issue = { number: number; title: string; body: string }
type Copy = { text: string; surface: string | undefined }

// Stands in for the engine: the tracker, the repo's files and the session's
// commands. `runs` collects every command the pane sends into the session;
// `issues` is the tracker, and `edits` every edit the pane wrote to it;
// `toasts` every toast the pane raised; `copies` every clipboard write, which
// fails with `copyFailure` when one is given; `spawned` every `claude` CLI
// run, `install` saying how the plugin is installed and `failingStep` which
// run (`plugin marketplace update`, `plugin update`) fails.
const engine = (
  on: On,
  options: {
    trackerDoc?: string
    isEditFailing?: boolean
    copyFailure?: 'no-surface' | 'no-clipboard' | 'unanswered' | 'refused'
    install?: 'marketplace' | 'folder'
    failingStep?: string
  } = {},
): Run[] & {
  issues: Map<number, Issue>
  edits: string[][]
  toasts: string[]
  copies: Copy[]
  spawned: string[][]
  isUpdated: boolean
  root: string
} => {
  const runs = Object.assign([] as Run[], {
    spawned: [] as string[][],
    isUpdated: false,
    root: '',
    issues: new Map<number, Issue>(
      Object.values(LISTS)
        .flat()
        .map(one => one as Issue)
        .map(({ number, title, body }) => [number, { number, title, body }]),
    ),
    edits: [] as string[][],
    toasts: [] as string[],
    copies: [] as Copy[],
  })

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'dev-skills' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', (_, e) => {
    runs.toasts.push(e.text)

    return { value: undefined }
  })
  on('ui.copy', (_, e) => {
    if (options.copyFailure !== undefined) {
      return { value: { isCopied: false as const, reason: options.copyFailure } }
    }

    runs.copies.push({ text: e.text, surface: e.surface })

    return { value: { isCopied: true as const } }
  })
  // No settings hooks beneath: the prompt goes in as it is.
  on('classic.UserPromptSubmit', () => ({}))
  on('fs.read', (_, e) => {
    const path = String(e.path).replaceAll('\\', '/')

    if (path.endsWith('docs/agents/issue-tracker.md')) {
      return { value: options.trackerDoc ?? TRACKER_DOC }
    }

    if (path.endsWith('.claude-plugin/plugin.json')) {
      // Where the pane's plugin is: the folder its manifest is read from.
      runs.root = String(e.path).slice(0, -'/.claude-plugin/plugin.json'.length)

      return { value: MANIFEST }
    }

    if (path.endsWith('GLOSSARY.md')) {
      return { value: '# Glossary\n\n**Flow**:\nA named workflow.' }
    }

    const skill = Object.keys(SKILLS).find(name => path.endsWith(`/${name}/SKILL.md`))

    if (skill !== undefined) {
      return { value: SKILLS[skill] ?? '' }
    }

    throw new Error(`ENOENT: ${path}`)
  })
  on('process.run', (_, e) => {
    const done = (stdout: string) => ({
      value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
    })

    // The plugin CLI: an install from the `dev-skills` marketplace, at
    // 1.3.2 until `claude plugin update` brings 1.4.0, or one read from its
    // folder, or none (a `--plugin-dir` session).
    if (e.argv[0] === 'claude') {
      runs.spawned.push([...e.argv])
      const step = e.argv.slice(1, e.argv[2] === 'marketplace' ? 4 : 3).join(' ')

      if (step === options.failingStep) {
        return { value: { exitCode: 1, stdout: '', stderr: 'network unreachable\nmore', isStdoutTruncated: false, isStderrTruncated: false } }
      }

      if (step === 'plugin update') {
        runs.isUpdated = true
      }

      const root = runs.root
      const entry =
        options.install === 'marketplace'
          ? { id: 'dev-skills@dev-skills', version: runs.isUpdated ? '1.4.0' : '1.3.2', installPath: root }
          : options.install === 'folder'
            ? { id: 'dev-skills@dev-skills', version: '1.3.2', installPath: '/cache/dev-skills/1.3.2', readFromFolder: root }
            : undefined
      const others = [{ id: 'other@dev-skills', version: '0.1.0', installPath: '/cache/other/0.1.0' }]

      return done(step === 'plugin list' ? JSON.stringify(entry === undefined ? others : [...others, entry]) : '')
    }
    const [, , verb, n] = e.argv
    const issue = runs.issues.get(Number(n))

    if (verb === 'view' && issue !== undefined) {
      return done(JSON.stringify(issue))
    }

    if (verb === 'edit' && options.isEditFailing === true) {
      return { value: { exitCode: 1, stdout: '', stderr: 'HTTP 403', isStdoutTruncated: false, isStderrTruncated: false } }
    }

    if (verb === 'edit' && issue !== undefined) {
      runs.edits.push([...e.argv])
      issue.title = String(e.argv[e.argv.indexOf('--title') + 1])
      issue.body = String(e.argv[e.argv.indexOf('--body') + 1])

      return done('')
    }

    const status = String(e.argv.find(one => one.startsWith('idea:'))).slice('idea:'.length)

    return {
      value: {
        exitCode: 0,
        stdout: JSON.stringify(LISTS[status] ?? []),
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })
  on('command.list', () => ({
    // to-tickets-idea-visual is missing, and implement-spec-idea is a bare install.
    value: [
      'dev-skills',
      'dev-skills:groom-idea',
      'dev-skills:add-idea',
      'dev-skills:edit-idea',
      'dev-skills:view-ideas',
      'dev-skills:to-spec-idea',
      'dev-skills:to-spec-idea-visual',
      'dev-skills:to-tickets-idea',
      'dev-skills:implement-idea',
      'implement-spec-idea',
      'ask-matt',
      'dev-skills:setup-dev-skills',
      'reload-plugins',
    ].map(name => ({ name, description: '', source: 'plugin' as const })),
  }))
  on('command.run', (_, e) => {
    if (e.command === 'dev-skills') {
      return { text: '' }
    }

    runs.push({ command: e.command, args: e.args })

    return { text: '' }
  })

  return runs
}

// The person typing /dev-skills.
const openPane = ($: Engine) =>
  $.command.run({
    command: 'dev-skills',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 120 },
  })

test('the pane lists new and planning Ideas by Score and grooms the one picked', async ($, on) => {
  const runs = engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.find({ key: 'idea-9' }))?.text).toMatch(/#9 offline mode.*3 pts/)
    expect((await ui.find({ key: 'idea-5' }))?.text).toMatch(/#5 ui plugin.*planning/)

    await ui.press({ key: 'idea-9' })
    await ui.press({ key: 'groom' })
    await ui.press({ key: 'vote-up' })
    // #5 is in planning, which /merge-ideas refuses: no Merge offered.
    await ui.press({ key: 'idea-5' })
    expect(await ui.find({ key: 'merge' })).toBeUndefined()
    expect(await ui.find({ key: 'groom' })).toBeUndefined()
    await ui.press({ key: 'clear' })
    await ui.unmount()
  }

  expect(runs).toEqual([
    { command: 'dev-skills:groom-idea', args: '9' },
    { command: 'dev-skills:edit-idea', args: '9 vote up' },
    { command: 'dev-skills:groom-idea', args: '9' },
    { command: 'dev-skills:edit-idea', args: '9 vote up' },
  ])
})

test('the Ideas tab lists every grooming status and uat by Score, each row with its status badge', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const rows = (await ui.findAll({ type: 'Button', text: /#\d+ / })).map(row => row.text.replace(/\s+/g, ' ').trim())
  await ui.unmount()

  expect(rows).toEqual([
    '#12 dark mode 7 pts · grooming',
    '#40 csv import 6 pts · uat',
    '#14 statuses 5 pts · has-spec',
    '#20 export csv 4 pts · has-tickets',
    '#9 offline mode 3 pts · new',
    '#30 sync 2 pts · new',
    '#22 tag filter 1 pts · has-tickets',
    '#5 ui plugin 0 pts · planning',
  ])
})

// The next-step buttons the pane offers for the one Idea picked, by skill.
const nextSteps = async (ui: Pick<Mounted, 'findAll'>): Promise<string[]> =>
  (await ui.findAll({ type: 'Button' }))
    .map(button => button.key ?? '')
    .filter(key => key.startsWith('next-'))
    .map(key => key.slice('next-'.length))

test('a grooming or planning Idea offers spec, tickets and implement, each sent into the chat', async ($, on) => {
  const runs = engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const offered: string[][] = []

  for (const id of [12, 5]) {
    await ui.press({ key: `idea-${id}` })
    offered.push(await nextSteps(ui))
    await ui.press({ key: 'clear' })
  }

  await ui.press({ key: 'idea-12' })

  for (const skill of offered[0] ?? []) {
    await ui.press({ key: `next-${skill}` })
  }

  await ui.unmount()

  const groomingSteps = ['to-spec-idea', 'to-spec-idea-visual', 'to-tickets-idea', 'to-tickets-idea-visual', 'implement-idea']

  expect(offered).toEqual([groomingSteps, groomingSteps])
  expect([...runs]).toEqual([
    { command: 'dev-skills:to-spec-idea', args: '12' },
    { command: 'dev-skills:to-spec-idea-visual', args: '12' },
    { command: 'dev-skills:to-tickets-idea', args: '12' },
    { command: 'dev-skills:implement-idea', args: '12' },
  ])
  expect(runs.toasts).toEqual(["/to-tickets-idea-visual isn't available in this session."])
})

test('a uat Idea offers its UAT plan and its implement skill to send failures back, never Groom or Reject', async ($, on) => {
  const runs = engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'idea-40' })
  const offered = await nextSteps(ui)
  const keys = (await ui.findAll({ type: 'Button' })).map(button => button.key ?? '')
  await ui.press({ key: 'next-implement-spec-idea' })
  await ui.unmount()

  expect(offered).toEqual(['to-uat-plan-idea', 'implement-spec-idea'])
  expect(keys).not.toContain('groom')
  expect(keys).not.toContain('reject')
  expect(keys).toContain('vote-up')
  expect([...runs]).toEqual([{ command: 'implement-spec-idea', args: '40' }])
})

test('a has-spec Idea offers tickets and implement; a has-tickets one implements by its spec when it links one', async ($, on) => {
  const runs = engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const offered: Record<number, string[]> = {}

  // #14 is has-spec; #20 has-tickets linking its spec; #22 has-tickets linking its tickets; #9 new.
  for (const id of [14, 20, 22, 9]) {
    await ui.press({ key: `idea-${id}` })
    offered[id] = await nextSteps(ui)

    for (const skill of offered[id] ?? []) {
      await ui.press({ key: `next-${skill}` })
    }

    await ui.press({ key: 'clear' })
  }

  await ui.unmount()

  expect(offered).toEqual({
    14: ['to-tickets-idea', 'to-tickets-idea-visual', 'implement-idea'],
    20: ['implement-spec-idea'],
    22: ['implement-idea'],
    9: [],
  })
  expect([...runs]).toEqual([
    { command: 'dev-skills:to-tickets-idea', args: '14' },
    { command: 'dev-skills:implement-idea', args: '14' },
    { command: 'implement-spec-idea', args: '20' },
    { command: 'dev-skills:implement-idea', args: '22' },
  ])
  expect(runs.toasts).toEqual(["/to-tickets-idea-visual isn't available in this session."])
})

test('Groom, votes, Edit, Details and Reject stay for every status not yet built; Merge only for new Ideas', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const kept = ['groom', 'vote-up', 'vote-down', 'edit', 'view', 'reject']
  const missing: string[] = []

  for (const id of [9, 5, 12, 14, 20]) {
    await ui.press({ key: `idea-${id}` })

    for (const key of kept) {
      if ((await ui.find({ key })) === undefined) {
        missing.push(`#${id} ${key}`)
      }
    }

    await ui.press({ key: 'clear' })
  }

  // Two picked: Merge only when both are new.
  await ui.press({ key: 'idea-9' })
  await ui.press({ key: 'idea-12' })
  const isMergeOfferedForGrooming = (await ui.find({ key: 'merge' })) !== undefined
  await ui.unmount()

  expect(missing).toEqual([])
  expect(isMergeOfferedForGrooming).toBe(false)
})

test("Copy puts the button's exact command on the pressing surface's clipboard, and sends nothing", async ($, on) => {
  const runs = engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'idea-20' })
  await ui.press({ key: 'copy-groom' })
  await ui.press({ key: 'copy-next-implement-spec-idea' })
  await ui.unmount()

  expect(runs.copies).toEqual([
    { text: '/dev-skills:groom-idea 20', surface: 'terminal' },
    { text: '/implement-spec-idea 20', surface: 'terminal' },
  ])
  expect(runs.toasts).toEqual(['Copied /dev-skills:groom-idea 20', 'Copied /implement-spec-idea 20'])
  expect([...runs]).toEqual([])
})

test('a copy the surface refuses toasts the whole command to copy by hand', async ($, on) => {
  const runs = engine(on, { copyFailure: 'no-clipboard' })
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'idea-14' })
  await ui.press({ key: 'copy-next-implement-idea' })
  await ui.unmount()

  expect(runs.copies).toEqual([])
  expect(runs.toasts).toEqual(["Couldn't copy, so here it is to copy by hand: /dev-skills:implement-idea 14"])
  expect([...runs]).toEqual([])
})

// The keys of the Copy icons drawn, and of the buttons they follow.
const copyKeys = async (ui: Pick<Mounted, 'findAll'>): Promise<string[]> =>
  (await ui.findAll({ type: 'Button' })).map(button => button.key ?? '').filter(key => key.startsWith('copy-'))

test('every command button has a Copy icon, Details included, and Edit and the votes have none', async ($, on) => {
  const runs = engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const onIdeas = await copyKeys(ui)
  await ui.press({ key: 'idea-12' })
  const onGrooming = await copyKeys(ui)
  await ui.press({ key: 'idea-9' })
  const onTwo = await copyKeys(ui)
  await ui.press({ key: 'clear' })
  await ui.press({ key: 'idea-9' })
  await ui.press({ key: 'idea-30' })
  const onMergeable = await copyKeys(ui)
  await ui.press({ key: 'tab-skills' })
  const onSkills = await copyKeys(ui)
  await ui.press({ key: 'copy-skill-add-idea' })
  await ui.press({ key: 'copy-what-next' })
  await ui.unmount()

  const footer = ['copy-what-next', 'copy-status', 'copy-architecture']

  expect(onIdeas).toEqual(['copy-setup', 'copy-groom-next', ...footer])
  expect(onGrooming).toEqual([
    'copy-setup',
    'copy-groom',
    'copy-next-to-spec-idea',
    'copy-next-to-spec-idea-visual',
    'copy-next-to-tickets-idea',
    'copy-next-to-tickets-idea-visual',
    'copy-next-implement-idea',
    'copy-view',
    'copy-reject',
    'copy-groom-next',
    ...footer,
  ])
  // #12 and #9 together: no Groom, no next steps, no Merge (one is grooming).
  expect(onTwo).toEqual(['copy-setup', 'copy-view', 'copy-reject', 'copy-groom-next', ...footer])
  expect(onMergeable).toEqual(['copy-setup', 'copy-merge', 'copy-view', 'copy-reject', 'copy-groom-next', ...footer])
  expect(onSkills).toEqual(['copy-setup', 'copy-skill-add-idea', ...footer])
  for (const key of ['vote-up', 'vote-down', 'edit', 'clear', 'refresh', 'reload']) {
    expect([...onGrooming, ...onTwo]).not.toContain(`copy-${key}`)
  }
  expect(runs.copies.map(copy => copy.text)).toEqual(['/dev-skills:add-idea', '/ask-matt'])
})

test('a copy of a skill the session lacks copies nothing and says so', async ($, on) => {
  const runs = engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'idea-12' })
  await ui.press({ key: 'copy-next-to-tickets-idea-visual' })
  await ui.unmount()

  expect(runs.copies).toEqual([])
  expect(runs.toasts).toEqual(["/to-tickets-idea-visual isn't available in this session."])
})

test('Setup, after the tabs, sends /setup-dev-skills and copies it', async ($, on) => {
  const runs = engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const top = (await ui.findAll({ type: 'Button' })).map(button => button.key ?? '').slice(0, 6)
  await ui.press({ key: 'setup' })
  await ui.press({ key: 'copy-setup' })
  await ui.unmount()

  expect(top).toEqual(['tab-ideas', 'tab-skills', 'tab-glossary', 'setup', 'copy-setup', 'reload'])
  expect([...runs]).toEqual([{ command: 'dev-skills:setup-dev-skills', args: '' }])
  expect(runs.copies.map(copy => copy.text)).toEqual(['/dev-skills:setup-dev-skills'])
})

const pressReload = async ($: Engine, runs: ReturnType<typeof engine>) => {
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const hasCopy = (await ui.find({ key: 'copy-reload' })) !== undefined
  await ui.press({ key: 'reload' })
  await ui.unmount()

  expect(hasCopy).toBe(false)

  return runs
}

test('Reload on a marketplace install updates the marketplace and the plugin, then reloads and names the version', async ($, on) => {
  const runs = await pressReload($, engine(on, { install: 'marketplace' }))

  expect(runs.spawned.filter(argv => !argv.includes('list'))).toEqual([
    ['claude', 'plugin', 'marketplace', 'update', 'dev-skills'],
    ['claude', 'plugin', 'update', 'dev-skills@dev-skills'],
  ])
  expect([...runs]).toEqual([{ command: 'reload-plugins', args: '' }])
  expect(runs.toasts).toEqual(['Reloaded dev-skills 1.4.0.'])
})

for (const [install, how] of [
  ['folder', 'installed from a folder marketplace'],
  [undefined, 'loaded with --plugin-dir'],
] as const) {
  test(`Reload on a plugin ${how} only reloads it from its folder`, async ($, on) => {
    const runs = await pressReload($, engine(on, { install }))

    expect(runs.spawned.filter(argv => argv.includes('update'))).toEqual([])
    expect([...runs]).toEqual([{ command: 'reload-plugins', args: '' }])
    expect(runs.toasts).toEqual(['Reloaded dev-skills 1.5.0-dev from its folder.'])
  })
}

test('a failed marketplace update toasts the step and its error, and goes no further', async ($, on) => {
  const runs = await pressReload($, engine(on, { install: 'marketplace', failingStep: 'plugin marketplace update' }))

  expect(runs.spawned.filter(argv => argv.includes('update'))).toEqual([
    ['claude', 'plugin', 'marketplace', 'update', 'dev-skills'],
  ])
  expect([...runs]).toEqual([])
  expect(runs.toasts).toEqual(['Reload failed at `claude plugin marketplace update dev-skills`: network unreachable'])
})

test('a failed plugin update toasts the step and its error, and does not reload', async ($, on) => {
  const runs = await pressReload($, engine(on, { install: 'marketplace', failingStep: 'plugin update' }))

  expect([...runs]).toEqual([])
  expect(runs.toasts).toEqual(['Reload failed at `claude plugin update dev-skills@dev-skills`: network unreachable'])
})

test('a new Idea typed into the pane goes to /add-idea', async ($, on) => {
  const runs = engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.input({ key: 'add', text: 'dark mode: a dark theme' })
  await ui.unmount()

  expect(runs).toEqual([{ command: 'dev-skills:add-idea', args: 'dark mode: a dark theme' }])
})

test('a tracker with no runnable list offers /view-ideas instead', async ($, on) => {
  const runs = engine(on, {
    trackerDoc: '- **List by status**: scan `.scratch/ideas/*.md` for files with the matching `Status:` line.',
  })
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /isn't one command/ })).toBeDefined()
  await ui.press({ key: 'view-ideas' })
  await ui.unmount()

  expect(runs).toEqual([{ command: 'dev-skills:view-ideas', args: '' }])
})

test('the skills tab lists only the skills the person starts', async ($, on) => {
  const runs = engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'tab-skills' })
  expect(await ui.find({ key: 'skill-add-idea' })).toBeDefined()
  expect(await ui.find({ key: 'skill-tdd' })).toBeUndefined()
  await ui.press({ key: 'skill-add-idea' })
  await ui.press({ key: 'what-next' })
  await ui.unmount()

  expect(runs).toEqual([
    { command: 'dev-skills:add-idea', args: '' },
    { command: 'ask-matt', args: '' },
  ])
})

test('typing an Idea skill names the session after the Idea', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })

  expect((await $.classic.UserPromptSubmit({ prompt: '/groom-idea 9' })).sessionTitle).toBe(
    'Grooming idea #9 - offline mode',
  )
  expect((await $.classic.UserPromptSubmit({ prompt: '/dev-skills:implement-idea 5' })).sessionTitle).toBe(
    'Implementing idea #5 - ui plugin',
  )
  // The top-scored new Idea, as /groom-next-idea picks it.
  expect((await $.classic.UserPromptSubmit({ prompt: '/groom-next-idea' })).sessionTitle).toBe(
    'Grooming idea #9 - offline mode',
  )
  // The mod's own name gives way to the next step.
  expect(
    (
      await $.classic.UserPromptSubmit({
        prompt: '/implement-idea 9',
        session_title: 'Grooming idea #9 - offline mode',
      })
    ).sessionTitle,
  ).toBe('Implementing idea #9 - offline mode')
})

test("the session keeps its name when it isn't the mod's to change", async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })

  // A name the person gave it.
  expect(
    (await $.classic.UserPromptSubmit({ prompt: '/groom-idea 9', session_title: 'pane work' })).sessionTitle,
  ).toBeUndefined()
  // A number that isn't an Idea (a ticket), and a prompt that isn't an Idea skill.
  expect((await $.classic.UserPromptSubmit({ prompt: '/implement-idea 77' })).sessionTitle).toBeUndefined()
  expect((await $.classic.UserPromptSubmit({ prompt: 'groom idea 9 please' })).sessionTitle).toBeUndefined()
})

test('a tracker the mod cannot list still names an Idea given by id', async ($, on) => {
  engine(on, {
    trackerDoc: '- **List by status**: scan `.scratch/ideas/*.md` for files with the matching `Status:` line.',
  })
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })

  expect((await $.classic.UserPromptSubmit({ prompt: '/groom-idea 12' })).sessionTitle).toBe('Grooming idea #12')
  expect((await $.classic.UserPromptSubmit({ prompt: '/groom-next-idea' })).sessionTitle).toBeUndefined()
})

const openEditOn9 = async ($: Engine, on: On) => {
  const runs = engine(on, { trackerDoc: WRITABLE_DOC })
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'idea-9' })
  await ui.press({ key: 'edit' })

  return { runs, ui }
}

test('Edit fills a form from the tracker and Save writes it there, not in the chat', async ($, on) => {
  const { runs, ui } = await openEditOn9($, on)

  expect((await ui.find({ key: 'edit-name' }))?.text).toMatch(/offline mode/)
  await ui.input({ key: 'edit-name', text: 'offline first', kind: 'change' })
  await ui.input({ key: 'edit-description', text: 'Works offline.\nSyncs later.', kind: 'change' })
  await ui.input({ key: 'edit-score', text: '5', kind: 'change' })
  await ui.press({ key: 'edit-save' })

  expect(await ui.find({ key: 'edit-save' })).toBeUndefined()
  await ui.unmount()

  expect(runs.edits).toEqual([
    ['gh', 'issue', 'edit', '9', '--title', 'offline first', '--body', 'Score: 5\nLinked: none\n\nWorks offline.\nSyncs later.'],
  ])
  expect([...runs]).toEqual([])
})

test('a save over a change made since the form opened is refused once, keeping the text', async ($, on) => {
  const { runs, ui } = await openEditOn9($, on)

  await ui.input({ key: 'edit-name', text: 'mine', kind: 'change' })
  // A vote in the chat lands while the form is open.
  runs.issues.set(9, { number: 9, title: 'offline mode', body: 'Score: 4\nLinked: none\n\nWorks offline.' })
  await ui.press({ key: 'edit-save' })

  expect(runs.edits).toEqual([])
  expect(await ui.find({ type: 'Text', text: /changed since you opened it.*4 pts/ })).toBeDefined()
  expect((await ui.find({ key: 'edit-name' }))?.text).toMatch(/mine/)

  await ui.press({ key: 'edit-save' })
  await ui.unmount()

  // The second Save is the person's choice: their whole text, Score included.
  expect(runs.edits).toEqual([
    ['gh', 'issue', 'edit', '9', '--title', 'mine', '--body', 'Score: 3\nLinked: none\n\nWorks offline.'],
  ])
})

test('an invalid draft offers no Save, and picking another Idea throws the form away', async ($, on) => {
  const { runs, ui } = await openEditOn9($, on)

  await ui.input({ key: 'edit-score', text: '-2', kind: 'change' })
  expect(await ui.find({ key: 'edit-save' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /whole number/ })).toBeDefined()

  await ui.press({ key: 'idea-5' })
  expect(await ui.find({ key: 'edit-name' })).toBeUndefined()
  await ui.unmount()

  expect(runs.edits).toEqual([])
})

test('votes write the Score directly, never below 0', async ($, on) => {
  const runs = engine(on, { trackerDoc: WRITABLE_DOC })
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'idea-9' })
  await ui.press({ key: 'vote-up' })
  await ui.press({ key: 'idea-9' })
  await ui.press({ key: 'idea-5' })
  await ui.press({ key: 'vote-down' })
  await ui.unmount()

  expect(runs.edits).toEqual([
    ['gh', 'issue', 'edit', '9', '--title', 'offline mode', '--body', 'Score: 4\nLinked: none\n\nWorks offline.'],
    ['gh', 'issue', 'edit', '5', '--title', 'ui plugin', '--body', 'Score: 0\nLinked: none\n\nA pane.'],
  ])
  expect([...runs]).toEqual([])
})

test('a tracker doc the pane cannot write with edits in the chat, as before', async ($, on) => {
  const runs = engine(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'idea-9' })
  await ui.press({ key: 'edit' })
  expect(await ui.find({ key: 'edit-name' })).toBeUndefined()
  await ui.unmount()

  expect(runs.edits).toEqual([])
  expect([...runs]).toEqual([{ command: 'dev-skills:edit-idea', args: '9' }])
})

test('a vote the tracker refuses goes to /edit-idea in the chat', async ($, on) => {
  const runs = engine(on, { trackerDoc: WRITABLE_DOC, isEditFailing: true })
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await openPane($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'idea-9' })
  await ui.press({ key: 'vote-up' })
  await ui.unmount()

  expect([...runs]).toEqual([{ command: 'dev-skills:edit-idea', args: '9 vote up' }])
})
