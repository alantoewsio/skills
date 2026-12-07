import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren, RenderSurface } from 'claude-code'

import type { EditForm, IdeaRow, IdeaStatus, IdeasView, ListedStatus, PaneTab, SkillRow } from '../types'
import {
  commandFor,
  composeBody,
  draftProblem,
  fillArgv,
  findListCommand,
  findRecordCommands,
  listArgv,
  nextSkills,
  parseIdeas,
  parseRecord,
  parseSkill,
  skillPaths,
  sortIdeas,
} from './backlog'
import type { IdeaRecord, RecordCommands, SkillEntry } from './backlog'
import { mayRename, parseIdeaCommand, titleFor } from './session-title'

// The dev-skills pane: a view over the skills, never a second home for
// their work. Every write is a skill's slash command sent into the session
// (ADR 0006), except an Idea's name, description and Score, which the edit
// form and the votes write with the tracker doc's own Read and Edit commands,
// out of the chat (ADR 0007). The other reads are repo files and the doc's
// "List by status" command. Typing an Idea skill also names the session
// after the Idea (session-title.ts).

const PANE = 'dev-skills'
const TITLE = 'Dev skills'
const TRACKER_DOC = 'docs/agents/issue-tracker.md'
const GLOSSARY = 'GLOSSARY.md'
const LISTED: readonly ListedStatus[] = ['new', 'planning', 'grooming', 'has-spec', 'has-tickets']
// The prompt waits on the title lookup, so it gives up quickly.
const TITLE_LOOKUP_MS = 10_000
// Drawn after every button that sends a command: two overlapping squares.
const COPY_ICON = '⧉'

const tab = atom({ plugin: 'dev-skills', key: 'tab' } as const, 'ideas' as PaneTab)
const ideas = atom({ plugin: 'dev-skills', key: 'ideas' } as const, { kind: 'loading' } as IdeasView, {
  shape: 'ideas-1',
})
const selected = atom({ plugin: 'dev-skills', key: 'selected' } as const, [] as number[])
const skills = atom({ plugin: 'dev-skills', key: 'skills' } as const, [] as SkillRow[], {
  shape: 'skills-1',
})
const editing = atom({ plugin: 'dev-skills', key: 'editing' } as const, null as EditForm | null, {
  shape: 'editing-1',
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
  const picked = await update($, selected, list => list.filter(id => ids.includes(id)))

  // A form whose Idea left the list (or the selection) goes with it.
  await update($, editing, form => (form === null || picked.includes(form.id) ? form : null))
}

// The tracker's Read and Edit commands, or null when the pane can't run them
// (no tracker doc, a local-files tracker, an older doc's prose Edit line).
const readRecordCommands = async ($: EngineInterface): Promise<RecordCommands | null> => {
  try {
    return findRecordCommands(await $.fs.read(TRACKER_DOC))
  } catch {
    return null
  }
}

const runOrThrow = async ($: EngineInterface, argv: string[]): Promise<string> => {
  const { exitCode, stdout, stderr } = await $.process.run(argv, { timeoutMs: 30_000 })

  if (exitCode !== 0) {
    throw new Error(firstLine(stderr) || `exit code ${exitCode}`)
  }

  return stdout
}

const readRecord = async ($: EngineInterface, commands: RecordCommands, id: number): Promise<IdeaRecord> =>
  parseRecord(await runOrThrow($, fillArgv(commands.read, { n: String(id) })))

const writeRecord = ($: EngineInterface, commands: RecordCommands, id: number, name: string, body: string) =>
  runOrThrow($, fillArgv(commands.edit, { n: String(id), name, body }))

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error))

// The Idea as the tracker holds it now, with the commands to write it back;
// or, when the pane can't read or write this tracker, /edit-idea in the chat
// with `fallbackArgs` instead, as before, and null.
const readForEdit = async (
  $: EngineInterface,
  id: number,
  fallbackArgs: string,
): Promise<{ commands: RecordCommands; record: IdeaRecord } | null> => {
  const commands = await readRecordCommands($)

  if (commands !== null) {
    try {
      return { commands, record: await readRecord($, commands, id) }
    } catch {
      // Falls through to the chat.
    }
  }

  await runSkill($, 'edit-idea', fallbackArgs)

  return null
}

// Opens the edit form on the Idea as the tracker holds it now.
const openEditor = async ($: EngineInterface, id: number): Promise<void> => {
  const found = await readForEdit($, id, String(id))

  if (found === null) {
    return
  }

  const { record } = found

  await update($, editing, () => ({
    id,
    draft: { name: record.name, description: record.description, score: String(record.score) },
    base: { title: record.title, body: record.body },
    notice: null,
  }))
}

