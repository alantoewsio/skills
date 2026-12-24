// The shapes the dev-skills UI server returns, shared with the browser client.
// Type-only: nothing here runs.

export type Branch = {
  name: string
  upstream: string | null
  gone: boolean
  ahead: number
  behind: number
  date: string
  subject: string
}

export type Commit = { sha: string; author: string; date: string; subject: string }

export type Run = {
  id: number
  name: string
  status: string
  conclusion: string
  headBranch: string
  createdAt: string
  displayTitle: string
}

export type Comment = { author: string; createdAt: string; body: string }
export type Review = { author: string; state: string; submittedAt: string; body: string }
export type LineComment = { path: string; line: number; author: string; body: string; createdAt: string }

export type PrState = 'OPEN' | 'CLOSED' | 'MERGED'

export type PR = {
  number: number
  title: string
  state: PrState
  author: string
  headRefName: string
  baseRefName: string
  createdAt: string
  updatedAt: string
  mergedAt: string | null
  additions: number
  deletions: number
  changedFiles: number
  reviewDecision: string
  isDraft: boolean
  labels: string[]
  body: string
  // The Issues it closes: GitHub's closing references, else "Closes #n" in its text.
  closes: number[]
}

// What only the PR's own page needs, read when it is opened.
export type PrDetail = {
  number: number
  comments: Comment[]
  reviews: Review[]
  files: { path: string; additions: number; deletions: number }[]
  lineComments: LineComment[]
  diff: string
}

export type Issue = {
  number: number
  title: string
  state: 'OPEN' | 'CLOSED'
  stateReason: string
  labels: string[]
  createdAt: string
  updatedAt: string
  author: string
  body: string
  comments: number
}

export type Label = { name: string; color: string; description: string }

export type StepState = 'done' | 'current' | 'todo' | 'skipped'
export type Track = {
  steps: { label: string; state: StepState }[]
  exit: { text: string; tone: 'bad' | 'muted' } | null
}

export type IdeaStatus =
  | 'new'
  | 'planning'
  | 'grooming'
  | 'has-spec'
  | 'has-tickets'
  | 'development'
  | 'uat'
  | 'done'
  | 'shipped'
  | 'rejected'
  // A closed Idea with no status label was merged into another.
  | 'merged'

export type IdeaPr = { number: number; via: number[] }

export type Idea = {
  id: number
  name: string
  status: IdeaStatus
  score: number
  linked: number[]
  description: string
  added: string
  // The issue's title and body as read, sent back with an edit to refuse a
  // save over a change made since the form opened.
  base: { title: string; body: string }
  track: Track
  prs: IdeaPr[]
  // The skill commands that move it on, to copy into a session.
  commands: string[]
}

export type IssueKind = 'idea' | 'ticket' | 'other'

export type IssueView = Issue & {
  kind: IssueKind
  // The PR working on it: merged beats open beats closed.
  pr: number | null
  // An Issue that is an Idea shows the Idea's track instead.
  track: Track
}

export type TicketStatus = 'done' | 'dropped' | 'in-review' | 'in-progress' | 'blocked' | 'ready'

export type TicketRow = {
  issue: number
  title: string
  // 1 for a ticket nothing in the Idea blocks; a ticket in a blocking cycle
  // sits in one wave after all the others.
  wave: number
  status: TicketStatus
  blockedBy: number[]
  // The open or merged PRs that close it, newest first.
  prs: number[]
}

// An Idea's tickets, read when its page opens: the Issues it links, with a
// linked spec standing for its children.
export type IdeaTickets = { specs: number[]; rows: TicketRow[] }

export type ReleaseRow = { issue: number; kind: string; pr: number; mergedAt: string; idea: number | null }

export type ReleaseTickets = {
  since: { tag: string; date: string } | null
  rows: ReleaseRow[]
  merged: number
  untracked: number[]
}

// How many Ideas and Issues merged or shipped without their status saying
// so yet; when that couldn't be worked out, no count and why.
export type Waiting = { count: number; problem: null } | { count: null; problem: string }

export type TestSummary = {
  total: number
  passed: number
  failed: number
  skipped: number
  run: string
  at: string
  failures: { name: string; file: string }[]
}

