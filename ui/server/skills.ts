// The fixed list of skills the UI can run. The browser names an entry and an
// Idea; everything a run may do is decided here.

import { join } from 'node:path'

import type { Command } from './commands.ts'
import type { ChangeFormat } from './reply.ts'
import type { IdeaStatus, RunnableSkill } from './types.ts'

export type SkillTarget = {
  idea: number
  // The project's repo as `owner/name`, and the one it publishes releases to
  // when that is another.
  repo: string
  releasesRepo: string | null
  pluginRoot: string
}

type Entry = {
  // The plugin's skill.
  skill: string
  args: (target: SkillTarget) => string
  // What a turn may run until the user accepts a proposal: nothing here writes.
  readCommands: (target: SkillTarget) => Command[]
  change: (target: SkillTarget) => ChangeFormat
}

const STATUSES: readonly IdeaStatus[] = ['new', 'planning', 'grooming', 'has-spec', 'has-tickets', 'development', 'done', 'shipped', 'rejected']

const statusOf = (raw: unknown): IdeaStatus | null => STATUSES.find(one => one === raw) ?? null

// The commands under "On GitHub" in /check-idea's SKILL.md; keep the two in
// step. No `gh api`: the same command can write.
const ideaReadCommands = ({ idea, repo, releasesRepo, pluginRoot }: SkillTarget): Command[] => {
  const issues = ['gh', 'issue', 'list', '--state', 'all', '--limit', '200', '--search']
  const releases = ['gh', 'release', 'list', '--limit', '100', '--json', '<fields>']
  const syncScript = join(pluginRoot, 'skills', 'engineering', 'sync-shipped', 'scripts', 'sync-shipped.mjs').replaceAll('\\', '/')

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

// A status change of the Idea the run is about. Whether the Idea really has
// the status it is said to have is not known here.
const statusChange = ({ idea }: SkillTarget): ChangeFormat => ({
  about: 'The status move this question proposes: the Idea, the status it carries now (null when it carries none, or several) and the new one.',
  schema: {
    type: 'object',
    properties: {
      idea: { type: 'integer', const: idea },
      from: { anyOf: [{ type: 'null' }, { type: 'string', enum: STATUSES }] },
      to: { type: 'string', enum: STATUSES.filter(one => one !== 'rejected' && one !== 'planning') },
    },
    required: ['idea', 'from', 'to'],
    additionalProperties: false,
  },
  parse: raw => {
    const from = statusOf(raw.from)
    const to = statusOf(raw.to)
    const isKnown = (from !== null || raw.from === null) && to !== null && to !== 'rejected' && to !== 'planning'

    return raw.idea === idea && isKnown && from !== to ? { kind: 'idea-status', idea, from, to } : null
  },
})

export const SKILLS: Record<RunnableSkill, Entry> = {
  check: {
    skill: 'check-idea',
    args: ({ idea }) => String(idea),
    readCommands: ideaReadCommands,
    change: statusChange,
  },
}

export const isRunnable = (name: unknown): name is RunnableSkill => typeof name === 'string' && Object.hasOwn(SKILLS, name)
