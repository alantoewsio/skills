// PROTOTYPE, throwaway. In-memory, scripted grooming run for Idea #8.
// Agents are timers; every write changes memory only. Reload to reset.
import * as React from 'react'

export type Attachment = { id: string; name: string; kind: 'image' | 'doc'; url: string }
export type Version = { title: string; body: string; recommended: string; choices: string[] }
export type Question = { id: string; versions: Version[]; isNew?: boolean; isWithdrawn?: boolean }
export type Answer = { accepted: boolean; byBulk: boolean; text: string; attachments: Attachment[] }
export type Round = { n: number; questions: Question[]; answers: Record<string, Answer>; sent: string | null }
export type ChatEntry = {
  id: string
  round: number
  who: 'agent' | 'user'
  md: string
  isQueued?: boolean
  prototype?: { title: string; url: string }
}
export type Agent = { id: string; label: string; startedAt: number; section: Section }
export type Section = 'Rounds' | 'Prototype' | 'Spec' | 'Tickets' | 'Build' | 'UAT'
export type Stage = 'grill' | 'working' | 'summary' | 'prototype' | 'spec' | 'tickets' | 'build' | 'uat' | 'done'
export type Ticket = { n: number; title: string; wave: number; body: string }
export type UatStep = { n: number; area: string; action: string; expected: string; result: 'pass' | 'fail' | null; note: string }

export type State = {
  isOpen: boolean
  stage: Stage
  rounds: Round[]
  chat: ChatEntry[]
  agents: Agent[]
  isTurnRunning: boolean
  summary: string | null
  prototypes: { title: string; url: string; isRejected: boolean }[]
  spec: { draft: string | null; published: string | null; pr: string | null }
  tickets: { draft: Ticket[] | null; created: boolean }
  build: { startedAt: number | null; endedAt: number | null; waitingMs: number; added: number; removed: number; changed: number; files: number; pr: string | null }
  uat: { plan: UatStep[] | null; isGenerating: boolean; launch: string[] | null; isMerged: boolean }
  tokens: Record<Section, { input: number; output: number; cache: number }>
  reached: Stage[]
  log: string[]
}

// ---------------------------------------------------------------- content
const v = (title: string, body: string, recommended: string, choices: string[] = []): Version => ({ title, body, recommended, choices })

const ROUND_1: Question[] = [
  { id: 'Q1', versions: [v('Split the Idea', 'This Idea holds four pieces of work: **(a)** graphical Rounds, **(b)** chaining to `to-spec-idea` and `to-tickets-idea`, **(c)** Build with live numbers, **(d)** a Testing status, build and launch, and merge.\n\nShould #8 shrink to (a) plus a "Write the spec" button?', 'Yes. Fold (b) into #7 *Flow band with next-step buttons*, and file (c) and (d) as a new Idea.', ['(a) only', '(a) + (b)', 'Keep everything in #8'])] },
  { id: 'Q2', versions: [v('Which surface', 'The **dev-skills pane** sits beside the chat and sends slash commands; the **dev-skills UI** is a browser page that can start Skill runs itself ([ADR 0010](#)).', 'Yes, the dev-skills UI only. The pane keeps sending `/groom-idea <id>`.')] },
  { id: 'Q3', versions: [v('"Single session" means one Skill run', 'A **Skill run** is one skill started from the UI with every turn that follows. Runs are already saved, and an Idea has at most one unfinished run.', 'Yes. One Skill run per grooming, resumed from the Idea, drafts saved on every change.')] },
  { id: 'Q4', versions: [v('Questions that change mid-Round', 'A Lookup can add questions or reword ones already shown. Should questions keep ids across replies?', 'Yes, stable ids, matched by id.')] },
  { id: 'Q5', versions: [v('Content that is not a question', 'Framing, findings and recaps arrive with every Round.\n\n| Kind | Seen in past Rounds |\n|---|---|\n| Findings | 46 |\n| Glossary notes | 49 |\n| Recaps | 35 |', 'Yes. Show it in the Side chat, grouped by Round, rendered as Markdown.')] },
  { id: 'Q6', versions: [v('What counts as answered', 'A question is answered when its accept box is ticked or its answer field is not empty.', 'Yes. The bulk toggle ticks only unanswered questions, and never overrides yours.')] },
  { id: 'Q7', versions: [v('What Submit sends', 'Answers go back one per question. With unanswered questions, Submit asks first.', 'Yes. "Go back" returns to the form; the agent never gets a partial Round.')] },
  { id: 'Q8', versions: [v('Submitted Rounds', 'Once submitted, a Round collapses to one line that expands read-only.', 'Yes, read-only. Change an earlier answer by typing it into the current Round.')] },
]

