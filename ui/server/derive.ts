// Derived views: pure functions over what git and gh returned, so the HTTP
// API tests check them through the server without reaching in here.

import { isClosingStatus } from './shared.ts'
import type {
  Branch,
  Idea,
  IdeaPr,
  IdeaStatus,
  Issue,
  IssueKind,
  PR,
  ReleaseTickets,
  StepState,
  TestSummary,
  TicketRow,
  TicketStatus,
  Track,
} from './types.ts'

export const IDEA_STATUSES: readonly IdeaStatus[] = [
  'new',
  'planning',
  'grooming',
  'has-spec',
  'has-tickets',
  'development',
  'uat',
  'done',
  'shipped',
  'rejected',
]

export const ACTIVE_IDEA: ReadonlySet<IdeaStatus> = new Set(['new', 'planning', 'grooming', 'has-spec', 'has-tickets'])

const linkedNumbers = (body: string): number[] => {
  const line = body.match(/^Linked:(.*)$/m)?.[1] ?? ''

  return [...line.matchAll(/#(\d+)/g)].map(match => Number(match[1]))
}

// An Issue labelled `idea`, read as an Idea; null for any other Issue.
export const ideaOf = (issue: Issue): Omit<Idea, 'track' | 'prs' | 'commands'> | null => {
  if (!issue.labels.includes('idea')) {
    return null
  }

  const label = issue.labels.find(name => name.startsWith('idea:'))?.slice('idea:'.length)
  const status: IdeaStatus = IDEA_STATUSES.find(one => one === label) ?? 'merged'
  const body = issue.body.replace(/\r\n/g, '\n')
  const lines = body.split('\n')
  const head = lines.findIndex(line => !/^(Score|Linked|Added):/.test(line))

  return {
    id: issue.number,
    name: issue.title,
    status,
    score: Number(body.match(/^Score:\s*(\d+)/m)?.[1] ?? 0),
    linked: linkedNumbers(body),
    description: (head === -1 ? '' : lines.slice(head).join('\n')).trim(),
    added: body.match(/^Added:\s*(\d{4}-\d{2}-\d{2})/m)?.[1] ?? issue.createdAt.slice(0, 10),
    base: { title: issue.title, body: issue.body },
  }
}

// Ideas by Score, the oldest first on a tie: /view-ideas's order.
export const sortIdeas = <T extends { score: number; added: string; id: number }>(ideas: T[]): T[] =>
  [...ideas].sort((a, b) => b.score - a.score || a.added.localeCompare(b.added) || a.id - b.id)

// A ticket is an Issue an Idea links, a spec, a ticket of one, or one
// marked ready for an agent; anything else not an Idea is "other".
export const issueKind = (issue: Issue, linkedFromIdeas: ReadonlySet<number>): IssueKind => {
  if (issue.labels.includes('idea')) {
    return 'idea'
  }

  if (
    linkedFromIdeas.has(issue.number) ||
    /^Spec:/.test(issue.title) ||
    /^(Part of #\d+|## Parent)/m.test(issue.body) ||
    issue.labels.includes('ready-for-agent')
  ) {
    return 'ticket'
  }

  return 'other'
}

// The Issues a PR closes: its closing references, and "Closes / Fixes /
// Resolves #n" in its title or body.
export const closedBy = (pr: { closes: number[]; title: string; body: string }): number[] => [
  ...new Set([
    ...pr.closes,
    ...[...`${pr.title}\n${pr.body}`.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+#(\d+)/gi)].map(match =>
      Number(match[1]),
    ),
  ]),
]

const namesNumber = (text: string, n: number): boolean => new RegExp(`(^|[^\\w])#${n}(?!\\d)`).test(text)
const branchNames = (branch: string, n: number): boolean => new RegExp(`(^|\\D)${n}(\\D|$)`).test(branch)

const stateRank = (pr: PR): number => (pr.state === 'MERGED' ? 3 : pr.state === 'OPEN' ? 2 : 1)

// Every PR that closes #n or names it in its title, body or branch, the
// furthest along first: merged, open, closed.
export const prsNaming = (prs: readonly PR[], n: number): PR[] =>
  prs
    .filter(
      pr => pr.closes.includes(n) || namesNumber(`${pr.title}\n${pr.body}`, n) || branchNames(pr.headRefName, n),
    )
    .sort((a, b) => stateRank(b) - stateRank(a) || b.number - a.number)

const IDEA_TRACK = [
  { key: 'new', label: 'New' },
  { key: 'grooming', label: 'Grooming' },
  { key: 'has-spec', label: 'Has spec' },
  { key: 'has-tickets', label: 'Has tickets' },
  { key: 'development', label: 'Development' },
  { key: 'uat', label: 'UAT' },
  { key: 'done', label: 'Done' },
  { key: 'shipped', label: 'Shipped' },
] as const

// Where an Idea sits in New → Grooming → Has spec → Has tickets →
// Development → UAT → Done → Shipped. Done is a finished step, not a current one:
// a project with no releases stops there. Has spec is skipped when tickets came straight from
// grooming (a has-tickets Idea linking more than one Issue).
export const ideaTrack = (status: IdeaStatus, linked: readonly number[]): Track => {
  const shown = status === 'planning' ? 'grooming' : status

  if (shown === 'rejected' || shown === 'merged') {
    return {
      steps: IDEA_TRACK.map(({ label }) => ({ label, state: 'todo' as const })),
      exit: shown === 'rejected' ? { text: 'Rejected', tone: 'bad' } : { text: 'Merged away', tone: 'muted' },
    }
  }

  const at = IDEA_TRACK.findIndex(step => step.key === shown)
  const isSpecSkipped = shown === 'has-tickets' && linked.length > 1
  const stateOf = (index: number): StepState => {
    if (index < at || (index === at && isClosingStatus(shown))) {
      return IDEA_TRACK[index]?.key === 'has-spec' && isSpecSkipped ? 'skipped' : 'done'
    }

    return index === at ? 'current' : 'todo'
  }

  return { steps: IDEA_TRACK.map(({ label }, index) => ({ label, state: stateOf(index) })), exit: null }
}

const ISSUE_TRACK = ['Filed', 'Branch', 'Pull request', 'Review', 'Merged', 'Closed', 'Shipped']

// Where an Issue sits in Filed → Branch → Pull request → Review → Merged →
// Closed → Shipped. A step a closed Issue never reached is skipped, except
// Shipped, which its label marks and which may still come; closed as not
// planned dims the track.
export const issueTrack = (issue: Issue, pr: PR | undefined, branches: readonly Branch[]): Track => {
  const isClosed = issue.state !== 'OPEN'

  if (isClosed && issue.stateReason === 'NOT_PLANNED') {
    return {
      steps: ISSUE_TRACK.map((label, index) => ({ label, state: index === 0 ? 'done' : 'todo' })),
      exit: { text: 'Closed: not planned', tone: 'muted' },
    }
  }

  const hasBranch = pr !== undefined || branches.some(branch => branchNames(branch.name, issue.number))
  const reached = [
    true,
    hasBranch,
    pr !== undefined,
    pr?.reviewDecision === 'APPROVED' || pr?.state === 'MERGED',
    pr?.state === 'MERGED',
    isClosed,
    isClosed && issue.labels.includes('shipped'),
  ]
  const firstOpen = reached.indexOf(false)

  return {
    steps: ISSUE_TRACK.map((label, index): { label: string; state: StepState } => {
      if (reached[index] === true) {
        return { label, state: 'done' }
      }

      if (isClosed) {
        return { label, state: label === 'Shipped' ? 'todo' : 'skipped' }
      }

      return { label, state: index === firstOpen ? 'current' : 'todo' }
    }),
    exit: null,
  }
}

// The PRs working on an Idea: any PR naming the Idea or one of its linked
// spec and tickets; open first, then merged, then closed.
export const prsForIdea = (prs: readonly PR[], id: number, linked: readonly number[]): IdeaPr[] => {
  const found = new Map<number, { pr: PR; via: number[] }>()

  for (const n of [id, ...linked]) {
    for (const pr of prsNaming(prs, n)) {
      const entry = found.get(pr.number) ?? { pr, via: [] }

      if (!entry.via.includes(n)) {
        entry.via.push(n)
      }

      found.set(pr.number, entry)
    }
  }

  const rank = (pr: PR): number => (pr.state === 'OPEN' ? 3 : pr.state === 'MERGED' ? 2 : 1)

  return [...found.values()]
    .sort((a, b) => rank(b.pr) - rank(a.pr) || b.pr.number - a.pr.number)
    .map(({ pr, via }) => ({ number: pr.number, via }))
}

// The skill that builds an Idea: through its spec when it links one,
// else from the Idea alone.
export const implementSkill = (linked: readonly number[]): 'implement-spec-idea' | 'implement-idea' => (linked.length === 1 ? 'implement-spec-idea' : 'implement-idea')

// The skill commands that move an Idea on, offered to copy; status changes
// and merges stay with their skills.
export const ideaCommands = (id: number, status: IdeaStatus, linked: readonly number[]): string[] => {
  switch (status) {
    case 'new':
      return [`/groom-idea ${id}`, `/reject-idea ${id}`, `/merge-ideas ${id} <other ids>`]
    case 'planning':
    case 'grooming':
      return [`/to-spec-idea ${id}`, `/to-tickets-idea ${id}`, `/implement-idea ${id}`, `/reject-idea ${id}`]
    case 'has-spec':
      return [`/to-tickets-idea ${id}`, `/implement-idea ${id}`, `/reject-idea ${id}`]
    case 'has-tickets':
      return [`/${implementSkill(linked)} ${id}`, `/reject-idea ${id}`]
    case 'development':
      return [`/${implementSkill(linked)} ${id}`]
    // From `uat`, plan the acceptance test, or build again, which takes the
    // Idea back to `development`.
    case 'uat':
      return [`/to-uat-plan-idea ${id}`, `/${implementSkill(linked)} ${id}`]
    default:
      return []
  }
}

// The tickets a PR merged since the last release completed. The last
// release is the newest release in the project's releases repo, else the
// newest tag on the default branch; none counts from the start.
export const releaseTickets = (
  prs: readonly PR[],
  issues: readonly Issue[],
  ideas: readonly { id: number; linked: number[] }[],
  kindOf: (issue: Issue) => IssueKind,
  since: { tag: string; date: string } | null,
): ReleaseTickets => {
  const after = since === null ? '' : new Date(since.date).toISOString()
  const merged = prs
    .filter(pr => pr.state === 'MERGED' && pr.mergedAt !== null && new Date(pr.mergedAt).toISOString() > after)
    .sort((a, b) => (b.mergedAt ?? '').localeCompare(a.mergedAt ?? ''))
  const rows: ReleaseTickets['rows'] = []

  for (const pr of merged) {
    for (const n of closedBy(pr)) {
      const issue = issues.find(one => one.number === n && one.state === 'CLOSED')

      if (issue === undefined || rows.some(row => row.issue === n)) {
        continue
      }

      rows.push({
        issue: n,
        kind: issue.labels.includes('bug') ? 'bug' : kindOf(issue) === 'ticket' ? 'ticket' : 'other',
        pr: pr.number,
        mergedAt: pr.mergedAt ?? '',
        idea: ideas.find(idea => idea.linked.includes(n))?.id ?? null,
      })
    }
  }

  return {
    since,
    rows,
    merged: merged.length,
    untracked: merged.filter(pr => closedBy(pr).length === 0).map(pr => pr.number),
  }
}

// What GitHub's native sub-issues and issue dependencies say about an Issue;
// missing when the tracker has none, or they couldn't be read.
export type NativeLink = { children: number[]; blockedBy: number[] }
export type NativeLinks = ReadonlyMap<number, NativeLink>

const numbersIn = (text: string): number[] => [...text.matchAll(/#(\d+)/g)].map(match => Number(match[1]))

// The text under a `## <heading>` up to the next `## ` heading, or ''.
const section = (body: string, heading: string): string =>
  body.replace(/\r\n/g, '\n').match(new RegExp(`^##\\s+${heading}[^\\n]*\\n([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`, 'im'))?.[1] ?? ''

// A child names its parent with `Part of #n` or a `## Parent` section.
export const bodyParents = (body: string): number[] => {
  const partOf = [...body.matchAll(/^Part of #(\d+)/gm)].map(match => Number(match[1]))

  return [...new Set([...partOf, ...numbersIn(section(body, 'Parent'))])]
}

// Blockers written in the body: a `Blocked by: #n, #m` line or a `## Blocked by` section.
const bodyBlockers = (body: string): number[] => {
  const line = [...body.matchAll(/^Blocked by:(.*)$/gim)].flatMap(match => numbersIn(match[1] ?? ''))

  return [...line, ...numbersIn(section(body, 'Blocked by'))]
}

const unique = (numbers: readonly number[]): number[] => [...new Set(numbers)].sort((a, b) => a - b)

// Waves over the blocking edges between `tickets`: wave 1 has no blocker
// among them, each later wave only blockers in earlier ones. When only
// cycles are left, the tickets on one share the next wave, and what they
// block follows after.
const wavesOf = (tickets: readonly number[], blockers: (n: number) => readonly number[]): Map<number, number> => {
  const wave = new Map<number, number>()
  let unplaced = [...tickets]
  let current = 0

  while (unplaced.length > 0) {
    current += 1
    const ready = unplaced.filter(n =>
      blockers(n).every(blocker => !tickets.includes(blocker) || (wave.get(blocker) ?? current) < current),
    )

    // A ticket on a cycle reaches itself through unplaced blockers.
    const onCycle = (start: number): boolean => {
      const seen = new Set<number>()
      const walk = (n: number): boolean =>
        blockers(n).some(blocker => {
          if (blocker === start) {
            return true
          }

          if (!unplaced.includes(blocker) || seen.has(blocker)) {
            return false
          }

          seen.add(blocker)

          return walk(blocker)
        })

      return walk(start)
    }
    const cycles = ready.length > 0 ? [] : unplaced.filter(onCycle)
    const placed = ready.length > 0 ? ready : cycles.length > 0 ? cycles : unplaced

    placed.forEach(n => wave.set(n, current))
    unplaced = unplaced.filter(n => !placed.includes(n))
  }

  return wave
}

// An Idea's tickets in implementation order: by wave, then by number. A
// linked Issue with children is a spec and stands for them; so is one titled
// `Spec:`, or the only link of an Idea that has a spec, while it has none.
export const ideaTickets = (
  idea: { status: IdeaStatus; linked: readonly number[] },
  issues: readonly Issue[],
  prs: readonly PR[],
  branches: readonly Branch[],
  native: NativeLinks,
): { specs: number[]; rows: TicketRow[] } => {
  const issueOf = (n: number) => issues.find(one => one.number === n)
  const specs: number[] = []
  const linkedTickets: number[] = []

  for (const n of idea.linked) {
    const children = unique([
      ...(native.get(n)?.children ?? []),
      ...issues.filter(one => bodyParents(one.body).includes(n)).map(one => one.number),
    ])
    const isSpec =
      children.length > 0 || /^Spec:/.test(issueOf(n)?.title ?? '') || (idea.status === 'has-spec' && idea.linked.length === 1)

    if (isSpec) {
      specs.push(n)
    }

    linkedTickets.push(...(isSpec ? children : [n]))
  }

  const tickets = unique(linkedTickets)
  const blockersOf = (n: number) => unique([...(native.get(n)?.blockedBy ?? []), ...bodyBlockers(issueOf(n)?.body ?? '')])
  const waves = wavesOf(tickets, blockersOf)

  const statusOf = (n: number, closing: readonly PR[]): TicketStatus => {
    const issue = issueOf(n)

    if (issue?.state === 'CLOSED') {
      return issue.stateReason === 'NOT_PLANNED' ? 'dropped' : 'done'
    }

    if (closing.some(pr => pr.state === 'OPEN')) {
      return 'in-review'
    }

    if (closing.length > 0 || branches.some(branch => branchNames(branch.name, n))) {
      return 'in-progress'
    }

    return blockersOf(n).some(blocker => issueOf(blocker)?.state === 'OPEN') ? 'blocked' : 'ready'
  }

  const rows = tickets.map((n): TicketRow => {
    const closing = prs.filter(pr => pr.state !== 'CLOSED' && pr.closes.includes(n)).sort((a, b) => b.number - a.number)

    return {
      issue: n,
      title: issueOf(n)?.title ?? '',
      wave: waves.get(n) ?? 1,
      status: statusOf(n, closing),
      blockedBy: blockersOf(n),
      prs: closing.map(pr => pr.number),
    }
  })

  return { specs, rows: rows.sort((a, b) => a.wave - b.wave || a.issue - b.issue) }
}

const attr = (tag: string, name: string): string | undefined =>
  tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]?.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

// Totals and failures from JUnit-style XML reports: each <testcase> counts
// once, failing on a <failure> or <error> inside it, skipped on <skipped>.
export const parseJunit = (reports: readonly string[], run: { title: string; at: string }): TestSummary | null => {
  const cases = reports.flatMap(xml => [
    ...xml.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g),
  ])

  if (cases.length === 0) {
    return null
  }

  let passed = 0
  let skipped = 0
  const failures: TestSummary['failures'] = []

  for (const [, tag = '', inner = ''] of cases) {
    if (/<(failure|error)\b/.test(inner)) {
      const name = attr(tag, 'name') ?? '(unnamed)'
      const group = attr(tag, 'classname')

      failures.push({ name: group === undefined || group === '' ? name : `${group} › ${name}`, file: attr(tag, 'file') ?? '' })
    } else if (/<skipped\b/.test(inner)) {
      skipped += 1
    } else {
      passed += 1
    }
  }

  return { total: cases.length, passed, failed: failures.length, skipped, run: run.title, at: run.at, failures }
}
