import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { IdeaRow, IdeaStatus, IdeasView, ListedStatus, PaneTab, SkillRow } from '../types'
import {
  commandFor,
  findListCommand,
  listArgv,
  parseIdeas,
  parseSkill,
  skillPaths,
  sortIdeas,
} from './backlog'
import type { SkillEntry } from './backlog'
import { mayRename, parseIdeaCommand, titleFor } from './session-title'

// The dev-skills pane: a view over the skills, never a second home for
// their work. Every write is a skill's slash command sent into the session
// (ADR 0006); the only reads are repo files and the tracker doc's own
// "List by status" command. Typing an Idea skill also names the session
// after the Idea (session-title.ts).

const PANE = 'dev-skills'
const TITLE = 'Dev skills'
const TRACKER_DOC = 'docs/agents/issue-tracker.md'
const GLOSSARY = 'GLOSSARY.md'
const LISTED: readonly ListedStatus[] = ['new', 'planning']
// The prompt waits on the title lookup, so it gives up quickly.
const TITLE_LOOKUP_MS = 10_000

const tab = atom({ plugin: 'dev-skills', key: 'tab' } as const, 'ideas' as PaneTab)
const ideas = atom({ plugin: 'dev-skills', key: 'ideas' } as const, { kind: 'loading' } as IdeasView, {
  shape: 'ideas-1',
})
const selected = atom({ plugin: 'dev-skills', key: 'selected' } as const, [] as number[])
const skills = atom({ plugin: 'dev-skills', key: 'skills' } as const, [] as SkillRow[], {
  shape: 'skills-1',
})
const glossary = atom({ plugin: 'dev-skills', key: 'glossary' } as const, '')
const isOpen = atom({ plugin: 'dev-skills', key: 'isOpen' } as const, false)

const firstLine = (text: string): string => text.trim().split(/\r?\n/)[0] ?? ''

// The tracker doc's "List by status" command, or why there is none.
const readListCommand = async ($: EngineInterface): Promise<{ command: string } | { reason: string }> => {
  let doc: string

  try {
    doc = await $.fs.read(TRACKER_DOC)
  } catch {
    return { reason: `No ${TRACKER_DOC} here. Run /setup-dev-skills first.` }
  }

  const command = findListCommand(doc)

  return command === null ? { reason: "This tracker's list isn't one command the pane can run." } : { command }
}

// Every Idea in these statuses, by the tracker's own List command; throws
// when one of the lists fails.
const listIdeas = async (
  $: EngineInterface,
  command: string,
  statuses: readonly IdeaStatus[],
  timeoutMs: number,
): Promise<IdeaRow[]> => {
  const lists = await Promise.all(
    statuses.map(async status => {
      const { exitCode, stdout, stderr } = await $.process.run(listArgv(command, status), { timeoutMs })

      if (exitCode !== 0) {
        throw new Error(firstLine(stderr) || `exit code ${exitCode}`)
      }

      return parseIdeas(stdout, status)
    }),
  )

  return sortIdeas(lists.flat())
}

const loadIdeas = async ($: EngineInterface): Promise<IdeasView> => {
  const list = await readListCommand($)

  if ('reason' in list) {
    return { kind: 'manual', reason: list.reason }
  }

  try {
    return { kind: 'ready', items: await listIdeas($, list.command, LISTED, 30_000) }
  } catch (error) {
    return { kind: 'manual', reason: `Couldn't list Ideas: ${error instanceof Error ? error.message : String(error)}` }
  }
}

// The session's name for an Idea skill the person typed, or null to leave
// it as it is. A tracker that can't be listed still names an Idea given by
// id, without its name; one given by id that isn't an Idea (a ticket) names
// nothing.
const titleForPrompt = async ($: EngineInterface, prompt: string): Promise<string | null> => {
  const parsed = parseIdeaCommand(prompt)

  if (parsed === null) {
    return null
  }

  const list = await readListCommand($)
  const statuses = parsed.kind === 'next' ? (['new'] as const) : parsed.statuses
  let ideas: IdeaRow[] | null = null

  if ('command' in list) {
    try {
      ideas = await listIdeas($, list.command, statuses, TITLE_LOOKUP_MS)
    } catch {
      ideas = null
    }
  }

  if (parsed.kind === 'next') {
    // /groom-next-idea's own pick: the top of the same order.
    const top = ideas?.[0]

    return top === undefined ? null : titleFor(parsed.verb, top.id, top.name)
  }

  if (ideas === null) {
    return titleFor(parsed.verb, parsed.id)
  }

  const idea = ideas.find(one => one.id === parsed.id)

  return idea === undefined ? null : titleFor(parsed.verb, idea.id, idea.name)
}

