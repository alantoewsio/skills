import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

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
  new: [{ number: 9, title: 'offline mode', body: 'Score: 3\nLinked: none\n\nWorks offline.', createdAt: '2026-12-02T10:00:00Z' }],
  planning: [{ number: 5, title: 'ui plugin', body: 'Score: 0\nLinked: none\n\nA pane.', createdAt: '2026-12-01T21:21:03Z' }],
}

const MANIFEST = '{"name":"dev-skills","skills":["./skills/planning/add-idea","./skills/engineering/tdd"]}'

const SKILLS: Record<string, string> = {
  'add-idea': '---\nname: add-idea\ndescription: "Capture an idea."\ndisable-model-invocation: true\n---\n',
  tdd: '---\nname: tdd\ndescription: Test-driven development.\n---\n',
}

type Run = { command: string; args: string }

// Stands in for the engine: the tracker, the repo's files and the session's
// commands. `runs` collects every command the pane sends into the session.
const engine = (
  on: On,
  options: { trackerDoc?: string } = {},
): Run[] => {
  const runs: Run[] = []

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'dev-skills' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  // No settings hooks beneath: the prompt goes in as it is.
  on('classic.UserPromptSubmit', () => ({}))
  on('fs.read', (_, e) => {
    const path = String(e.path).replaceAll('\\', '/')

    if (path.endsWith('docs/agents/issue-tracker.md')) {
      return { value: options.trackerDoc ?? TRACKER_DOC }
    }

    if (path.endsWith('.claude-plugin/plugin.json')) {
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
    value: ['dev-skills', 'dev-skills:groom-idea', 'dev-skills:add-idea', 'dev-skills:edit-idea', 'dev-skills:view-ideas', 'ask-matt'].map(
      name => ({ name, description: '', source: 'plugin' as const }),
    ),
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
