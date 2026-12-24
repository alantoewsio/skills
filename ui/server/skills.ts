// The fixed list of skills the UI can run. The browser names an entry and an
// Idea; everything a run may do is decided here: the skill it runs, the reply
// format its agent answers in, the commands it may read with, and what a
// user's yes lets it write.

import { join } from 'node:path'

import { literal } from './commands.ts'
import type { Command } from './commands.ts'
import { BUILD_REPLY, CHECK_REPLY, GROOM_REPLY, SETUP_REPLY } from './reply.ts'
import type { ChangeFormat, ReplyFormat } from './reply.ts'
import { IDEA_STATUSES, implementSkill } from './derive.ts'
import { isClosingStatus } from './shared.ts'
import type { HarnessId, IdeaState, IdeaStatus, ProposedTicket, RunStage, SpecDraft, StatusChange, TurnStep } from './types.ts'

export type SkillTarget = {
  // Null for a project-level entry's run, which is about no Idea.
  idea: number | null
  // The project's repo as `owner/name`, and the one it publishes releases to
  // when that is another.
  repo: string
  releasesRepo: string | null
  pluginRoot: string
}

// Every plugin skill the UI starts or lets a turn call, by its name in the
// plugin. Named here only, so a rename is one edit (plugin-skills.spec.ts
// checks each is shipped).
export const PLUGIN_SKILLS = [
  'check-idea',
  'groom-idea',
  'implement-idea',
  'implement-spec-idea',
  'to-spec-idea',
  'to-tickets-idea',
  'to-spec-idea-visual',
  'to-tickets-idea-visual',
  'map-architecture',
  'prototype',
  'to-uat-plan-idea',
  'grilling',
  'domain-modeling',
  'set-idea-status',
  'setup-dev-skills',
] as const
export type PluginSkill = (typeof PLUGIN_SKILLS)[number]

// The skill each stage step that runs one starts, in the run's own
// conversation, as the terminal would.
export const STEP_SKILLS = {
  tickets: 'to-tickets-idea',
  spec: 'to-spec-idea',
  prototype: 'prototype',
  // A Build's Generate test plan.
  'uat-plan': 'to-uat-plan-idea',
  // Before a visual spec or tickets step, with no current Architecture Model.
  'map-architecture': 'map-architecture',
} as const satisfies Partial<Record<TurnStep, PluginSkill>>

// The visual variant a spec or tickets step runs instead, when the user
// leaves Include architecture visuals on (`RunTurn.isVisual`).
export const VISUAL_STEP_SKILLS = {
  tickets: 'to-tickets-idea-visual',
  spec: 'to-spec-idea-visual',
} as const satisfies Partial<Record<TurnStep, PluginSkill>>

// The skill a spec or tickets step runs: the visual variant or the plain one.
export const stepSkill = (step: keyof typeof VISUAL_STEP_SKILLS, isVisual: boolean | undefined): PluginSkill => (isVisual === true ? VISUAL_STEP_SKILLS[step] : STEP_SKILLS[step])