const Q4_REVISED = v('Questions that change mid-Round', 'A Lookup can add questions or reword ones already shown. When it rewords one, should the original stay visible?\n\n- the new wording is shown, with an **updated** badge\n- the original collapses, disabled, and expands to read\n- your typed answer is kept, but a tick is cleared', 'Yes. Keep the original collapsed and disabled, so a change you missed is still visible.')
const Q9_NEW: Question = { id: 'Q9', isNew: true, versions: [v('Pasted images and documents', 'The Lookup found that runs have no attachment path today. Should pasted files go to the run\'s own data folder, 10 MB each, images and text-like documents only?', 'Yes. Files stay out of the repo; the agent reads only that run\'s attachment folder.', ['Images only', 'Images and documents', 'No attachments'])] }

const ROUND_2: Question[] = [
  { id: 'Q10', versions: [v('Lookups in a branch', 'Should the Round arrive first, with each Lookup running on a branched copy of the conversation and revising the Round when it finishes?', 'Yes, so you can start answering at once. Codex falls back to foreground Lookups.', ['(a) Foreground, Round comes later', '(b) Round first, Lookups in a branch'])] },
  { id: 'Q11', versions: [v('The Side chat\'s route', 'Only one turn runs at a time. Should a chat message go to the grilling conversation itself, queued while a turn runs?', 'Yes, one conversation with a queue, so the agent knows everything you said.')] },
  { id: 'Q12', versions: [v('Markdown everywhere', 'Question text, recommendations and choices are plain text today. Should they all render as Markdown, HTML still escaped?', 'Yes. One renderer for every piece of reply text.')] },
  { id: 'Q13', versions: [v('Auto format in the answer field', 'Should the field format as you type (`**bold**` becomes **bold**) while what is sent stays plain Markdown?', 'Yes, live formatting with Markdown underneath.')] },
]

const SUMMARY = `**Scope:** one Idea for the whole chain: grill, prototype, spec, tickets, Build, UAT, merge.

- **Flyout:** opens on the right from Groom; Rounds over the Side chat, 75/25; closing never stops the run.
- **Rounds:** accept box and a Markdown answer field per question; Lookups revise the open Round; Submit waits for them.
- **After grilling:** Prototype, Write the spec, Break into tickets, Build it.
- **Build:** its own run and worktree, with the harness's own tools ([ADR 0011](#)).
- **UAT:** a test plan from \`/to-uat-plan-idea\`, ticked in the flyout; Merge PR moves the Idea to \`done\`.`

const SPEC = `## Problem Statement

Grooming an Idea means reading Rounds of numbered questions in a chat and typing answers like \`q4 - …, yes to the rest\`. It is easy to miss a revised question, and nothing shows whether a Lookup may still change the Round.

## Solution

A grooming flyout in the dev-skills UI: each question with an accept box and its own answer field, the Side chat beside it, and the next stages one click away.

## User Stories

1. As a user grooming an Idea, I want to accept a recommendation with one click, so that I only type where I disagree.
2. As a user, I want to see when a Lookup revised a question, so that I never answer an old version.
3. As a user, I want Submit to wait for running Lookups, so that no question changes after I answer.

## Implementation Decisions

- The groom run extends the reply schema with stable ids, \`replaces\`, \`info\` and a \`summary\` kind.
- Lookups run on a branched conversation; Codex runs them in the foreground.`