const refreshIdeas = async ($: EngineInterface): Promise<void> => {
  const view = await loadIdeas($)
  const ids = view.kind === 'ready' ? view.items.map(idea => idea.id) : []

  await update($, ideas, () => view)
  await update($, selected, list => list.filter(id => ids.includes(id)))
}

const loadSkills = async ($: EngineInterface): Promise<SkillRow[]> => {
  const root = $.plugin.root
  const paths = skillPaths(await $.fs.read(`${root}/.claude-plugin/plugin.json`))
  const rows = await Promise.all(
    paths.map(async path => {
      try {
        return parseSkill(await $.fs.read(`${root}/${path.replace(/^\.\//, '')}/SKILL.md`))
      } catch {
        return null
      }
    }),
  )

  return rows
    .filter((row): row is SkillEntry => row !== null && row.isUserInvoked)
    .map(({ name, description }) => ({ name, description }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

const loadGlossary = async ($: EngineInterface): Promise<string> => {
  try {
    return await $.fs.read(GLOSSARY)
  } catch {
    return `No ${GLOSSARY} in this repo yet. The domain-modeling skill writes one as terms settle.`
  }
}

// Sends `/skill args` into the session, as if the person typed it.
const runSkill = async ($: EngineInterface, skill: string, args = ''): Promise<void> => {
  const names = (await $.command.list()).map(command => command.name)
  const command = commandFor(skill, names, $.plugin.name)

  if (command === null) {
    $.ui.toast(`/${skill} isn't available in this session.`)

    return
  }

  await $.command.run({ command, args })
}

const openPane = async ($: EngineInterface): Promise<boolean> => {
  const { isPlaced } = await $.ui.open({ id: PANE, title: TITLE })

  await update($, isOpen, () => true)
  await Promise.all([
    refreshIdeas($),
    loadSkills($).then(rows => update($, skills, () => rows)),
    loadGlossary($).then(text => update($, glossary, () => text)),
  ])

  return isPlaced
}

const truncate = (text: string, width: number): string =>
  text.length <= width ? text : `${text.slice(0, Math.max(1, width - 1))}…`

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'dev-skills',
      description: 'Open the dev-skills pane: Idea Backlog, skills and glossary',
    })

    return next(e)
  })

  on('command.run', { command: 'dev-skills' }, async $ => {
    const isPlaced = await openPane($)

    return {
      text: isPlaced
        ? 'Dev skills pane opened.'
        : 'Dev skills pane is ready, but this session has no screen to draw it on.',
    }
  })

  // Typing /groom-idea 42 (or another Idea skill) names the session
  // "Grooming idea #42 - <name>", unless the person named it themselves.
  on('classic.UserPromptSubmit', async ($, e, next) => {
    const result = await next(e)

    if (!mayRename(e.session_title) || !mayRename(result.sessionTitle)) {
      return result
    }

    const title = await titleForPrompt($, e.prompt).catch(() => null)

    return title === null ? result : { ...result, sessionTitle: title }
  })

  // A skill run from the pane (or typed) may have changed the backlog.
  on('turn.complete', async ($, e, next) => {
    const result = await next(e)

    if (await read($, isOpen)) {
      void refreshIdeas($)
    }

    return result
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Input, Markdown, Text } = $.ui.resolve(e)
    const width = Math.max(20, e.props.bodyColumns)
    const current = await read($, tab)

    const tabButton = (id: PaneTab, label: string, hotkey: string) => (
      <Button
        key={`tab-${id}`}
        label={id === current ? `${label} *` : label}
        hotkey={hotkey}
        variant={id === current ? 'primary' : 'secondary'}
        onPress={() => update($, tab, () => id)}
      />
    )

    const header = (
      <Box flexDirection="row" flexWrap="wrap" gap={1}>
        {tabButton('ideas', 'Ideas', 'i')}
        {tabButton('skills', 'Skills', 's')}
        {tabButton('glossary', 'Glossary', 'g')}
      </Box>
    )

    const footer = (
      <Box flexDirection="row" flexWrap="wrap" gap={1} marginTop={1}>
        <Button key="what-next" label="What next?" hotkey="w" onPress={() => runSkill($, 'ask-matt')} />
        <Button key="status" label="Status" onPress={() => runSkill($, 'get-project-status')} />
        <Button key="architecture" label="Architecture" onPress={() => runSkill($, 'architecture-visuals')} />
      </Box>
    )

    if (current === 'glossary') {
      return (
        <Box flexDirection="column">
          {header}
          <Markdown text={(await read($, glossary)) || 'Loading the glossary…'} />
          {footer}
        </Box>
      )
    }

    if (current === 'skills') {
      const rows = await read($, skills)

      return (
        <Box flexDirection="column">
          {header}
          <Text dimColor>The skills only you start. Pressing one runs it in the chat.</Text>
          {rows.length === 0 && <Text dimColor>Loading the skills…</Text>}
          {rows.map(row => (
            <Button key={`skill-${row.name}`} plain onPress={() => runSkill($, row.name)}>
              /{row.name} <Text dimColor>{truncate(row.description, Math.max(10, width - row.name.length - 4))}</Text>
            </Button>
          ))}
          {footer}
        </Box>
      )
    }

    const view = await read($, ideas)
    const picked = await read($, selected)
    const pickedIds = picked.join(' ')
    const pickedId = picked.length === 1 ? String(picked[0]) : null
    // /merge-ideas takes only `new` Ideas, the first picked surviving.
    const isMergeable =
      picked.length > 1 &&
      view.kind === 'ready' &&
      picked.every(id => view.items.some(idea => idea.id === id && idea.status === 'new'))

    const ideaRow = (idea: IdeaRow) => {
      const isPicked = picked.includes(idea.id)
      const meta = `${idea.score} pts${idea.status === 'new' ? '' : ` · ${idea.status}`}`

      return (
        <Button
          key={`idea-${idea.id}`}
          plain
          onPress={() =>
            update($, selected, list =>
              list.includes(idea.id) ? list.filter(id => id !== idea.id) : [...list, idea.id],
            )
          }
        >
          {isPicked ? '> ' : '  '}#{idea.id} {truncate(idea.name, Math.max(8, width - meta.length - 10))}{' '}
          <Text dimColor>{meta}</Text>
        </Button>
      )
    }

    const list =
      view.kind === 'loading' ? (
        <Text dimColor>Reading the Idea Backlog…</Text>
      ) : view.kind === 'manual' ? (
        <Box flexDirection="column">
          <Text dimColor>{view.reason}</Text>
          <Button key="view-ideas" label="List new Ideas in the chat" onPress={() => runSkill($, 'view-ideas')} />
        </Box>
      ) : view.items.length === 0 ? (
        <Text dimColor>No new or planning Ideas. Add one below.</Text>
      ) : (
        <Box flexDirection="column">{view.items.map(ideaRow)}</Box>
      )

    const actions =
      picked.length === 0 ? (
        <Text dimColor>Pick an Idea to vote on, groom, edit, reject or merge it.</Text>
      ) : (
        <Box flexDirection="row" flexWrap="wrap" gap={1}>
          {pickedId !== null && <Button key="groom" label="Groom" variant="primary" onPress={() => runSkill($, 'groom-idea', pickedId)} />}
          {pickedId !== null && <Button key="vote-up" label="Vote +" hotkey="u" onPress={() => runSkill($, 'edit-idea', `${pickedId} vote up`)} />}
          {pickedId !== null && <Button key="vote-down" label="Vote -" hotkey="d" onPress={() => runSkill($, 'edit-idea', `${pickedId} vote down`)} />}
          {pickedId !== null && <Button key="edit" label="Edit" onPress={() => runSkill($, 'edit-idea', pickedId)} />}
          {isMergeable && <Button key="merge" label={`Merge into #${picked[0]}`} onPress={() => runSkill($, 'merge-ideas', pickedIds)} />}
          <Button key="view" label="Details" onPress={() => runSkill($, 'view-ideas', pickedIds)} />
          <Button key="reject" label="Reject" onPress={() => runSkill($, 'reject-idea', pickedIds)} />
          <Button key="clear" label="Clear" onPress={() => update($, selected, () => [])} />
        </Box>
      )

    return (
      <Box flexDirection="column">
        {header}
        {list}
        <Box marginTop={1}>{actions}</Box>
        <Input
          key="add"
          label="New Idea "
          placeholder="name: description"
          submitLabel="add"
          onSubmit={text => (text.trim() === '' ? undefined : void runSkill($, 'add-idea', text.trim()))}
        />
        <Box flexDirection="row" flexWrap="wrap" gap={1}>
          <Button key="groom-next" label="Groom next" hotkey="n" onPress={() => runSkill($, 'groom-next-idea')} />
          <Button key="refresh" label="Refresh" hotkey="r" onPress={() => refreshIdeas($)} />
        </Box>
        {footer}
      </Box>
    )
  })
}