export type SkillEntry = {
  // The plugin's skill, or the one for the Idea as it is when the run starts.
  skill: PluginSkill | ((idea: IdeaState) => PluginSkill)
  args: (target: SkillTarget) => string
  reply: ReplyFormat
  // What a turn may run until the user accepts a proposal: nothing here writes.
  readCommands: (target: SkillTarget) => Command[]
  // The plugin's skills every turn may call. They get the turn's own tools,
  // so in a turn that only reads, they only read.
  readSkills: readonly PluginSkill[]
  change: (target: SkillTarget) => ChangeFormat
  // What accepting a change adds to those commands, for one turn: the exact
  // words that make this change to the Idea as it is now, and nothing else.
  // `labels` are the repo's labels for Ideas.
  writeCommands: (change: StatusChange, idea: IdeaState, labels: readonly string[]) => Command[]
  // The plugin's skills that turn needs to make the change.
  writeSkills: readonly PluginSkill[]
  // The status change that the click starting a run is a yes to, for the
  // Idea as it is then; null for none. Its first turn may make it.
  startChange: (target: SkillTarget, idea: IdeaState) => StatusChange | null
  // The branch of the worktree of its own that the run works in, made when
  // it starts; null to work in the project's own folder.
  branch: ((idea: number) => string) | null
  // The registry's skills whose run this one goes on from, in an Idea's
  // chain of runs, as Build goes on from grooming. Started after one of them,
  // it joins the chain and ends that run if it is unfinished. Started after
  // any other, it starts a new chain once the last run has ended.
  follows: readonly string[]
  // 'own': the run keeps the harness's own tools, shell and sub-agents
  // included, in its worktree (`branch`), and asks the user for each
  // permission prompt (ADR 0011). Its commands and
  // skills above then hold nothing back.
  tools?: 'own'
  // The harnesses it can run on; left out, every one.
  harnesses?: readonly HarnessId[]
  // The flyout stage its tokens count for; none for a skill outside it,
  // such as Check. A turn may name another (`RunTurn.stage`).
  stage?: RunStage
  // 'project': the run is about the project, not an Idea. It is started
  // with no Idea, reads none, changes no status (`startChange` and `change`
  // are not asked), has no chain of runs (`follows` is not asked) and no
  // worktree (`branch` is not asked): it works in the project's own folder.
  // The project has one saved run of the entry, and a second is refused
  // while that one is unfinished. Left out, the run is about an Idea.
  about?: 'project'
}

// Whether the entry's runs are about the project, not an Idea.
export const isProjectLevel = (entry: Pick<SkillEntry, 'about'> | undefined): boolean => entry?.about === 'project'

// Every skill the UI can run, by the name the browser gives it.
export type SkillRegistry = Readonly<Record<string, SkillEntry>>

const statusOf = (raw: unknown): IdeaStatus | null => IDEA_STATUSES.find(one => one === raw) ?? null

// The one status an Idea carries; null when it carries none, or several.
export const singleStatus = ({ statuses }: IdeaState): IdeaStatus | null => (statuses.length === 1 ? (statuses[0] ?? null) : null)

// Whether the Idea is as a change should leave it: that status and no other,
// and its Issue open or closed to match.
export const isAsChanged = ({ to }: StatusChange, idea: IdeaState): boolean => singleStatus(idea) === to && idea.isOpen !== isClosingStatus(to)

// The sync-shipped script of the plugin at `pluginRoot`, with forward
// slashes: a listed command is matched word for word, and this is the word.
export const syncShippedScript = (pluginRoot: string): string =>
  join(pluginRoot, 'skills', 'engineering', 'sync-shipped', 'scripts', 'sync-shipped.mjs').replaceAll('\\', '/')

// The commands under "On GitHub" in /check-idea's SKILL.md; keep the two in
// step. No `gh api`: the same command can write.
const ideaReadCommands = ({ idea, repo, releasesRepo, pluginRoot }: SkillTarget): Command[] => {
  const issues = ['gh', 'issue', 'list', '--state', 'all', '--limit', '200', '--search']
  const releases = ['gh', 'release', 'list', '--limit', '100', '--json', '<fields>']
  const syncScript = syncShippedScript(pluginRoot)

  return [
    ['gh', 'repo', 'view', '--json', '<fields>'],
    ['gh', 'issue', 'view', '<n>', '--json', '<fields>'],
    [...issues, `parent-issue:${repo}#<n>`, '--json', '<fields>'],
    [...issues, '<n> in:body', '--json', '<fields>'],
    ['gh', 'pr', 'list', '--state', 'all', '--limit', '100', '--search', '<n>', '--json', '<fields>'],
    ['gh', 'pr', 'view', '<n>', '--json', '<fields>'],
    releases,
    ...(releasesRepo === null ? [] : [[...releases, '--repo', releasesRepo]]),
    ['git', 'ls-remote', '--heads', 'origin'],
    ['git', 'fetch', 'origin', '--tags'],
    ['git', 'log', '--oneline', 'origin/<branch>..origin/<branch>'],
    ['git', 'tag', '--contains', '<commit>'],
    ['git', 'branch', '-vv'],
    ['git', 'worktree', 'list'],
    ['node', syncScript, String(idea), '--preview'],
  ]
}