const TICKETS: Ticket[] = [
  { n: 71, wave: 1, title: 'Structured groom replies: ids, replaces, info, summary', body: 'Extend `replySchema` and the instructions; fixtures from the corpus.' },
  { n: 72, wave: 1, title: 'Markdown composer with attachments', body: 'Contenteditable field, live shortcuts, paste to attach.' },
  { n: 73, wave: 2, title: 'Grooming flyout: Rounds over Side chat', body: 'Resizable flyout and split, question cards, bulk toggle, Submit.' },
  { n: 74, wave: 2, title: 'Lookups on a branched conversation', body: 'Fork per Lookup, revise the open Round, agent indicator.' },
  { n: 75, wave: 3, title: 'Spec, tickets and prototype stages', body: 'Review before publishing; glossary PR on approve.' },
  { n: 76, wave: 3, title: 'Build runs and the dashboard', body: 'Worktree, harness tools, live numbers (ADR 0011).' },
  { n: 77, wave: 4, title: '`uat` status and `to-uat-plan` skills', body: 'Status, labels, skills, flyout checklist (ADR 0012).' },
]

const UAT: UatStep[] = [
  { n: 1, area: 'Rounds', action: 'Open the flyout from Groom on an Idea, and tick Q1.', expected: 'The answer field hides; the unanswered count drops by one.', result: null, note: '' },
  { n: 2, area: 'Rounds', action: 'Type `**bold**` in Q2\'s answer field.', expected: 'The text turns bold as you type the closing `**`.', result: null, note: '' },
  { n: 3, area: 'Lookups', action: 'Wait for a Lookup to revise a question.', expected: 'An **updated** badge, the original collapsed below, and Submit enabled only when the count reaches zero.', result: null, note: '' },
  { n: 4, area: 'Side chat', action: 'Send a chat message while a turn is running.', expected: 'It shows as queued, then sends when the turn ends.', result: null, note: '' },
  { n: 5, area: 'Regression', action: 'Run Check on an Idea from its detail view.', expected: 'Check still runs and asks its one question as before.', result: null, note: '' },
]

export const IDEAS = [
  { id: 8, name: 'Graphical grilling sessions', status: 'grooming', score: 10 },
  { id: 64, name: 'Graphical setup', status: 'new', score: 6 },
  { id: 62, name: 'Graphical idea merging', status: 'new', score: 5 },
  { id: 63, name: 'Graphical idea rejection', status: 'new', score: 4 },
  { id: 12, name: 'plugin groom and implement in new session', status: 'new', score: 0 },
  { id: 9, name: 'MCP App UI for Codex desktop', status: 'new', score: 0 },
  { id: 7, name: 'Flow band with next-step buttons', status: 'new', score: 0 },
  { id: 6, name: 'Flow definition format', status: 'new', score: 0 },
]

// ---------------------------------------------------------------- store
const emptyAnswer = (): Answer => ({ accepted: false, byBulk: false, text: '', attachments: [] })
const answersFor = (questions: Question[]) => Object.fromEntries(questions.map(q => [q.id, emptyAnswer()]))
const noTokens = () => ({ input: 0, output: 0, cache: 0 })

const initial = (): State => ({
  isOpen: false,
  stage: 'grill',
  rounds: [],
  chat: [],
  agents: [],
  isTurnRunning: false,
  summary: null,
  prototypes: [],
  spec: { draft: null, published: null, pr: null },
  tickets: { draft: null, created: false },
  build: { startedAt: null, endedAt: null, waitingMs: 0, added: 0, removed: 0, changed: 0, files: 0, pr: null },
  uat: { plan: null, isGenerating: false, launch: null, isMerged: false },
  tokens: { Rounds: noTokens(), Prototype: noTokens(), Spec: noTokens(), Tickets: noTokens(), Build: noTokens(), UAT: noTokens() },
  reached: ['grill'],
  log: [],
})