export type Local = {
  path: string
  currentBranch: string
  dirtyFiles: number
  defaultBranch: { name: string; ahead: number; behind: number }
}

// One registered project as the homepage and the tabs list it.
export type ProjectSummary = {
  slug: string
  name: string
  path: string
  url: string
  missing: boolean
  lastUsedAt: string
  // How far the local default branch is behind GitHub, as of the last fetch.
  behind: { branch: string; count: number } | null
}

export type Project = ProjectSummary & {
  local: Local
  branches: Branch[]
  commits: Commit[]
  runs: Run[]
  prs: PR[]
  issues: IssueView[]
  ideas: Idea[]
  labels: Label[]
  release: ReleaseTickets
  tests: TestSummary | null
  // Why the tracker can't take Idea writes here, or null when it can.
  trackerProblem: string | null
}

// The programs a Skill run can use.
export type HarnessId = 'claude' | 'codex'

// What a run would be paid with. `other` is a token or a cloud provider.
export type Billing = 'subscription' | 'api-key' | 'other'

// The Permission modes each harness offers, by the ids its settings keep.
// Claude's are the names `--permission-mode` takes.
export type ClaudePermissionModeId = 'default' | 'acceptEdits' | 'auto' | 'bypassPermissions'
export type CodexPermissionModeId = 'ask' | 'auto-review' | 'full-access'
export type PermissionModeId = ClaudePermissionModeId | CodexPermissionModeId

// One Permission mode a harness offers a Build run: how much it may do
// without asking the user. `isDangerous`: it never asks, so the worktree
// and the sandbox are the only guards (ADR 0011).
// `unavailable`, in a harness's status: why the harness can't use it now
// (an older version, or a plan, model or setup without it). It is shown
// greyed out with that reason and can't be picked.
export type PermissionModeChoice = { id: PermissionModeId; label: string; description: string; isDangerous: boolean; unavailable?: string }

// A Build turn that couldn't run in the Permission mode asked of it, when it
// started or when the user changed it mid-turn: `mode`, the one asked;
// `used`, the one it ran in, by the harness's own name (one it reports may be
// none of its choices); `reason`, why, in words. The saved choice is left as
// it is.
export type ModeFallback = { mode: PermissionModeId; used: string; reason: string }

// A harness's Permission modes, in the order shown, and the one a project
// that saved none uses.
export type PermissionModes = { choices: readonly PermissionModeChoice[]; default: PermissionModeId }

// Whether a harness can be used, as its own status command tells it.
// `unknown`: it is installed, but its answer could not be read.
export type HarnessStatus = {
  id: HarnessId
  name: string
  permissionModes: PermissionModes
  // What the user types to sign in.
  loginCommand: string
  // What the user's paid plan with it is called, as in "Skill runs use your ...".
  planName: string
  // What to do when it is signed in with an API key, to use that plan instead.
  apiKeyHelp: string
} & ({ state: 'signed-in'; billing: Billing } | { state: 'not-installed' | 'signed-out' | 'unknown'; billing: null })

// What one scope (the machine, or a project) chose. Null is unset; a model
// of '' is the harness's own setting, chosen over the machine's model. An
// unset harness is the one installed. A Permission mode is kept per project
// only: the machine's are always null.
export type SkillRunChoices = {
  enabled: boolean | null
  harness: HarnessId | null
  models: Record<HarnessId, string | null>
  permissionModes: Record<HarnessId, PermissionModeId | null>
}

// For every project on the machine. `idleHours`: how long the server waits,
// with no requests and no Skill run working, before it stops by itself.
export type ServerSettings = { idleHours: number }

export type SkillRunSettings = {
  machine: SkillRunChoices
  project: SkillRunChoices
  // What a run in this project uses. A null model is the harness's own; a
  // null harness is the one installed, which a run picks when it starts.
  // A Permission mode the project saved none of is the harness's default.
  effective: { enabled: boolean; harness: HarnessId | null; models: Record<HarnessId, string | null>; permissionModes: Record<HarnessId, PermissionModeId> }
}