const IDEA_LABELS = ['idea', ...IDEA_STATUSES.map(status => `idea:${status}`)]

// The write commands of the tracker doc's "Set status", for one move.
export const statusCommands = ({ idea, to }: StatusChange, { statuses, isOpen }: IdeaState, labels: readonly string[]): Command[] => {
  const id = String(idea)
  const label = `idea:${to}`

  return [
    ['gh', 'label', 'list', '--search', 'idea'],
    // The tracker doc has every missing Idea label made before the first write.
    ...IDEA_LABELS.filter(name => !labels.includes(name)).map(name => ['gh', 'label', 'create', name]),
    ['gh', 'issue', 'edit', id, ...statuses.filter(one => one !== to).flatMap(one => ['--remove-label', `idea:${one}`]), '--add-label', label],
    // Closing one that is closed does nothing, and the tracker doc says so.
    ...(isClosingStatus(to) ? [['gh', 'issue', 'close', id, '--reason', 'completed']] : isOpen ? [] : [['gh', 'issue', 'reopen', id]]),
  ]
}

// The triage label to-spec and to-tickets give everything they publish. A repo
// without it gets the same command without the label.
const READY = 'ready-for-agent'

// What approving a board of tickets lets one turn of a groom run write: the
// tracker doc's commands that publish each ticket, blockers first, with its
// body from the file `bodyFile` names and as many blockers as the board gives
// it, then the move to `has-tickets`, then the Idea's link to its tickets.
// An Idea that links a spec gets its tickets as the spec's sub-issues and no
// link of its own, as to-tickets-idea says. The numbers the tickets get are
// the only words left open.
export const ticketCommands = (
  tickets: readonly ProposedTicket[],
  bodyFile: (ticket: ProposedTicket) => string,
  change: StatusChange,
  idea: IdeaState & { base: { title: string; body: string } },
  labels: readonly string[],
): Command[] => {
  const ordered = [...tickets].sort((one, other) => one.wave - other.wave)
  const parents = idea.linked.length === 0 ? [[]] : idea.linked.map(spec => ['--parent', String(spec)])
  const creates = ordered.flatMap(ticket => {
    const base = ['gh', 'issue', 'create', '--title', literal(ticket.title), '--body-file', literal(bodyFile(ticket))]
    const blocked = ticket.blockedBy.length === 0 ? [] : ['--blocked-by', ticket.blockedBy.map(() => '<n>').join(',')]

    return parents.flatMap(parent => [
      [...base, ...parent, '--label', READY, ...blocked],
      [...base, ...parent, ...blocked],
    ])
  })
  const link = idea.linked.length === 0 ? [linkCommand(change.idea, idea.base, ordered.length)] : []

  return [...creates, ...statusCommands(change, idea, labels), ...link]
}

// The tracker doc's edit that sets an Idea's Linked line to `count` Issues,
// their numbers left open, keeping the rest of its title and body as read.
const linkCommand = (id: number, { title, body }: { title: string; body: string }, count: number): Command => {
  const numbers = Array.from({ length: count }, () => '#<n>').join(', ')
  const line = /^Linked:.*$/m
  const linkedBody = line.test(body) ? body.split(line).map(literal).join(`Linked: ${numbers}`) : `Linked: ${numbers}\n${literal(body)}`

  return ['gh', 'issue', 'edit', String(id), '--title', literal(title), '--body', linkedBody]
}

