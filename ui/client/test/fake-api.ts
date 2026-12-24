// A fake of the UI server's API for the browser-level tests: one Idea's Skill
// run and the project's Setup run, kept in memory, changed by the same
// requests the page sends, with every request recorded. A test sets what the
// agent replies with `reply` (or `replySetup`).
import { attachmentProblem, attachmentType } from '../../server/shared.ts'
import type { HarnessId, HarnessStatus, Launch, LaunchConfig, Lookup, PermissionPrompt, PrCheck, Project, Question, RunReply, RunTurn, SkillRun, StageTokens, UatPlan, UatResult } from '../../server/types.ts'

export const SLUG = 'app'
export const IDEA = 42

export type Sent = { method: string; path: string; body: unknown }

const STATE = { statuses: ['grooming' as const], isOpen: true, linked: [] }
const AT = '2026-12-22T12:00:00.000Z'

// One turn: started from `answers` (null for the first), ended with `reply`
// (null while it works).
export const turnOf = (answers: RunTurn['answers'], reply: RunReply | null): RunTurn => ({
  startedAt: AT,
  endedAt: reply === null ? null : AT,
  answers,
  aside: null,
  before: STATE,
  isOutdated: false,
  change: null,
  written: null,
  steps: [],
  reply,
  drafts: (reply?.questions ?? []).map(() => null),
  error: null,
})

export const ask = (id: string, title: string, over: Partial<Question> = {}): Question => ({
  id,
  title,
  text: `**${title}?** More about it in [the ADR](https://example.com/adr), and a second sentence that runs on.`,
  recommended: `Yes to ${title.toLowerCase()}`,
  choices: ['No', 'Later'],
  change: null,
  ...over,
})

// A Lookup, running unless it has ended.
export const lookupOf = (id: string, label: string, startedAt = AT, endedAt: string | null = null): Lookup => ({ id, label, startedAt, endedAt, error: null })

export const roundOf = (info: string, ...questions: Question[]): RunReply => ({ message: '', evidence: [], isFinished: false, questions, info })

export const runWith = (...turns: RunTurn[]): SkillRun => ({
  id: 'run-1',
  skill: 'groom',
  idea: IDEA,
  harness: 'claude',
  model: null,
  isBillingAccepted: false,
  conversation: 'talk-1',
  state: turns.at(-1)?.reply === null ? 'working' : turns.at(-1)?.reply?.isFinished ? 'finished' : 'waiting',
  startedAt: AT,
  endedAt: null,
  turns,
})

// The harnesses, as the server lists them: Claude signed in, Codex not
// installed. Their Permission modes are the page's only source of choices.
export const HARNESSES: HarnessStatus[] = [
  {
    id: 'claude',
    name: 'Claude',
    loginCommand: 'claude auth login',
    planName: 'Claude subscription',
    apiKeyHelp: '',
    permissionModes: {
      choices: [
        { id: 'default', label: 'Ask permissions', description: 'Asks before every edit.', isDangerous: false },
        { id: 'acceptEdits', label: 'Accept edits', description: 'Edits without asking.', isDangerous: false },
        { id: 'auto', label: 'Auto', description: 'Asks only about risky actions.', isDangerous: false },
        { id: 'bypassPermissions', label: 'Bypass permissions', description: 'Never asks.', isDangerous: true },
      ],
      default: 'auto',
    },
    state: 'signed-in',
    billing: 'subscription',
  },
  {
    id: 'codex',
    name: 'Codex',
    loginCommand: 'codex login',
    planName: 'ChatGPT plan',
    apiKeyHelp: '',
    permissionModes: {
      choices: [
        { id: 'ask', label: 'Ask for approval', description: 'Asks outside the worktree.', isDangerous: false },
        { id: 'auto-review', label: 'Approve for me', description: 'Codex approves for you.', isDangerous: false },
        { id: 'full-access', label: 'Full access', description: 'Never asks.', isDangerous: true },
      ],
      default: 'auto-review',
    },
    state: 'not-installed',
    billing: null,
  },
]

const NONE = { input: 0, output: 0, cacheRead: 0 }

// The project's Setup run, made of `turns`.
export const setupWith = (...turns: RunTurn[]): SkillRun => ({ ...runWith(...turns), id: 'setup-1', skill: 'setup', idea: null })

export const NO_TOKENS: StageTokens = { rounds: NONE, prototype: NONE, spec: NONE, tickets: NONE, build: NONE, uat: NONE }