// Where a Skill run stands. `finished`, `declined` and `stopped` are final:
// the Idea can then have a new run.
export type RunState = 'working' | 'waiting' | 'interrupted' | 'failed' | 'finished' | 'declined' | 'stopped'

// A skill the UI can run, by the name the browser gives it: a name in the
// server's skill registry (skills.ts), such as 'check'.
export type RunnableSkill = string

// What accepting a question's recommended answer would write, as data. The
// page draws the proposal from this, never from the agent's text.
export type StatusChange = {
  kind: 'idea-status'
  idea: number
  // Null when the Idea carries no status, or several.
  from: IdeaStatus | null
  to: IdeaStatus
}

// An edit of a glossary or an ADR, which the server itself writes to the
// run's worktree once the user accepts it: `before`, the exact text it
// replaces, once in the file (empty for a new file), becomes `after`. The
// page shows it as a diff, so what is written is what the user saw.
export type DocEdit = { kind: 'doc-edit'; path: string; before: string; after: string }

export type Change = StatusChange | DocEdit

// An accepted edit as the server wrote it, by its question's place in the
// Round; `error` says why it couldn't be.
export type EditWritten = { at: number; path: string; error: string | null }

// `id` and `title` come with a skill whose reply format gives them, as
// grooming's does: an id such as `Q4` stays the question's across Rounds.
// A Lookup that revised the open Round marks what it changed: `new` for a
// question it added, `updated` for one it revised, whose `earlier` wordings,
// oldest first, stay to be read.
export type Question = {
  id?: string
  title?: string
  text: string
  recommended: string
  choices: string[]
  change: Change | null
  mark?: 'new' | 'updated'
  earlier?: Wording[]
}

// How a question was worded before a Lookup revised it.
export type Wording = { title?: string; text: string; recommended: string; choices: string[] }

// A Lookup: a fact-finding branch of the run, started with the Round it may
// revise. It is running while `endedAt` is null; `error` says why one ended
// without changing anything. `changes` says, for the run's next turn, what
// it changed in the Round.
// A sub-agent a turn's agent started: `label` is its description, or its
// type when it has none; `endedAt` null while it runs.
export type SubAgent = { id: string; label: string; startedAt: string; endedAt: string | null }

// `task` is what it was asked, kept so a restarted server can run it again.
export type Lookup = { id: string; label: string; task?: string; startedAt: string; endedAt: string | null; error: string | null; changes?: string }

// Every reply of an agent, whatever the skill. Its questions are one Round.
// `info`, in a reply format that has it, is the Markdown the run says that is
// no question, for the Side chat.
export type RunReply = {
  message: string
  evidence: { text: string; url: string | null }[]
  isFinished: boolean
  questions: Question[]
  info?: string
  // Grooming's end: the shared understanding, in Markdown, given in place of
  // a Round. A later reply's summary revises it; null or absent keeps it.
  summary?: string | null
  // With a summary: the layers of the Layer Stack the change touches, as
  // the summary names them, each once; and whether that is more than one,
  // a Cross-layer change, as the server judged it from them. Absent on a
  // reply without a summary, and on one saved before they were kept.
  layers?: string[]
  isCrossLayer?: boolean
  // A map-architecture turn's Architecture Model, as JSON text, for the
  // server to check and write; never saved with the reply. Absent in every
  // other reply.
  model?: string
  // A visual spec or tickets turn's diagram: the view's JSON, as text, for
  // the server to render into a page; never saved with the reply. Absent
  // in every other reply.
  diagram?: string
  // Grooming's proposed tickets, given in place of a Round when the run
  // breaks the work into tickets: the board the user approves or revises.
  // A later reply's board replaces it; null or absent keeps it.
  tickets?: ProposedTicket[] | null
  // Grooming's spec draft, given in place of a Round when the run writes the
  // spec: what the user approves or revises before it is published. A later
  // reply's draft replaces it; null or absent keeps it.
  spec?: SpecDraft | null
  // Grooming's prototype pages, written or revised in this reply, or marked
  // rejected in the Side chat. The server writes each page to the groom
  // worktree and keeps only `RunTurn.pages`: a saved reply holds no page.
  prototypes?: PrototypePage[] | null
  // A Setup run's tracker: the one the user chose for this setup, as the
  // skill names its choices, or null (or absent) before they have chosen.
  tracker?: Tracker | null
  // A Setup run's draft (#97), given in place of a Round: the files it would
  // write and the commands it would run. A later reply's draft replaces it
  // whole; null or absent keeps it.
  setupDraft?: SetupDraft | null
}