// What approving a spec draft lets one turn of a groom run write: the
// tracker doc's commands that publish the spec from the file `bodyFile`
// names, with the triage label to-spec gives it, then the move to
// `has-spec`, then the Idea's link to the spec. The number the spec gets is
// the only word left open.
export const specCommands = (
  spec: SpecDraft,
  bodyFile: string,
  change: StatusChange,
  idea: IdeaState & { base: { title: string; body: string } },
  labels: readonly string[],
): Command[] => {
  const base = ['gh', 'issue', 'create', '--title', literal(spec.title), '--body-file', literal(bodyFile)]

  return [[...base, '--label', READY], base, ...statusCommands(change, idea, labels), linkCommand(change.idea, idea.base, 1)]
}

// A status change of the Idea the run is about. Whether the Idea really has
// the status it is said to have is checked against GitHub in runs.ts.
const statusChange = ({ idea }: SkillTarget): ChangeFormat => ({
  about: 'The status move this question proposes: the Idea, the status it carries now (null when it carries none, or several) and the new one.',
  schema: {
    type: 'object',
    properties: {
      idea: { type: 'integer', const: idea },
      from: { anyOf: [{ type: 'null' }, { type: 'string', enum: IDEA_STATUSES }] },
      to: { type: 'string', enum: IDEA_STATUSES.filter(one => one !== 'rejected' && one !== 'planning') },
    },
    required: ['idea', 'from', 'to'],
    additionalProperties: false,
  },
  parse: raw => {
    const from = statusOf(raw.from)
    const to = statusOf(raw.to)
    const isKnown = (from !== null || raw.from === null) && to !== null && to !== 'rejected' && to !== 'planning'

    return idea !== null && raw.idea === idea && isKnown && from !== to ? { kind: 'idea-status', idea, from, to } : null
  },
})

// Where a glossary or an ADR may be, from the project root: GLOSSARY.md or
// GLOSSARY-MAP.md in any folder, or a numbered ADR in a folder named adr.
// Every part of the path is plain: no `..`, no drive, no `.git`.
const PART = /^[A-Za-z0-9_][A-Za-z0-9._-]*$|^\.[A-Za-z0-9_][A-Za-z0-9._-]*$/
const ADR = /^\d{4}-[a-z0-9][a-z0-9-]*\.md$/

export const isDocPath = (path: string): boolean => {
  const parts = path.split('/')
  const name = parts.at(-1) ?? ''
  const isPlain = parts.every(part => PART.test(part) && part.toLowerCase() !== '.git')

  return isPlain && (name === 'GLOSSARY.md' || name === 'GLOSSARY-MAP.md' || (parts.at(-2) === 'adr' && ADR.test(name)))
}

// An edit no larger than this is proposed whole.
const EDIT_LENGTH = 100_000

// A glossary or ADR edit. Whether its text is in the file is checked against
// the run's worktree in runs.ts.
const docEdit: ChangeFormat = {
  about: 'The glossary or ADR edit this question proposes: the file, the exact text it replaces (once in the file; empty for a new file) and the text that replaces it.',
  schema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'From the project root, with forward slashes, such as GLOSSARY.md or docs/adr/0003-offline-first.md.' },
      before: { type: 'string' },
      after: { type: 'string' },
    },
    required: ['path', 'before', 'after'],
    additionalProperties: false,
  },
  parse: ({ path, before, after, ...rest }) =>
    Object.keys(rest).length === 0 &&
    typeof path === 'string' &&
    typeof before === 'string' &&
    typeof after === 'string' &&
    before !== after &&
    before.length + after.length <= EDIT_LENGTH &&
    isDocPath(path)
      ? { kind: 'doc-edit', path, before, after }
      : null,
}

// For a skill that proposes no change: whatever it proposes is refused.
export const NO_CHANGE: ChangeFormat = { about: 'This skill proposes no change.', schema: { type: 'null' }, parse: () => null }

// Clicking Groom is the yes to moving an Idea that grooming starts on to
// `grooming`, as /groom-idea does first; one in it, or past it, keeps its status.
const toGrooming = ({ idea }: SkillTarget, state: IdeaState): StatusChange | null => {
  const from = singleStatus(state)

  return idea !== null && (from === 'new' || from === 'planning') ? { kind: 'idea-status', idea, from, to: 'grooming' } : null
}