// `harness` is the one Skill runs use in Settings, if one is chosen there.
// `autoUnavailable`: why Claude can't use Auto, as its status says then.
// `isCodexInstalled`: Codex is on the machine too, signed in.
// `setup` is the project's saved Setup run, if it has one.
export const fakeApi = (
  initial: SkillRun | null = null,
  { harness = null as HarnessId | null, autoUnavailable = null as string | null, isCodexInstalled = false, setup: setupRun = null as SkillRun | null } = {},
) => {
  let run = initial === null ? null : structuredClone(initial)
  let setup = setupRun === null ? null : structuredClone(setupRun)
  // The ended runs of the chain before `run`, oldest first.
  const earlier: SkillRun[] = []
  // What the Idea's runs used, per stage, as the run's read gives it.
  let tokens = NO_TOKENS
  // Whether a start is billed to an API key, so it needs the user's yes.
  let isApiKey = false
  // The Build's UAT plan, as its pull request comment has it.
  let plan: UatPlan | null = null
  const sent: Sent[] = []
  // Build and launch: what the project declares, and the program launched.
  let launchConfig: LaunchConfig | null = null
  let launch: Launch | null = null
  // The pull request's checks, as Merge PR reads them.
  let checks: PrCheck[] = []
  let attached = 0
  // The Permission modes the project saved, per harness.
  let modes: Record<HarnessId, string | null> = { claude: null, codex: null }
  // The project as its page reads it, once a test sets it.
  let project: Project | null = null
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const base = `/_/api/projects/${SLUG}`

  // A verb of a run's own path, such as answer or stop; null when it is none.
  const verbOf = (target: SkillRun | null, method: string, verb: string | null, body: unknown): Response | null => {
    // A pasted or dropped file, kept as the server would: refused when a run can't read it.
    if (method === 'POST' && target !== null && verb === `attachments/${target.id}`) {
      const { name, size } = body as { name: string; size: number }
      const problem = attachmentProblem(name, size)

      attached += 1

      return problem === null
        ? json({ attachment: { id: `${String(attached).padStart(16, '0')}.${name.split('.').at(-1)?.toLowerCase()}`, name, type: attachmentType(name), size } })
        : json({ error: problem }, problem.includes('10 MB') ? 413 : 415)
    }
    const given = body as { answers?: never[] }

    if (method === 'POST' && target !== null && verb !== null) {
      const last = target.turns.at(-1)

      if (verb === 'draft' && last !== undefined) {
        last.drafts = given.answers ?? []
      } else if (verb === 'answer') {
        target.turns.push(turnOf(given.answers ?? [], null))
        target.state = 'working'
      } else if (verb === 'tickets' || verb === 'create-tickets') {
        target.turns.push({ ...turnOf(null, null), step: verb, change: verb === 'tickets' ? null : { kind: 'idea-status', idea: IDEA, from: 'grooming', to: 'has-tickets' } })
        target.state = 'working'
      } else if (verb === 'setup-writes') {
        target.turns.push({ ...turnOf(null, null), step: verb })
        target.state = 'working'
      } else if (verb === 'prototype') {
        target.turns.push({ ...turnOf(null, null), step: verb })
        target.state = 'working'
      } else if (verb === 'uat-plan' || verb === 'uat-failures') {
        target.turns.push({ ...turnOf(null, null), step: verb, stage: verb === 'uat-plan' ? 'uat' : 'build' })
        target.state = 'working'
      } else if (verb === 'spec' || verb === 'create-spec') {
        target.turns.push({ ...turnOf(null, null), step: verb, change: verb === 'spec' ? null : { kind: 'idea-status', idea: IDEA, from: 'grooming', to: 'has-spec' } })
        target.state = 'working'
      } else if (verb === 'merge-docs') {
        const landed = target.turns.findLast(turn => turn.docs != null)

        if (landed?.docs != null) {
          landed.docs = { ...landed.docs, isMerged: true, error: null }
        }
      } else if (verb === 'reply') {
        const { text, round } = body as { text: string; round: number }

        if (target.state === 'working') {
          target.queued = [...(target.queued ?? []), { text, round }]
        } else {
          if (last !== undefined) {
            last.drafts = given.answers ?? []
          }

          target.turns.push({ ...turnOf(null, null), aside: { text, round } })
          target.state = 'working'
        }
      } else if (verb === 'stop') {
        target.state = 'stopped'
      } else if (verb === 'permit') {
        const { prompt, allow } = body as { prompt: string; allow: boolean }
        const asked = last?.prompts?.find(one => one.id === prompt)

        if (asked !== undefined) {
          asked.answer = allow ? 'allowed' : 'denied'
          asked.answeredAt = AT
        }
      }

      return json({ run: target })
    }

    return null
  }

  const handle = (method: string, path: string, body: unknown): Response => {
    if (path === '/_/api/harnesses') {
      const listed = HARNESSES.map(one => (isCodexInstalled && one.id === 'codex' ? { ...one, state: 'signed-in' as const, billing: 'subscription' as const } : one))

      return json(
        autoUnavailable === null
          ? listed
          : listed.map(one => ({ ...one, permissionModes: { ...one.permissionModes, choices: one.permissionModes.choices.map(choice => (choice.id === 'auto' ? { ...choice, unavailable: autoUnavailable } : choice)) } })),
      )
    }

    if (method === 'GET' && path === base && project !== null) {
      return json(project)
    }

    if (method === 'GET' && path === `${base}/project/setup/run`) {
      return json({ run: setup, problem: null, tokens: NONE })
    }

    if (method === 'GET' && path === `${base}/ideas/${IDEA}/run`) {
      return json(run === null ? { run: null, problem: null, tokens } : { run, earlier, problem: null, tokens })
    }

    if (path === `${base}/settings`) {
      if (method === 'POST') {
        modes = { ...modes, ...((body as { permissionModes?: Record<HarnessId, string | null> }).permissionModes ?? {}) }
      }

      const none = { claude: null, codex: null }
      const machine = { enabled: true, harness, models: none, permissionModes: none }
      const effective = { ...machine, permissionModes: { claude: modes.claude ?? 'auto', codex: modes.codex ?? 'auto-review' } }

      return json({ machine, project: { enabled: null, harness: null, models: none, permissionModes: modes }, effective })
    }

    if (method === 'GET' && path === `${base}/runs`) {
      return json({ unfinished: [], damaged: [], lastWriteAt: null })
    }

    if (method === 'POST' && path === `${base}/runs`) {
      if (isApiKey && (body as { isBillingAccepted?: boolean } | null)?.isBillingAccepted !== true) {
        return json({ reason: 'billing', error: 'Claude is signed in with an API key, so this run would be billed to it.' }, 409)
      }

      const { skill } = body as { skill: string }

      // One Setup run per project at a time; one that ended is replaced.
      if (skill === 'setup') {
        if (setup !== null && !['finished', 'stopped', 'declined'].includes(setup.state)) {
          return json({ reason: 'unfinished', error: 'Setup is already running for this project.' }, 409)
        }

        setup = setupWith(turnOf(null, null))

        return json({ run: setup })
      }

      // Build goes on from grooming: it ends the groom run and follows it.
      if (skill === 'build' && run?.skill !== 'build') {
        if (run !== null) {
          earlier.push({ ...run, state: 'finished' })
        }

        run = {
          ...runWith(turnOf(null, null)),
          id: 'build-1',
          skill: 'build',
          conversation: null,
          worktree: { path: '/data/worktrees/0123456789abcdef/idea-42', branch: 'build/idea-42', base: 'a1b2c3d' },
          pr: null,
        }
      }

      run ??= runWith(turnOf(null, null))

      return json({ run })
    }

    if (method === 'GET' && path === `${base}/ideas/${IDEA}/run/uat`) {
      return json({ plan, error: null })
    }

    if (method === 'POST' && path === `${base}/ideas/${IDEA}/run/uat-step`) {
      const { step, result, note } = body as { step: number; result: UatResult; note: string }
      const marked = plan?.steps.find(one => one.n === step)

      if (plan === null || marked === undefined) {
        return json({ error: `The UAT plan has no step ${step}.` }, 409)
      }

      marked.result = result
      marked.note = result === 'fail' ? note.trim() || 'Failed' : ''

      return json({ plan, error: null })
    }

    const launchPath = `${base}/ideas/${IDEA}/launch`

    if (path === launchPath && method === 'GET') {
      return json({ config: launchConfig, launch })
    }

    if (path === launchPath && method === 'POST') {
      if (launchConfig === null) {
        return json({ reason: 'no-config', error: 'The project declares no launch config.' }, 409)
      }

      const asked = body as { argv?: string[]; isConfirmed?: boolean }

      if (JSON.stringify(asked.argv) !== JSON.stringify(launchConfig.argv)) {
        return json({ reason: 'changed', error: 'The launch config changed since it was shown.' }, 409)
      }

      if (launchConfig.source === 'build' && asked.isConfirmed !== true) {
        return json({ reason: 'confirm', error: 'Confirm its words before launching.' }, 409)
      }

      launch = launch?.state === 'running' ? launch : { state: 'running', argv: launchConfig.argv, startedAt: AT, endedAt: null, code: null, lines: [] }

      return json({ config: launchConfig, launch })
    }

    if (path === `${launchPath}/stop` && method === 'POST') {
      launch = launch === null ? null : { ...launch, state: 'ended', endedAt: AT }

      return json({ config: launchConfig, launch })
    }

    if (path === `${base}/launch-command` && method === 'POST') {
      const { command } = body as { command: string | null }

      launchConfig = command === null ? null : { source: 'settings', name: command, argv: command.split(' '), build: null }

      return json({ command })
    }

    if (method === 'POST' && run?.pr != null && path === `${base}/ideas/${IDEA}/run/merge`) {
      if (checks.some(one => one.bucket === 'fail')) {
        return json({ reason: 'checks', error: `Checks fail on #${run.pr.number}, so it wasn't merged.`, checks }, 409)
      }

      run.pr = { ...run.pr, mergedAt: AT }

      return json({ run })
    }

    if (method === 'POST' && run !== null && path === `${base}/ideas/${IDEA}/run/send-checks`) {
      run.turns.push({ ...turnOf(null, null), step: 'fix-checks', aside: { text: 'These checks fail', round: run.turns.length } })
      run.state = 'working'

      return json({ run })
    }

    // The verbs act on the Idea's run, or on the Setup run under its own path.
    const setupVerbs = `${base}/project/setup/run/`
    const isSetup = path.startsWith(setupVerbs)
    const verb = isSetup ? path.slice(setupVerbs.length) : path.startsWith(`${base}/ideas/${IDEA}/run/`) ? path.slice(`${base}/ideas/${IDEA}/run/`.length) : null

    if (isSetup) {
      return verbOf(setup, method, verb, body) ?? json({ error: `No fake for ${method} ${path}` }, 404)
    }

    return verbOf(run, method, verb, body) ?? json({ error: `No fake for ${method} ${path}` }, 404)
  }

  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input instanceof Request ? input.url : input), 'http://localhost')
    const method = init?.method ?? 'GET'
    // A file goes as itself, named in a header.
    const file = init?.body instanceof Blob ? { name: decodeURIComponent(new Headers(init.headers).get('x-file-name') ?? ''), size: init.body.size } : null
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : file

    sent.push({ method, path: url.pathname, body })

    return handle(method, url.pathname, body)
  }

  return {
    fetch,
    sent,
    // The requests sent to one of the run's verbs, such as 'answer'.
    to: (verb: string) => sent.filter(one => one.method === 'POST' && one.path.endsWith(`/run/${verb}`)).map(one => one.body),
    // The agent's turn ends with `reply`.
    reply: (reply: RunReply) => {
      const last = run?.turns.at(-1)

      if (run !== null && last !== undefined) {
        last.reply = reply
        last.endedAt = AT
        last.drafts = reply.questions.map(() => null)
        run.state = reply.isFinished ? 'finished' : 'waiting'
      }
    },
    // The Build's harness asks for a permission.
    ask: (prompt: Omit<PermissionPrompt, 'askedAt' | 'answer' | 'answeredAt'>) => {
      const last = run?.turns.at(-1)

      if (last !== undefined) {
        last.prompts = [...(last.prompts ?? []), { ...prompt, askedAt: AT, answer: null, answeredAt: null }]
      }
    },
    // The open Round changes, as a Lookup that ends changes it on the server.
    change: (work: (turn: RunTurn) => void) => {
      const last = run?.turns.at(-1)

      if (last !== undefined) {
        work(last)
      }
    },
    get run() {
      return run
    },
    // The Setup run's turn ends with `reply`.
    replySetup: (reply: RunReply) => {
      const last = setup?.turns.at(-1)

      if (setup !== null && last !== undefined) {
        last.reply = reply
        last.endedAt = AT
        last.drafts = reply.questions.map(() => null)
        setup.state = reply.isFinished ? 'finished' : 'waiting'
      }
    },
    get setup() {
      return setup
    },
    set project(next: Project | null) {
      project = next
    },
    set tokens(next: StageTokens) {
      tokens = next
    },
    get plan() {
      return plan
    },
    set plan(next: UatPlan | null) {
      plan = next === null ? null : structuredClone(next)
    },
    set isApiKey(next: boolean) {
      isApiKey = next
    },
    set launchConfig(next: LaunchConfig | null) {
      launchConfig = next
    },
    set checks(next: PrCheck[]) {
      checks = next
    },
    // The launched program prints, or ends.
    print: (...lines: string[]) => {
      launch?.lines.push(...lines)
    },
    get launch() {
      return launch
    },
  }
}

export const PROJECT = {
  slug: SLUG,
  name: 'app',
  path: '/repo/app',
  url: 'https://github.com/acme/app',
  local: { path: '/repo/app', currentBranch: 'main', dirtyFiles: 0, defaultBranch: { name: 'main', ahead: 0, behind: 0 } },
  ideas: [{ id: IDEA, name: 'Offline mode', status: 'grooming', score: 3, linked: [], description: '', added: '2026-12-01', base: { title: '', body: '' }, track: { steps: [], exit: null }, prs: [], commands: [] }],
} as unknown as Project