// The issue trackers /setup-dev-skills offers (local is local markdown).
export type Tracker = 'github' | 'gitlab' | 'local' | 'other'

// One file a setup draft writes: its path from the project root, its full
// new contents, and the file as it was when the draft came (null: there was
// none), which the server read so the page can show the diff. Line endings
// are `\n` in both.
export type SetupFile = { path: string; contents: string; before: string | null }

// A setup draft: its file writes, and its commands, each word for word.
export type SetupDraft = { files: SetupFile[]; commands: string[][] }

// What became of one write of an approved setup draft: a file the server
// wrote (or why it couldn't), a drafted command (whether the turn ran it,
// what it printed, and its error when it failed), or a command the turn
// tried that the draft didn't hold, refused.
export type SetupWrite =
  | { kind: 'file'; path: string; error: string | null }
  | { kind: 'command'; argv: string[]; isRun: boolean; output: string | null; error: string | null }
  | { kind: 'refused'; text: string }

// One self-contained prototype page as a reply gives it: its file name
// (`name`.html), its title, and its HTML in full; empty HTML leaves the page
// as it was written, as when it is only rejected.
export type PrototypePage = { name: string; title: string; html: string; isRejected: boolean }

// A prototype page of a turn's reply, after the server wrote it: its path
// from the worktree's root, whether its file was written this turn (not
// when only rejected), and why it couldn't be written, if so.
export type PageWritten = { name: string; title: string; path: string; isRejected: boolean; isWritten: boolean; error: string | null }

// The prototypes kept when the spec starts: every page not rejected,
// committed to `branch` and pushed, each with the link the spec gives it.
// `commit` is the branch's tip; `error` says why nothing could be kept.
export type PrototypesKept = { branch: string; pages: { name: string; title: string; url: string }[]; commit: string | null; error: string | null }

// A spec as it will be published: its Issue's title and its whole body.
export type SpecDraft = { title: string; body: string }

// The pull request that lands a grooming's accepted glossary and ADR edits,
// made by the server once the spec is published: the files it holds, the
// pull request once it is open, whether it merged, and why not when it
// didn't. A merge is never forced.
export type DocsLanding = { files: string[]; pr: { number: number; url: string } | null; isMerged: boolean; error: string | null }

// One ticket of a proposed board. `key` (T1, T2 ...) names it on the board
// until it is published; `blockedBy` names the keys that block it, and
// `wave` is worked out from them by the server: 1 for a ticket nothing
// blocks, else one more than its latest blocker.
export type ProposedTicket = { key: string; title: string; body: string; blockedBy: string[]; wave: number }

// A turn that runs one step of a groom run's later stages, rather than a
// Round: `tickets` breaks the work into a board, and `create-tickets`
// publishes the board the user approved; `spec` writes the spec draft, and
// `create-spec` publishes the draft the user approved; in a Build,
// `uat-plan` writes the UAT plan, `uat-failures` sends the steps that
// failed back to be fixed, and `fix-checks` fixes its pull request's
// failing checks (#86); in a groom run, `prototype` builds prototype pages.
// In a Setup run, `setup-writes` makes the writes of the draft the user approved.
// `map-architecture` maps the Architecture Model before a visual spec or
// tickets step, which starts by itself when it ends.
// `fix-diagram` sends a visual step's diagram back to be fixed, by itself,
// when the page's checks find problems in its JSON.
export type TurnStep = 'tickets' | 'create-tickets' | 'spec' | 'create-spec' | 'uat-plan' | 'uat-failures' | 'fix-checks' | 'prototype' | 'setup-writes' | 'map-architecture' | 'fix-diagram'
// The visual step a `map-architecture` turn maps for.
export type MappedStep = 'spec' | 'tickets'
// What became of the model a `map-architecture` turn gave: written to the
// groom worktree at `path` when `problems` is empty; else dropped, each
// problem said, the shape's or the write's.
export type ModelWritten = { path: string; problems: string[] }
// A diagram page's view: the change overlay, which the Spec stage shows, or
// the Issue board, which the Tickets stage shows.
export type DiagramView = 'overlay' | 'board'
// What became of the diagram a turn gave: its page for `view`, rewritten in
// the groom worktree unless `error` says why it couldn't be, and each
// problem the page's red banner reports on its data (none when it has none).
export type DiagramWritten = { view: DiagramView; problems: string[]; error: string | null }
// The stages of an Idea's work, as the flyout's rail shows them.
export type RunStage = 'rounds' | 'prototype' | 'spec' | 'tickets' | 'build' | 'uat'