const setNotice = ($: EngineInterface, notice: string) =>
  update($, editing, form => (form === null ? form : { ...form, notice }))

// Writes the form, unless the Idea changed since it was read: then the form
// keeps the person's text and takes the new record as its base, so a second
// Save is a choice to overwrite.
const saveEdit = async ($: EngineInterface): Promise<void> => {
  const form = await read($, editing)
  const commands = await readRecordCommands($)

  if (form === null || commands === null) {
    return
  }

  const problem = draftProblem(form.draft)

  if (problem !== null) {
    await setNotice($, problem)

    return
  }

  try {
    const latest = await readRecord($, commands, form.id)

    if (latest.title !== form.base.title || latest.body !== form.base.body) {
      await update($, editing, current =>
        current === null
          ? current
          : {
              ...current,
              base: { title: latest.title, body: latest.body },
              notice: `#${form.id} changed since you opened it (now "${latest.name}", ${latest.score} pts). Save again to write your text over it.`,
            },
      )

      return
    }

    const body = composeBody(latest.body, Number(form.draft.score.trim()), form.draft.description)

    await writeRecord($, commands, form.id, form.draft.name.trim(), body)
  } catch (error) {
    await setNotice($, `Couldn't save #${form.id}: ${errorMessage(error)}`)

    return
  }

  await update($, editing, () => null)
  $.ui.toast(`Saved #${form.id}.`)
  await refreshIdeas($)
}