let state = initial()
const listeners = new Set<() => void>()
let timers: ReturnType<typeof setTimeout>[] = []

const set = (change: (s: State) => State, note?: string) => {
  state = change(state)
  if (note) state = { ...state, log: [note, ...state.log].slice(0, 8) }
  listeners.forEach(listener => listener())
}
const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms))
const uid = () => Math.random().toString(36).slice(2, 9)
const spend = (s: State, section: Section, input: number, output: number, cache = 0): State => ({
  ...s,
  tokens: { ...s.tokens, [section]: { input: s.tokens[section].input + input, output: s.tokens[section].output + output, cache: s.tokens[section].cache + cache } },
})
const reach = (s: State, stage: Stage): State => ({ ...s, stage, reached: s.reached.includes(stage) ? s.reached : [...s.reached, stage] })
const say = (s: State, md: string, extra: Partial<ChatEntry> = {}): State => ({
  ...s,
  chat: [...s.chat, { id: uid(), round: s.rounds.length, who: 'agent', md, ...extra }],
})
const startAgent = (s: State, label: string, section: Section): [State, string] => {
  const id = uid()
  return [{ ...s, agents: [...s.agents, { id, label, startedAt: Date.now(), section }] }, id]
}
const endAgent = (s: State, id: string): State => ({ ...s, agents: s.agents.filter(agent => agent.id !== id) })

export const useStore = () => React.useSyncExternalStore(listener => (listeners.add(listener), () => void listeners.delete(listener)), () => state)
export const getState = () => state

export const currentRound = (s: State): Round | undefined => s.rounds.find(round => round.sent === null)
export const current = (q: Question) => q.versions[q.versions.length - 1]
export const isAnswered = (a: Answer | undefined) => !!a && (a.accepted || a.text.trim() !== '' || a.attachments.length > 0)

// ---------------------------------------------------------------- the script
const openRound = (s: State, questions: Question[], intro: string): State => {
  const n = s.rounds.length + 1
  let next: State = { ...s, isTurnRunning: false, rounds: [...s.rounds, { n, questions, answers: answersFor(questions), sent: null }] }
  next = { ...next, chat: [...next.chat, { id: uid(), round: n, who: 'agent', md: intro }] }
  return spend(next, 'Rounds', 18400, 2900, 41000)
}

const runLookups = (labels: string[], onDone: ((s: State) => State)[], delays: number[]) => {
  labels.forEach((label, i) => {
    let id = ''
    set(s => {
      const [next, agentId] = startAgent(s, label, 'Rounds')
      id = agentId
      return next
    }, `Lookup started: ${label}`)
    later(delays[i], () => set(s => spend(onDone[i](endAgent(s, id)), 'Rounds', 9200, 1100, 12000), `Lookup finished: ${label}`))
  })
}