// Tokens as a harness reports them: input (cache writes included) and
// output, with cache reads apart. No cost: that is the harness's business.
export type Tokens = { input: number; output: number; cacheRead: number }

export type StageTokens = Record<RunStage, Tokens>

// One thing the agent did: a command, a file it read, or a line it wrote.
// A command's `output` is what it printed, once it has ended, as far as the
// harness tells it; not in a file saved before it was kept.
export type RunStep = { id: string; kind: 'command' | 'tool' | 'note'; text: string; isRefused: boolean; output?: { text: string; isError: boolean } }

// `harness`: the program failed, in its own words. `reply`: it answered, but
// not in the reply format.
export type RunError = { source: 'harness' | 'reply'; message: string }

// An Idea as the server read it from GitHub.
export type IdeaState = {
  // Every status label it carries: one, unless something is wrong with it.
  statuses: IdeaStatus[]
  isOpen: boolean
  linked: number[]
}

// The user's answer to one question. Only `accepted`, on a question with a
// change, lets anything be written; `text` never does, nor does `choice`,
// which names one of the question's `choices` by its place, from 0.
export type Answer = { kind: 'accepted' } | { kind: 'choice'; choice: number } | { kind: 'text'; text: string; attachments?: Attachment[] }

// A file the user pasted or dropped into an answer or the Side chat, kept in
// the run's own data folder under `id`, which the server gave it.
export type Attachment = { id: string; name: string; type: string; size: number }

// An answer given so far. An accepted one may keep the text the user typed
// before ticking accept, hidden, to show again if they untick it; it is
// never sent, and neither are the files attached with it.
export type Draft = Answer | { kind: 'accepted'; hidden: string; attachments?: Attachment[] }

// The answers to a Round so far: null for a question without one.
export type Drafts = (Draft | null)[]

// What the server found once a turn that could write had ended. No `idea`:
// it couldn't be read, and `error` says why.
export type Written = { idea: IdeaState; error: null; isAsAccepted: boolean } | { idea: null; error: string; isAsAccepted: false }