// What /setup-dev-skills runs while it explores the project: its remote and
// repo, its labels, and whether the folder is clean. Nothing here writes
// (no `gh api`, which can): the label creates, `git init` and `git remote
// add` it may need wait for an approved draft (#97). Files it reads with the
// harness's own read tools.
const setupReadCommands = (): Command[] => [
  ['git', 'remote', '-v'],
  ['git', 'remote', 'get-url', 'origin'],
  ['git', 'rev-parse', '--is-inside-work-tree'],
  ['git', 'status', '--porcelain'],
  ['gh', 'repo', 'view'],
  ['gh', 'repo', 'view', '--json', '<fields>'],
  ['gh', 'label', 'list'],
  ['gh', 'label', 'list', '--limit', '200', '--json', '<fields>'],
  ['gh', 'label', 'list', '--search', 'idea'],
  ['gh', 'label', 'list', '--search', 'idea', '--json', '<fields>'],
  ['gh', 'release', 'list', '--limit', '100', '--json', '<fields>'],
  ['glab', 'repo', 'view'],
  ['glab', 'label', 'list'],
]

export const SKILLS = {
  check: {
    skill: 'check-idea',
    args: ({ idea }) => String(idea),
    reply: CHECK_REPLY,
    readCommands: ideaReadCommands,
    readSkills: [],
    change: statusChange,
    writeCommands: statusCommands,
    writeSkills: ['set-idea-status'],
    startChange: () => null,
    branch: null,
    follows: [],
  },
  // /groom-idea, Round by Round, in a worktree of its own. What it writes
  // comes from the user's clicks: Groom moves the Idea to `grooming`, and each
  // accepted glossary or ADR edit is written to the worktree by the server.
  groom: {
    skill: 'groom-idea',
    args: ({ idea }) => String(idea),
    reply: GROOM_REPLY,
    readCommands: ideaReadCommands,
    readSkills: ['grilling', 'domain-modeling'],
    change: () => docEdit,
    writeCommands: statusCommands,
    writeSkills: ['set-idea-status'],
    startChange: toGrooming,
    branch: idea => `groom/idea-${idea}`,
    follows: [],
    stage: 'rounds',
  },
  // Build it: implements the Idea from its spec and tickets, or from the Idea
  // alone, with the chain the terminal follows (as ideaCommands in derive.ts
  // names it). It goes on from grooming, in a conversation of its own.
  build: {
    skill: ({ linked }) => implementSkill(linked),
    args: ({ idea }) => String(idea),
    reply: BUILD_REPLY,
    readCommands: () => [],
    readSkills: [],
    change: () => NO_CHANGE,
    writeCommands: () => [],
    writeSkills: [],
    // Build it is the yes to Build, and to nothing else: the skill moves the
    // Idea itself, as the user's own permission rules let it.
    startChange: () => null,
    branch: idea => `build/idea-${idea}`,
    follows: ['groom'],
    stage: 'build',
    tools: 'own',
    // On Codex its shell can't yet run under the same guard through app-server.
    harnesses: ['claude'],
  },
  // /setup-dev-skills, for the project, from its Status page: the skill's
  // questions as Rounds, its findings in the Side chat. It is the user's own
  // slash command on Claude, so its disable-model-invocation flag doesn't
  // stop it; Codex reads its SKILL.md.
  setup: {
    about: 'project',
    skill: 'setup-dev-skills',
    args: () => '',
    reply: SETUP_REPLY,
    readCommands: setupReadCommands,
    readSkills: [],
    change: () => NO_CHANGE,
    writeCommands: () => [],
    writeSkills: [],
    startChange: () => null,
    branch: null,
    follows: [],
  },
} satisfies SkillRegistry

// The skill an entry runs for the Idea as it is.
export const skillOf = (entry: SkillEntry, idea: IdeaState): string => (typeof entry.skill === 'string' ? entry.skill : entry.skill(idea))

export const isRunnable = (name: unknown, skills: SkillRegistry = SKILLS): name is string => typeof name === 'string' && Object.hasOwn(skills, name)