export const actions = {
  reset() {
    timers.forEach(clearTimeout)
    timers = []
    set(() => initial(), 'reset')
  },
  open() {
    if (state.rounds.length === 0) {
      set(s => ({ ...s, isOpen: true, isTurnRunning: true, chat: [{ id: uid(), round: 0, who: 'agent', md: '**#8 Graphical grilling sessions.** Show grilling Rounds in the dev-skills UI, with an accept box and an answer field per question, then chain to the spec, tickets, Build and UAT.\n\nReading how Skill runs work today before the first Round.' }] }), 'Groom #8')
      later(1500, () => {
        set(s => openRound(s, ROUND_1, 'Round 1 covers the decisions that do not wait on the code survey. Two Lookups are reading `ui/server` and the past grilling sessions.'), 'Round 1 arrived')
        runLookups(
          ['Reading ui/server Skill runs', 'Surveying past grilling Rounds'],
          [
            s => {
              const rounds = s.rounds.map(round => round.n !== 1 ? round : {
                ...round,
                questions: [...round.questions.map(q => q.id === 'Q4' ? { ...q, versions: [...q.versions, Q4_REVISED] } : q), Q9_NEW],
                answers: { ...round.answers, Q4: { ...round.answers.Q4, accepted: false, byBulk: false }, Q9: emptyAnswer() },
              })
              return say({ ...s, rounds }, '**From the code survey:** answers already go back one per question, drafts save as you type, and there is no attachment path. Q4 now covers how a revised question shows, and **Q9** is new.')
            },
            s => say(s, '**From the past sessions:** 111 Rounds, 734 questions. Tables and inline code are common inside questions; images are not.'),
          ],
          [6000, 11000],
        )
      })
    } else {
      set(s => ({ ...s, isOpen: true }), 'reopen')
    }
  },
  close() {
    set(s => ({ ...s, isOpen: false }), 'close (the run keeps going)')
  },
  answer(round: number, id: string, change: Partial<Answer>) {
    set(s => ({
      ...s,
      rounds: s.rounds.map(r => r.n !== round ? r : { ...r, answers: { ...r.answers, [id]: { ...r.answers[id], ...change, byBulk: change.accepted === undefined ? r.answers[id].byBulk : (change.byBulk ?? false) } } }),
    }))
  },
  bulk(round: number, on: boolean) {
    set(s => ({
      ...s,
      rounds: s.rounds.map(r => {
        if (r.n !== round) return r
        const answers = { ...r.answers }
        for (const q of r.questions) {
          const a = answers[q.id]
          if (q.isWithdrawn) continue
          if (on && !isAnswered(a)) answers[q.id] = { ...a, accepted: true, byBulk: true }
          if (!on && a.byBulk) answers[q.id] = { ...a, accepted: false, byBulk: false }
        }
        return { ...r, answers }
      }),
    }), on ? 'Accept remaining' : 'Undo accept remaining')
  },
  submit(round: number) {
    set(s => {
      const r = s.rounds.find(one => one.n === round)!
      const live = r.questions.filter(q => !q.isWithdrawn)
      const own = live.filter(q => !r.answers[q.id].accepted)
      const accepted = live.filter(q => r.answers[q.id].accepted)
      const sent = [
        ...own.map(q => `${q.id} - ${r.answers[q.id].text.trim() || '(attachments)'}`),
        own.length === 0 ? 'yes to all' : accepted.length === 0 ? '' : own.length > 0 && accepted.length === live.length - own.length ? 'accept the rest' : '',
      ].filter(Boolean).join('\n')
      return { ...s, isTurnRunning: true, rounds: s.rounds.map(one => one.n === round ? { ...one, sent } : one) }
    }, `Submitted Round ${round}`)
    if (round === 1) {
      later(2500, () => {
        set(s => openRound(s, ROUND_2, 'Round 2 builds on your answers. One Lookup is checking whether Codex can branch a conversation.'), 'Round 2 arrived')
        runLookups(['Checking Codex thread fork'], [s => say(s, '**Codex:** `app-server` has no thread fork in 0.163.0, so Q10 falls back to foreground Lookups there.')], [5000])
      })
    } else {
      later(2500, () => set(s => reach(spend({ ...s, isTurnRunning: false, summary: SUMMARY }, 'Rounds', 6000, 1800, 50000), 'summary'), 'Shared understanding'))
    }
  },
  chat(md: string) {
    const isQueued = state.isTurnRunning
    const id = uid()
    set(s => ({ ...s, chat: [...s.chat, { id, round: s.rounds.length, who: 'user', md, isQueued }] }), isQueued ? 'Chat queued' : 'Chat sent')
    later(isQueued ? 4000 : 1200, () => set(s => {
      const chat = s.chat.map(entry => entry.id === id ? { ...entry, isQueued: false } : entry)
      return spend(say({ ...s, chat }, 'Noted. That does not change any open question, so the Round stays as it is.'), 'Rounds', 3100, 400)
    }))
  },
  prototype() {
    let id = ''
    set(s => {
      const [next, agentId] = startAgent(reach({ ...s, isTurnRunning: true }, 'prototype'), 'Building prototype', 'Prototype')
      id = agentId
      return say(next, 'Building a static prototype of the flyout in `.scratch/prototypes/idea-8/`.')
    }, 'Prototype')
    later(4000, () => set(s => {
      const p = { title: 'Flyout layouts', url: '/proto-sample.html' }
      return spend(say({ ...endAgent(s, id), isTurnRunning: false, prototypes: [...s.prototypes, { ...p, isRejected: false }] }, 'Prototype ready. Reply here for changes; starting the spec approves it.', { prototype: p }), 'Prototype', 22000, 9100, 30000)
    }, 'Prototype ready'))
  },
  spec() {
    let id = ''
    set(s => {
      const [next, agentId] = startAgent(reach({ ...s, isTurnRunning: true }, 'spec'), 'Writing the spec', 'Spec')
      id = agentId
      return next
    }, 'Write the spec')
    later(3500, () => set(s => spend({ ...endAgent(s, id), isTurnRunning: false, spec: { ...s.spec, draft: SPEC } }, 'Spec', 31000, 6400, 52000), 'Spec draft'))
  },
  approveSpec() {
    set(s => ({ ...s, spec: { ...s.spec, published: '#70', pr: '#69 merged' } }), 'Spec approved: #70 published, glossary PR #69 merged')
  },
  tickets() {
    let id = ''
    set(s => {
      const [next, agentId] = startAgent(reach({ ...s, isTurnRunning: true }, 'tickets'), 'Slicing tickets', 'Tickets')
      id = agentId
      return next
    }, 'Break into tickets')
    later(3500, () => set(s => spend({ ...endAgent(s, id), isTurnRunning: false, tickets: { draft: TICKETS, created: false } }, 'Tickets', 24000, 5200, 40000), 'Ticket draft'))
  },
  approveTickets() {
    set(s => ({ ...s, tickets: { ...s.tickets, created: true } }), 'Tickets #71-#77 created')
  },
  build() {
    set(s => reach({ ...s, isTurnRunning: true, build: { ...s.build, startedAt: Date.now() } }, 'build'), 'Build it')
    const ids: string[] = []
    const add = (label: string) => set(s => {
      const [next, id] = startAgent(s, label, 'Build')
      ids.push(id)
      return next
    })
    add('Implementing #71')
    later(1500, () => add('Implementing #72'))
    later(3000, () => add('Reviewing #71'))
    const tick = setInterval(() => {
      if (state.build.endedAt !== null || state.build.startedAt === null) return clearInterval(tick)
      set(s => spend({ ...s, build: { ...s.build, added: s.build.added + Math.round(Math.random() * 40), removed: s.build.removed + Math.round(Math.random() * 12), changed: s.build.changed + Math.round(Math.random() * 6), files: Math.min(38, s.build.files + (Math.random() < 0.4 ? 1 : 0)) } }, 'Build', 4200, 1300, 9000))
    }, 900)
    later(9000, () => set(s => endAgent(s, ids[2])))
    later(12000, () => set(s => endAgent(s, ids[0])))
    later(16000, () => set(s => reach({ ...endAgent(s, ids[1]), isTurnRunning: false, build: { ...s.build, endedAt: Date.now(), waitingMs: 4 * 60 * 1000, pr: '#78' } }, 'uat'), 'Build finished: PR #78, Idea moved to uat'))
  },
  testPlan() {
    let id = ''
    set(s => {
      const [next, agentId] = startAgent({ ...s, uat: { ...s.uat, isGenerating: true } }, 'Writing the test plan', 'UAT')
      id = agentId
      return next
    }, 'Generate test plan')
    later(3000, () => set(s => spend({ ...endAgent(s, id), uat: { ...s.uat, isGenerating: false, plan: UAT } }, 'UAT', 14000, 3800, 20000), 'Test plan posted on PR #78'))
  },
  uatResult(n: number, change: Partial<UatStep>) {
    set(s => ({ ...s, uat: { ...s.uat, plan: s.uat.plan!.map(step => step.n === n ? { ...step, ...change } : step) } }))
  },
  sendFailures() {
    set(s => reach({ ...s, stage: 'build', build: { ...s.build, endedAt: null } }, 'build'), 'Failures sent to Build: uat -> development')
    later(5000, () => set(s => reach({ ...s, build: { ...s.build, endedAt: Date.now() }, uat: { ...s.uat, plan: s.uat.plan!.map(step => step.result === 'fail' ? { ...step, result: null } : step) } }, 'uat'), 'Fixes pushed: back to uat'))
  },
  launch() {
    set(s => ({ ...s, uat: { ...s.uat, launch: ['> npm run prototype:flyout', 'VITE ready in 412 ms', '  Local: http://localhost:5198/'] } }), 'Build and launch')
  },
  merge() {
    set(s => reach({ ...s, uat: { ...s.uat, isMerged: true } }, 'done'), 'PR #78 merged; Idea moved to done')
  },
  jump(stage: Stage) {
    timers.forEach(clearTimeout)
    timers = []
    let s: State = { ...initial(), isOpen: true }
    s = openRound(s, ROUND_1, 'Round 1.')
    if (stage === 'grill') return set(() => s, 'jump: grill')
    const done = (round: Round): Round => ({ ...round, answers: Object.fromEntries(round.questions.map(q => [q.id, { ...emptyAnswer(), accepted: true }])), sent: 'yes to all' })
    s = { ...s, rounds: s.rounds.map(done) }
    s = openRound(s, ROUND_2, 'Round 2.')
    s = { ...s, rounds: s.rounds.map(r => r.sent ? r : done(r)), summary: SUMMARY }
    const order: Stage[] = ['summary', 'prototype', 'spec', 'tickets', 'build', 'uat', 'done']
    for (const one of order.slice(0, order.indexOf(stage) + 1)) s = reach(s, one)
    if (order.indexOf(stage) >= 1) s = say({ ...s, prototypes: [{ title: 'Flyout layouts', url: '/proto-sample.html', isRejected: false }] }, 'Prototype ready.', { prototype: { title: 'Flyout layouts', url: '/proto-sample.html' } })
    if (order.indexOf(stage) >= 2) s = { ...s, spec: { draft: SPEC, published: order.indexOf(stage) > 2 ? '#70' : null, pr: order.indexOf(stage) > 2 ? '#69 merged' : null } }
    if (order.indexOf(stage) >= 3) s = { ...s, tickets: { draft: TICKETS, created: order.indexOf(stage) > 3 } }
    if (order.indexOf(stage) >= 5) s = { ...s, build: { startedAt: Date.now() - 22 * 60 * 1000, endedAt: Date.now(), waitingMs: 4 * 60 * 1000, added: 1840, removed: 412, changed: 96, files: 38, pr: '#78' } }
    for (const section of ['Rounds', 'Prototype', 'Spec', 'Tickets', 'Build', 'UAT'] as Section[]) s = spend(s, section, 30000, 6000, 50000)
    set(() => ({ ...s, stage, isTurnRunning: false }), `jump: ${stage}`)
    if (stage === 'build') actions.build()
  },
}

// ---------------------------------------------------------------- formatting
export const fmtTokens = (n: number) => n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
export const fmtTime = (ms: number) => {
  const sec = Math.max(0, Math.floor(ms / 1000))
  return sec >= 3600 ? `${Math.floor(sec / 3600)}h ${Math.floor(sec / 60) % 60}m` : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
}
export const useNow = (ms = 1000) => {
  const [now, setNow] = React.useState(Date.now())
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}