// One harness process. A Round is named by its turn's number, from 1.
export type RunTurn = {
  startedAt: string
  endedAt: string | null
  // The answers to the turn before, one per question; null on a first turn,
  // and on one that a reply without finishing started.
  answers: Answer[] | null
  // The user's reply that left a Round open, and that Round's number.
  aside: { text: string; round: number; attachments?: Attachment[] } | null
  // The Idea as it was just before the turn, or before the turn that asked
  // the Round this one left as it was. An answer is held against it.
  before: IdeaState
  // The user accepted a change, but the Idea was no longer as it was when it
  // was proposed, so this turn only reads.
  isOutdated: boolean
  // The accepted change this turn may write; null when it can only read.
  change: StatusChange | null
  // The accepted edits the server wrote before this turn started. Not in a
  // file saved before edits were kept.
  edits?: EditWritten[]
  // Null until a turn that may write has ended.
  written: Written | null
  steps: RunStep[]
  // The agent's reply. When a turn was cut off before it made the accepted
  // change, a retry puts the reply that proposed it here, to be asked again.
  reply: RunReply | null
  // The answers given so far to this reply's questions, one per question.
  drafts: Drafts
  error: RunError | null
  // What the harness asked the user's leave for while the turn ran, in
  // order: a Build's permission prompts (ADR 0011). None on any other run.
  prompts?: PermissionPrompt[]
  // The Lookups started with this turn's Round, and the questions they
  // withdrew from it, shown greyed and never sent. Absent on a turn that
  // started none.
  lookups?: Lookup[]
  // The sub-agents the turn's harness started, from their start to their
  // end (a Build's dashboard shows those still running). Absent when none.
  agents?: SubAgent[]
  withdrawn?: Question[]
  // The stage step this turn runs; absent for a Round's turn.
  step?: TurnStep
  // On a `spec` or `tickets` turn: true when it ran the skill's visual
  // variant (Include architecture visuals). Absent when it ran the plain one.
  isVisual?: boolean
  // On a `map-architecture` turn: the visual step that starts when it ends,
  // and what became of the model it gave (absent until it ends).
  mapsFor?: MappedStep
  mapped?: ModelWritten
  // On a turn whose reply gave a diagram: what became of it.
  diagram?: DiagramWritten
  // On a `fix-diagram` turn: the visual step whose diagram it fixes. What
  // it was told is in `revise`.
  fixes?: MappedStep
  // What a `uat-failures` turn sent: the failed steps, in words; or what a
  // `fix-diagram` turn sent: the diagram's problems.
  revise?: string
  // After a `create-spec` turn that published the spec: the pull request of
  // the grooming's glossary and ADR edits; null when there were none.
  docs?: DocsLanding | null
  // The prototype pages this turn's reply wrote or rejected, in its order.
  pages?: PageWritten[]
  // On a `spec` turn: the prototypes kept on their branch before it
  // started; null when there was none to keep.
  kept?: PrototypesKept | null
  // What the turn used, sub-agents included, as far as the harness told it.
  // Not in a file saved before it was kept.
  tokens?: Tokens
  // The stage the turn's tokens count for, when it isn't its skill's own.
  stage?: RunStage
  // A Build turn whose harness couldn't use the saved Permission mode, and
  // ran in another. Absent when it ran in the saved one.
  fallback?: ModeFallback
  // On a `setup-writes` turn: what became of each write of the approved
  // draft, files first, then its commands, then any refused.
  setupWrites?: SetupWrite[]
}

// One write a permission prompt would allow: the text of `path` it would
// replace (empty for a new file or a whole-file write) and what with.
export type PromptEdit = { path: string; before: string; after: string }

// A permission prompt of a Build's harness, shown as a question to approve
// or deny. `text` says what the tool would do: the command itself, or the
// path it touches. `said` is the agent's own description of it, kept apart
// from the command; `edits` what a file write would write. Null `answer` is
// still asked.
export type PermissionPrompt = {
  id: string
  tool: string
  text: string
  said?: string
  edits?: PromptEdit[]
  askedAt: string
  answer: 'allowed' | 'denied' | null
  answeredAt: string | null
}

// A Build's own worktree: its folder, its branch, and the commit it was made
// from, which its lines are counted against.
export type BuildWorktree = { path: string; branch: string; base: string }

// The size of a Build's change: its worktree against the base, uncommitted
// edits and new files included. A removed line paired with an added one in
// the same hunk counts as changed, not as either; `at` is when it was counted.
export type BuildLines = { added: number; removed: number; changed: number; files: number; at: string }

// A Skill run as it is saved and as the page reads it.
export type SkillRun = {
  id: string
  skill: RunnableSkill
  // The Idea it is about; null for a run of a project-level entry, which is
  // about the project and no Idea (`SkillEntry.about`).
  idea: number | null
  harness: HarnessId
  // As the settings named it when the run started; null is the harness's own.
  model: string | null
  // The user agreed to this run being billed to an API key, at its start or
  // on a later turn. Asked again on no later turn of the run.
  isBillingAccepted: boolean
  // The harness's own id for the conversation, which later turns continue.
  conversation: string | null
  state: RunState
  startedAt: string
  endedAt: string | null
  turns: RunTurn[]
  // A Build's worktree, and the pull request it opened, once one is open.
  worktree?: BuildWorktree
  // `mergedAt` once Merge PR merged it (#86).
  pr?: { number: number; url: string; mergedAt?: string } | null
  // A Build's lines, counted every few seconds while it works and when each
  // of its turns ends, so the finished Build keeps them.
  lines?: BuildLines
  // What the user said in the Side chat while a turn worked, oldest first,
  // each with the number of the turn it was said during. Each is sent, in
  // order, once a turn ends with a Round open. None in a file saved before
  // it was kept.
  queued?: { text: string; round: number; attachments?: Attachment[] }[]
}