// Vote + or - by one, never below 0: written directly where the tracker
// allows, else (or when the write fails) by /edit-idea in the chat.
const vote = async ($: EngineInterface, id: number, by: 1 | -1): Promise<void> => {
  const fallbackArgs = `${id} vote ${by > 0 ? 'up' : 'down'}`
  const found = await readForEdit($, id, fallbackArgs)

  if (found === null) {
    return
  }

  const { commands, record } = found
  const score = Math.max(0, record.score + by)

  try {
    await writeRecord($, commands, id, record.title, composeBody(record.body, score, record.description))
  } catch {
    await runSkill($, 'edit-idea', fallbackArgs)

    return
  }

  $.ui.toast(`#${id}: ${score} pts.`)
  await refreshIdeas($)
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

// The command a button for `skill` sends: the plugin's own where the session
// has it, else the bare name; null, after a toast, when neither is there.
// Running and copying both go through it, so a copy is what the button sends.
const resolveSkill = async ($: EngineInterface, skill: string): Promise<string | null> => {
  const names = (await $.command.list()).map(command => command.name)
  const command = commandFor(skill, names, $.plugin.name)

  if (command === null) {
    $.ui.toast(`/${skill} isn't available in this session.`)
  }

  return command
}

// Sends `/skill args` into the session, as if the person typed it.
const runSkill = async ($: EngineInterface, skill: string, args = ''): Promise<void> => {
  const command = await resolveSkill($, skill)

  if (command !== null) {
    await $.command.run({ command, args })
  }
}

// Puts `/skill args`, exactly as runSkill would send it, on the clipboard of
// the surface pressed. Where that surface has no clipboard path the toast
// carries the whole command, to copy by hand.
const copySkill = async ($: EngineInterface, surface: RenderSurface, skill: string, args = ''): Promise<void> => {
  const command = await resolveSkill($, skill)

  if (command === null) {
    return
  }

  const text = args === '' ? `/${command}` : `/${command} ${args}`
  const { isCopied } = await $.ui.copy({ text, surface })

  $.ui.toast(isCopied ? `Copied ${text}` : `Couldn't copy, so here it is to copy by hand: ${text}`)
}

// A plugin CLI run that failed: the command, for the toast, and its error.
class StepError extends Error {
  constructor(
    readonly step: string,
    message: string,
  ) {
    super(message)
  }
}

// Runs a `claude plugin ...` step; throws a StepError naming it when it
// can't start or exits non-zero. Updates fetch, so they get longer than 30 s.
const runStep = async ($: EngineInterface, argv: string[]): Promise<string> => {
  const step = argv.join(' ')
  let result: Awaited<ReturnType<EngineInterface['process']['run']>>

  try {
    result = await $.process.run(argv, { timeoutMs: 120_000 })
  } catch (error) {
    throw new StepError(step, errorMessage(error))
  }

  if (result.exitCode !== 0) {
    throw new StepError(step, firstLine(result.stderr) || firstLine(result.stdout) || `exit code ${result.exitCode}`)
  }

  return result.stdout
}

// One row of `claude plugin list --json`. `readFromFolder` is there when
// the plugin's marketplace is a folder it is read from directly.
type InstalledPlugin = { id: string; version?: string; installPath?: string; readFromFolder?: string }

const listInstalled = async ($: EngineInterface): Promise<InstalledPlugin[]> => {
  const argv = ['claude', 'plugin', 'list', '--json']
  const stdout = await runStep($, argv)

  try {
    const list: unknown = JSON.parse(stdout)

    return Array.isArray(list) ? (list as InstalledPlugin[]) : []
  } catch {
    throw new StepError(argv.join(' '), 'its output is not JSON')
  }
}

const samePath = (a: string | undefined, b: string): boolean => {
  const normal = (path: string) => path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()

  return a !== undefined && normal(a) === normal(b)
}

// Updates this plugin from its marketplace and reloads it in the session.
// A marketplace install is the installed plugin whose copy this session
// runs (its install path is this plugin's root): its marketplace and then
// the plugin are updated first. One read from a folder (a folder
// marketplace, `--plugin-dir`, a mods folder) has nothing to fetch, so it is
// only reloaded. A failed step stops it there, with nothing reloaded.
const reloadPlugin = async ($: EngineInterface): Promise<void> => {
  const name = $.plugin.name
  const root = $.plugin.root

  try {
    const mine = (await listInstalled($)).find(
      one => one.id.startsWith(`${name}@`) && (samePath(one.installPath, root) || samePath(one.readFromFolder, root)),
    )
    let loaded: string

    if (mine === undefined || samePath(mine.readFromFolder, root)) {
      const version = await $.fs
        .read(`${root}/.claude-plugin/plugin.json`)
        .then(text => (JSON.parse(text) as { version?: unknown }).version)
        .catch(() => undefined)

      loaded = typeof version === 'string' ? `${name} ${version} from its folder` : `${name} from its folder`
    } else {
      await runStep($, ['claude', 'plugin', 'marketplace', 'update', mine.id.slice(name.length + 1)])
      await runStep($, ['claude', 'plugin', 'update', mine.id])
      // The update moved the copy, so it is found again by its id.
      const version = (await listInstalled($)).find(one => one.id === mine.id)?.version

      loaded = version === undefined ? name : `${name} ${version}`
    }

    await $.command.run({ command: 'reload-plugins', args: '' })
    $.ui.toast(`Reloaded ${loaded}.`)
  } catch (error) {
    $.ui.toast(
      error instanceof StepError
        ? `Reload failed at \`${error.step}\`: ${error.message}`
        : `Reload failed: ${errorMessage(error)}`,
    )
  }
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

    // A button that sends `/skill args`, followed by its Copy icon, which
    // copies the same command for pasting elsewhere. Any command button gets
    // its icon by being drawn through here; buttons that send nothing don't.
    const commandButton = (
      key: string,
      skill: string,
      args: string,
      { children, ...button }: { label?: string; hotkey?: string; variant?: 'primary'; plain?: true; children?: RenderChildren },
    ) => [
      children === undefined ? (
        <Button key={key} {...button} onPress={() => runSkill($, skill, args)} />
      ) : (
        <Button key={key} {...button} onPress={() => runSkill($, skill, args)}>
          {children}
        </Button>
      ),
      <Button
        key={`copy-${key}`}
        label={COPY_ICON}
        plain
        dimColor
        onPress={press => copySkill($, press.surface, skill, args)}
      />,
    ]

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
        {commandButton('setup', 'setup-dev-skills', '', { label: 'Setup' })}
        <Button key="reload" label="Reload" onPress={() => reloadPlugin($)} />
      </Box>
    )

    const footer = (
      <Box flexDirection="row" flexWrap="wrap" gap={1} marginTop={1}>
        {commandButton('what-next', 'ask-matt', '', { label: 'What next?', hotkey: 'w' })}
        {commandButton('status', 'get-project-status', '', { label: 'Status' })}
        {commandButton('architecture', 'architecture-visuals', '', { label: 'Architecture' })}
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
            <Box key={`skill-row-${row.name}`} flexDirection="row" gap={1}>
              {commandButton(`skill-${row.name}`, row.name, '', {
                plain: true,
                children: [
                  `/${row.name} `,
                  <Text dimColor>{truncate(row.description, Math.max(10, width - row.name.length - 6))}</Text>,
                ],
              })}
            </Box>
          ))}
          {footer}
        </Box>
      )
    }

    const view = await read($, ideas)
    const picked = await read($, selected)
    const pickedIds = picked.join(' ')
    const pickedId = picked.length === 1 ? String(picked[0]) : null
    const form = await read($, editing)
    const pickedIdea = view.kind === 'ready' && picked.length === 1 ? view.items.find(idea => idea.id === picked[0]) : undefined
    // The skills that come next for the one Idea picked, sent like any other.
    const steps =
      pickedIdea === undefined
        ? []
        : nextSkills(pickedIdea).flatMap(skill =>
            commandButton(`next-${skill}`, skill, String(pickedIdea.id), { label: skill }),
          )
    // /merge-ideas takes only `new` Ideas, the first picked surviving.
    const isMergeable =
      picked.length > 1 &&
      view.kind === 'ready' &&
      picked.every(id => view.items.some(idea => idea.id === id && idea.status === 'new'))

    const ideaRow = (idea: IdeaRow) => {
      const isPicked = picked.includes(idea.id)
      const meta = `${idea.score} pts · ${idea.status}`

      return (
        <Button
          key={`idea-${idea.id}`}
          plain
          onPress={async () => {
            // Picking another Idea throws an open form away.
            await update($, editing, () => null)
            await update($, selected, list =>
              list.includes(idea.id) ? list.filter(id => id !== idea.id) : [...list, idea.id],
            )
          }}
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
          <Box flexDirection="row" gap={1}>
            {commandButton('view-ideas', 'view-ideas', '', { label: 'List new Ideas in the chat' })}
          </Box>
        </Box>
      ) : view.items.length === 0 ? (
        <Text dimColor>No new Ideas, and none being groomed. Add one below.</Text>
      ) : (
        <Box flexDirection="column">{view.items.map(ideaRow)}</Box>
      )

    const actions =
      picked.length === 0 ? (
        <Text dimColor>Pick an Idea to vote on, groom, edit, reject or merge it.</Text>
      ) : (
        <Box flexDirection="row" flexWrap="wrap" gap={1}>
          {pickedId !== null && commandButton('groom', 'groom-idea', pickedId, { label: 'Groom', variant: 'primary' })}
          {steps}
          {pickedId !== null && <Button key="vote-up" label="Vote +" hotkey="u" onPress={() => vote($, Number(pickedId), 1)} />}
          {pickedId !== null && <Button key="vote-down" label="Vote -" hotkey="d" onPress={() => vote($, Number(pickedId), -1)} />}
          {pickedId !== null && <Button key="edit" label="Edit" onPress={() => openEditor($, Number(pickedId))} />}
          {isMergeable && commandButton('merge', 'merge-ideas', pickedIds, { label: `Merge into #${picked[0]}` })}
          <Button key="view" label="Details" onPress={() => runSkill($, 'view-ideas', pickedIds)} />
          {commandButton('reject', 'reject-idea', pickedIds, { label: 'Reject' })}
          <Button
            key="clear"
            label="Clear"
            onPress={async () => {
              await update($, editing, () => null)
              await update($, selected, () => [])
            }}
          />
        </Box>
      )

    // Each field keeps the person's typing in the form; Enter in any of them saves.
    const field = (name: keyof EditForm['draft']) => ({
      value: form?.draft[name] ?? '',
      onInput: (value: string) =>
        void update($, editing, current =>
          current === null ? current : { ...current, draft: { ...current.draft, [name]: value }, notice: null },
        ),
      onSubmit: async (value: string) => {
        await update($, editing, current =>
          current === null ? current : { ...current, draft: { ...current.draft, [name]: value } },
        )
        await saveEdit($)
      },
    })
    const problem = form === null ? null : draftProblem(form.draft)

    const editor =
      form === null || String(form.id) !== pickedId ? null : (
        <Box flexDirection="column" marginTop={1}>
          <Text bold>Edit #{form.id}</Text>
          <Input key="edit-name" label="Name " {...field('name')} submitLabel="save" />
          <Input key="edit-description" label="Description " rows={4} {...field('description')} submitLabel="save" />
          <Input key="edit-score" label="Score " {...field('score')} submitLabel="save" />
          {(form.notice ?? problem) !== null && <Text dimColor>{form.notice ?? problem}</Text>}
          <Box flexDirection="row" flexWrap="wrap" gap={1}>
            {problem === null && <Button key="edit-save" label="Save" variant="primary" onPress={() => saveEdit($)} />}
            <Button key="edit-cancel" label="Cancel" onPress={() => update($, editing, () => null)} />
          </Box>
        </Box>
      )

    return (
      <Box flexDirection="column">
        {header}
        {list}
        <Box marginTop={1}>{actions}</Box>
        {editor}
        <Input
          key="add"
          label="New Idea "
          placeholder="name: description"
          submitLabel="add"
          onSubmit={text => (text.trim() === '' ? undefined : void runSkill($, 'add-idea', text.trim()))}
        />
        <Box flexDirection="row" flexWrap="wrap" gap={1}>
          {commandButton('groom-next', 'groom-next-idea', '', { label: 'Groom next', hotkey: 'n' })}
          <Button key="refresh" label="Refresh" hotkey="r" onPress={() => refreshIdeas($)} />
        </Box>
        {footer}
      </Box>
    )
  })
}