// Why a run didn't start. `off` leads to Settings; `billing` asks the user,
// who may start it anyway.
// `lookups`: Lookups of the open Round still run, so it may yet change.
// `unfinished`: the project's run of that project-level entry hasn't ended,
// and there is at most one at a time.
export type StartProblem = { reason: 'off' | 'not-ready' | 'billing' | 'idea' | 'lookups' | 'unfinished' | 'changed'; error: string }

// An Idea's latest run, if it has one, and the ended runs of its chain
// before it, oldest first. `problem` says why a saved one can't be shown.
export type RunRead = { run: SkillRun; earlier: SkillRun[]; problem: null } | { run: null; problem: string | null }

// What the page reads of an Idea's runs: the chain, and the tokens its turns
// used per stage, for the flyout's footer. No run, no tokens.
export type RunView = (RunRead & { run: SkillRun } & { tokens: StageTokens }) | (RunRead & { run: null })

// What the page reads of a project-level run: the project's one saved run of
// that entry (it has no chain, so `earlier` is always empty), and the tokens
// all its turns used, counted on their own.
export type ProjectRunView = (RunRead & { run: SkillRun } & { tokens: Tokens }) | (RunRead & { run: null })

// A project's Skill runs at a glance: the ones that haven't ended, the Ideas
// whose saved run can't be read, and when a turn that could write last ended,
// which is when the project is read again.
// Each unfinished run names its skill, the Round it is at (the one it is
// working towards, while it works) and how many of that Round's questions
// have no answer yet.
export type UnfinishedRun = { idea: number; state: RunState; skill: RunnableSkill; round: number; unanswered: number }
export type RunsOverview = { unfinished: UnfinishedRun[]; damaged: number[]; lastWriteAt: string | null }

export type ActionResult =
  | { ok: true; message: string }
  | { ok: false; error: string; stale?: { title: string; body: string; name: string; score: number } }

// A UAT plan as its pull request comment has it (the to-uat-plan skill's
// format). A ticked step passed; an unticked one with a Result line failed,
// with that line as its note; any other is still to try.
export type UatResult = 'pass' | 'fail' | null
export type UatStep = { n: number; area: string; action: string; expected: string; checks: string; result: UatResult; note: string }
export type UatPlan = { comment: number; url: string; steps: UatStep[]; covered: string[] }
// The Build's plan: null when there is none yet, or it couldn't be read,
// and then `error` says why.
export type UatRead = { plan: UatPlan | null; error: string | null }
// Build and launch (ticket #86): what the UAT stage runs to try the Build.
// The project's own `.claude/launch.json` names it, else a command saved for
// the project in the UI, else the Build's worktree's `.claude/launch.json`
// (source `build`, run only once the user confirms it). `argv` is run as it
// is, never through a shell.
export type LaunchConfig = {
  source: 'launch.json' | 'settings' | 'build'
  name: string
  argv: string[]
  // The words the Build's worktree declares, when they differ from `argv`.
  build: string[] | null
}

// The program a launch started: running, or ended with its exit code (null
// when it was stopped). `lines` are its last lines of output, oldest first.
export type Launch = { state: 'running' | 'ended'; argv: string[]; startedAt: string; endedAt: string | null; code: number | null; lines: string[] }

export type LaunchView = { config: LaunchConfig | null; launch: Launch | null }

// One check of a pull request as `gh pr checks` reports it; `bucket` is
// pass, fail, pending, skipping or cancel.
export type PrCheck = { name: string; bucket: string; link: string }

// Why Merge PR merged nothing: checks fail (each check given), still run,
// or GitHub, or reading the repo, refused.
export type MergeProblem = { reason: 'checks' | 'pending' | 'merge'; error: string; checks?: PrCheck[] }
