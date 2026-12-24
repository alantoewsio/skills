// The pages' content blocks: Status, Branches, and the rows and details of
// pull requests, Issues and Ideas.
import * as React from 'react'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'

import { act, relTime, useHarnesses, useIdeaRun, useIdeaTickets, usePrDetail, useSettings, useWaiting } from './api.ts'
import { BUILD, buildUnavailable, nextHarness } from './build.tsx'
import { chainOf, nextStages, NextStepButtons } from './next-steps.tsx'
import type { NextStage } from './next-steps.tsx'
import {
  Button,
  CopyCommand,
  IdeaDialog,
  Label,
  Markdown,
  Modal,
  PrConversation,
  PrFiles,
  ReviewActions,
  ReviewBadge,
  StateBadge,
  StatusTrack,
  SyncBadge,
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
  UpdateButton,
  VoteControl,
} from './components.tsx'
import { href } from './router.ts'
import { CheckRun } from './runs.tsx'
import { TrackerProblem } from './setup-notes.tsx'
import type { Idea, IdeaStatus, IssueView, PR, Project, TicketStatus, UnfinishedRun } from '../server/types.ts'

export const ACTIVE_IDEA = new Set(['new', 'grooming', 'has-spec', 'has-tickets', 'planning', 'development', 'uat'])
export const openPrs = (project: Project) => project.prs.filter(pr => pr.state === 'OPEN')

export type StateFilter = 'open' | 'closed' | 'all'
export const byState = <T extends { state: string }>(items: T[], filter: StateFilter) =>
  filter === 'all' ? items : items.filter(item => (filter === 'open' ? item.state === 'OPEN' : item.state !== 'OPEN'))

const prOf = (project: Project, number: number | null) => (number === null ? undefined : project.prs.find(pr => pr.number === number))

// A link to a PR that opens it in the PR modal, keeping the route where it is.
function PrLink({ project, pr, onOpenPr, children }: { project: Project; pr: PR; onOpenPr: (pr: PR) => void; children?: React.ReactNode }) {
  return (
    <a
      href={href(project.slug, 'prs', pr.number)}
      onClick={event => {
        event.preventDefault()
        onOpenPr(pr)
      }}
    >
      {children ?? `#${pr.number}`}
    </a>
  )
}

// ---------------------------------------------------------------- Status
export function CiBadge({ project }: { project: Project }) {
  const run = project.runs[0]

  if (run === undefined) {
    return <span className="badge">no CI runs</span>
  }

  const state = run.status !== 'completed' ? 'running' : run.conclusion

  return (
    <span className={`badge ci-${state}`} title={`${run.name}: ${run.displayTitle}`}>
      CI {state}
    </span>
  )
}

export function StatusBlock({ project }: { project: Project }) {
  const main = project.local.defaultBranch
  const branch = project.branches.find(one => one.name === main.name)

  return (
    <div className="status-block">
      <div className="status-row">
        <div className="sync-summary">
          <div className="sync-line">
            <span className="muted">default</span> <code>{main.name}</code>
            {branch ? <SyncBadge branch={{ ...branch, ahead: main.ahead, behind: main.behind }} /> : <span className="badge">not checked out</span>}
            <UpdateButton project={project} />
          </div>
          <div className="sync-line">
            <span className="muted">on</span> <code>{project.local.currentBranch}</code>
            {project.local.dirtyFiles > 0 ? (
              <span className="badge sync-dirty">{project.local.dirtyFiles} uncommitted</span>
            ) : (
              <span className="badge sync-ok">clean</span>
            )}
          </div>
        </div>
        <div className="status-facts">
          <CiBadge project={project} />
          <span className="badge">{openPrs(project).length} open PRs</span>
          <span className="badge">{project.issues.filter(issue => issue.state === 'OPEN').length} open Issues</span>
          <span className="badge">{project.ideas.filter(idea => ACTIVE_IDEA.has(idea.status)).length} active Ideas</span>
        </div>
      </div>
      <p className="muted small">
        Local folder <code>{project.local.path}</code>, compared with{' '}
        <a href={project.url} target="_blank" rel="noreferrer">
          {project.name}
        </a>
        . Fetched when the page opened.
      </p>
    </div>
  )
}

// Work that merged or was released while its status still says otherwise.
// Nothing shows while the count is being worked out, or when it is zero.
export function WaitingNote({ project }: { project: Project }) {
  const { data, error } = useWaiting(project.slug)
  const problem = error ?? data?.problem ?? null

  if (problem !== null) {
    return <p className="muted small">Work waiting to be marked done or shipped: unavailable ({problem}).</p>
  }

  const count = data?.count ?? 0

  if (count === 0) {
    return null
  }

  return (
    <div className="next-commands">
      <span>
        {count} {count === 1 ? 'Idea or Issue is' : 'Ideas and Issues are'} waiting to be marked done or shipped.
      </span>
      <span className="muted">Copy into a session:</span>
      <CopyCommand command="/sync-shipped" />
    </div>
  )
}

export function ReleaseTickets({ project, onOpenPr }: { project: Project; onOpenPr: (pr: PR) => void }) {
  const { since, rows, merged, untracked } = project.release
  const issueTitle = (number: number) => project.issues.find(issue => issue.number === number)?.title ?? ''
  const ideaName = (id: number) => project.ideas.find(idea => idea.id === id)?.name ?? ''
  const link = (number: number) => {
    const pr = prOf(project, number)

    return pr === undefined ? `#${number}` : <PrLink project={project} pr={pr} onOpenPr={onOpenPr} />
  }

  return (
    <section className="panel-block" aria-labelledby="since-release">
      <h3 id="since-release">
        Done since{' '}
        {since ? (
          <>
            <code>{since.tag}</code> <span className="muted small">({relTime(since.date)})</span>
          </>
        ) : (
          'the first commit (no release yet)'
        )}
      </h3>
      {rows.length ? (
        <table className="table">
          <thead>
            <tr>
              <th>Ticket</th>
              <th>Kind</th>
              <th>Merged in</th>
              <th>Merged</th>
              <th>Idea</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.issue}>
                <td>
                  <a href={href(project.slug, 'issues', row.issue)}>
                    <span className="num">#{row.issue}</span> {issueTitle(row.issue)}
                  </a>
                </td>
                <td>
                  <span className={`badge kind-${row.kind}`}>{row.kind}</span>
                </td>
                <td>
                  {link(row.pr)} <span className="muted small">{prOf(project, row.pr)?.title}</span>
                </td>
                <td className="muted">{relTime(row.mergedAt)}</td>
                <td>
                  {row.idea !== null ? (
                    <a href={href(project.slug, 'ideas', row.idea)}>
                      #{row.idea} {ideaName(row.idea)}
                    </a>
                  ) : (
                    <span className="muted">–</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">No ticket has been closed by a merged PR since {since ? since.tag : 'the start'}.</p>
      )}
      <p className="muted small">
        {merged} PR{merged === 1 ? '' : 's'} merged since then
        {untracked.length > 0 && (
          <>
            ; {untracked.length} closed no ticket:{' '}
            {untracked.map((number, index) => (
              <React.Fragment key={number}>
                {index > 0 && ', '}
                {link(number)}
              </React.Fragment>
            ))}
          </>
        )}
        .
      </p>
    </section>
  )
}

export function TestSummary({ project }: { project: Project }) {
  const tests = project.tests

  if (tests === null) {
    return (
      <section className="panel-block" aria-labelledby="tests-h">
        <h3 id="tests-h">Tests</h3>
        <p className="muted">No test report on the latest CI run of {project.local.defaultBranch.name}.</p>
      </section>
    )
  }

  const share = (count: number) => `${tests.total === 0 ? 0 : (count / tests.total) * 100}%`

  return (
    <section className="panel-block" aria-labelledby="tests-h">
      <h3 id="tests-h">
        Tests{' '}
        <span className="muted small">
          {tests.run} · {relTime(tests.at)}
        </span>
      </h3>
      <div className="test-counts">
        <div className="test-count">
          <span className="test-n">{tests.total}</span>
          <span className="muted">total</span>
        </div>
        <div className="test-count ok">
          <span className="test-n">{tests.passed}</span>
          <span className="muted">passing</span>
        </div>
        <div className={`test-count ${tests.failed ? 'bad' : ''}`}>
          <span className="test-n">{tests.failed}</span>
          <span className="muted">failing</span>
        </div>
        <div className="test-count">
          <span className="test-n">{tests.skipped}</span>
          <span className="muted">skipped</span>
        </div>
      </div>
      <div className="test-bar" role="img" aria-label={`${tests.passed} passing, ${tests.failed} failing, ${tests.skipped} skipped of ${tests.total}`}>
        <span className="tb-ok" style={{ width: share(tests.passed) }} />
        <span className="tb-bad" style={{ width: share(tests.failed) }} />
        <span className="tb-skip" style={{ width: share(tests.skipped) }} />
      </div>
      {tests.failures.length > 0 && (
        <details className="test-failures">
          <summary>{tests.failed} failing</summary>
          <ul>
            {tests.failures.map(failure => (
              <li key={`${failure.file}:${failure.name}`}>
                <span className="del">✕</span> {failure.name} <code className="muted">{failure.file}</code>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

export function CommitList({ project }: { project: Project }) {
  return (
    <ul className="commits">
      {project.commits.map(commit => (
        <li key={commit.sha}>
          <code>{commit.sha}</code> <span className="commit-subject">{commit.subject}</span>{' '}
          <span className="muted">
            {commit.author}, {relTime(commit.date)}
          </span>
        </li>
      ))}
    </ul>
  )
}

// ---------------------------------------------------------------- Branches
export function BranchTable({ project }: { project: Project }) {
  const prFor = (name: string) => project.prs.find(pr => pr.headRefName === name && pr.state === 'OPEN')

  if (project.branches.length === 0) {
    return <p className="empty">No local branches.</p>
  }

  return (
    <table className="table">
      <thead>
        <tr>
          <th>Branch</th>
          <th>Upstream</th>
          <th>vs upstream</th>
          <th>Last commit</th>
          <th>Open PR</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {project.branches.map(branch => {
          const pr = prFor(branch.name)

          return (
            <tr key={branch.name} className={branch.name === project.local.currentBranch ? 'current' : ''}>
              <td>
                <code>{branch.name}</code>
                {branch.name === project.local.currentBranch && <span className="badge">checked out</span>}
              </td>
              <td>{branch.upstream ? <code className="muted">{branch.upstream}</code> : <span className="muted">none</span>}</td>
              <td>
                <SyncBadge branch={branch} />
              </td>
              <td>
                <span className="commit-subject">{branch.subject}</span> <span className="muted">{relTime(branch.date)}</span>
              </td>
              <td>{pr ? <a href={href(project.slug, 'prs', pr.number)}>#{pr.number}</a> : <span className="muted">none</span>}</td>
              <td>{branch.name === project.local.defaultBranch.name && <UpdateButton project={project} />}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

// ---------------------------------------------------------------- rows
export const PrRow = ({ pr }: { pr: PR }) => (
  <div className="row">
    <div className="row-main">
      <span className="num">#{pr.number}</span> <span className="row-title">{pr.title}</span>
    </div>
    <div className="row-meta">
      <StateBadge state={pr.state} draft={pr.isDraft} />
      <ReviewBadge decision={pr.reviewDecision} />
      <span className="muted">
        {pr.headRefName} · {pr.author} · {relTime(pr.updatedAt)}
      </span>
      <span className="add">+{pr.additions}</span>
      <span className="del">−{pr.deletions}</span>
    </div>
  </div>
)

export const IssueRow = ({ issue }: { issue: IssueView }) => (
  <div className="row">
    <div className="row-main">
      <span className="num">#{issue.number}</span> <span className="row-title">{issue.title}</span>
    </div>
    <div className="row-meta">
      <StateBadge state={issue.state} />
      <span className={`badge kind-${issue.kind}`}>{issue.kind}</span>
      {issue.labels
        .filter(label => !label.startsWith('idea'))
        .map(label => (
          <Label key={label} name={label} />
        ))}
      <span className="muted">
        {issue.author} · {relTime(issue.updatedAt)}
      </span>
    </div>
  </div>
)

// Where an unfinished run of the Idea stands, in a few words for its row.
const runBadge = ({ skill, state, round, unanswered }: UnfinishedRun): string | null =>
  skill === 'groom'
    ? `Grooming: Round ${round}, ${state === 'waiting' ? `${unanswered} unanswered` : state}`
    : skill === 'build'
      ? unanswered > 0
        ? `Building: ${unanswered} to allow`
        : `Building: ${state}`
      : state === 'waiting'
        ? 'needs your answer'
        : null

// The statuses /groom-idea grooms an Idea from: it asks first for a rejected one.
export const GROOMABLE: ReadonlySet<IdeaStatus> = new Set(['new', 'planning', 'grooming', 'has-spec', 'has-tickets', 'rejected'])

// `run` is the Idea's unfinished run; a click on its grooming badge reopens
// the flyout. The Idea's page has the same as a button, for the keyboard.
export const IdeaRow = ({ idea, run, onOpenRun }: { idea: Idea; run?: UnfinishedRun | undefined; onOpenRun?: () => void }) => {
  const badge = run === undefined ? null : runBadge(run)

  return (
    <div className="row row-idea">
      <span className="score" title="Score">
        {idea.score}
      </span>
      <div>
        <div className="row-main">
          <span className="num">#{idea.id}</span> <span className="row-title">{idea.name}</span>
        </div>
        <div className="row-meta">
          <span className={`badge status-${idea.status}`}>{idea.status === 'merged' ? 'merged away' : idea.status}</span>
          <span className="muted">added {idea.added}</span>
          {idea.linked.length > 0 && <span className="muted">→ {idea.linked.map(n => `#${n}`).join(', ')}</span>}
          {badge !== null &&
            ((run?.skill === 'groom' || run?.skill === 'build') && onOpenRun !== undefined ? (
              <span className="badge sync-behind badge-open" title="Open the grooming" onClick={onOpenRun}>
                {badge}
              </span>
            ) : (
              <span className="badge sync-behind">{badge}</span>
            ))}
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- PR view
// Collapsed or not, remembered while moving between PRs and into the modal, until reload.
let isSummaryOpen = true

export function PrSummary({ project, pr }: { project: Project; pr: PR }) {
  const [open, setOpen] = React.useState(isSummaryOpen)

  return (
    <Collapsible
      open={open}
      onOpenChange={(next: boolean) => {
        isSummaryOpen = next
        setOpen(next)
      }}
      className="pr-summary"
    >
      <div className="pr-summary-head">
        <CollapsibleTrigger className="btn btn-ghost btn-icon-ghost summary-toggle" aria-label={open ? 'Collapse summary' : 'Expand summary'}>
          <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        </CollapsibleTrigger>
        <h2>
          <span className="num">#{pr.number}</span> {pr.title}
        </h2>
        {!open && (
          <span className="pr-summary-mini">
            <StateBadge state={pr.state} draft={pr.isDraft} />
            <ReviewBadge decision={pr.reviewDecision} />
          </span>
        )}
      </div>
      <CollapsiblePanel className="pr-summary-panel">
        <div className="row-meta">
          <StateBadge state={pr.state} draft={pr.isDraft} />
          <ReviewBadge decision={pr.reviewDecision} />
          <span className="muted">
            <code>{pr.headRefName}</code> → <code>{pr.baseRefName}</code> · {pr.author} · {pr.changedFiles} files
          </span>
          <span className="add">+{pr.additions}</span>
          <span className="del">−{pr.deletions}</span>
          <a className="muted" href={`${project.url}/pull/${pr.number}`} target="_blank" rel="noreferrer">
            on GitHub ↗
          </a>
        </div>
        <ReviewActions slug={project.slug} pr={pr} />
      </CollapsiblePanel>
    </Collapsible>
  )
}

/** The PR's summary, then its Conversation and Files changed tabs. */
export function PrView({ project, pr }: { project: Project; pr: PR }) {
  const detail = usePrDetail(project.slug, pr.number)

  return (
    <>
      <PrSummary project={project} pr={pr} />
      {detail.error && <p className="notice">{detail.error}</p>}
      <Tabs defaultValue="files" className="detail-tabs">
        <TabsList aria-label="Pull request" className="tablist">
          <TabsTab value="conversation" className="tab">
            Conversation
          </TabsTab>
          <TabsTab value="files" className="tab">
            Files changed
          </TabsTab>
        </TabsList>
        <TabsPanel value="conversation">
          <PrConversation pr={pr} detail={detail.data} />
        </TabsPanel>
        <TabsPanel value="files">
          <PrFiles pr={pr} detail={detail.data} />
        </TabsPanel>
      </Tabs>
    </>
  )
}

/** A PR in the large modal; the route stays on the page that opened it. */
export function PrDialog({ project, pr, onClose }: { project: Project; pr: PR | null; onClose: () => void }) {
  return (
    <Modal open={pr !== null} onOpenChange={open => !open && onClose()} title={pr ? `Pull request #${pr.number}` : ''}>
      {pr && (
        <div className="pr-modal-body">
          <PrView project={project} pr={pr} />
          <p className="small">
            <a href={href(project.slug, 'prs', pr.number)} onClick={onClose}>
              Open in Pull requests →
            </a>
          </p>
        </div>
      )}
    </Modal>
  )
}

// ---------------------------------------------------------------- Issue and Idea details
export function IssueDetail({ project, issue, onOpenPr }: { project: Project; issue: IssueView; onOpenPr: (pr: PR) => void }) {
  const pr = prOf(project, issue.pr)
  const isIdea = issue.kind === 'idea'

  return (
    <article className="detail">
      <header className="detail-head">
        <h2>
          <span className="num">#{issue.number}</span> {issue.title}
        </h2>
        <div className="row-meta">
          <StateBadge state={issue.state} />
          <span className={`badge kind-${issue.kind}`}>{issue.kind}</span>
          {issue.labels.map(label => (
            <Label key={label} name={label} />
          ))}
          <span className="muted">
            {issue.author} · opened {relTime(issue.createdAt)} · {issue.comments} comments
          </span>
          <a className="muted" href={`${project.url}/issues/${issue.number}`} target="_blank" rel="noreferrer">
            on GitHub ↗
          </a>
        </div>
      </header>
      <StatusTrack label={`Progress of ${isIdea ? 'Idea' : 'Issue'} #${issue.number}`} track={issue.track} />
      {pr && (
        <p className="track-note muted small">
          Worked on in <PrLink project={project} pr={pr} onOpenPr={onOpenPr} /> ({pr.state.toLowerCase()}
          {pr.reviewDecision ? `, ${pr.reviewDecision.replace(/_/g, ' ').toLowerCase()}` : ''})
        </p>
      )}
      {isIdea && (
        <p>
          <a href={href(project.slug, 'ideas', issue.number)}>Open as an Idea →</a>
        </p>
      )}
      <Markdown text={issue.body} />
    </article>
  )
}

function IdeaPrList({ project, idea, onOpenPr }: { project: Project; idea: Idea; onOpenPr: (pr: PR) => void }) {
  const rows = idea.prs.map(row => ({ ...row, pr: prOf(project, row.number) })).filter(row => row.pr !== undefined)

  if (rows.length === 0) {
    return null
  }

  return (
    <section className="idea-prs" aria-label="Pull requests for this Idea">
      <h3 className="idea-section-title">
        Pull requests <span className="muted">({rows.length})</span>
      </h3>
      <ul className="idea-prs-list">
        {rows.map(({ pr, via }) => (
          <li key={pr!.number} className="idea-pr">
            <StateBadge state={pr!.state} draft={pr!.isDraft} />
            <PrLink project={project} pr={pr!} onOpenPr={onOpenPr}>
              <span className="num">#{pr!.number}</span> {pr!.title}
            </PrLink>
            <ReviewBadge decision={pr!.reviewDecision} />
            <span className="muted small">{via.map(n => (n === idea.id ? 'names this Idea' : `for #${n}`)).join(', ')}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

const TICKET_STATUS: Record<TicketStatus, string> = {
  done: 'Done',
  dropped: 'Dropped',
  'in-review': 'In review',
  'in-progress': 'In progress',
  blocked: 'Blocked',
  ready: 'Ready',
}

// The Idea's tickets in implementation order: wave, then number. A PR number
// opens that PR's diff in the PR modal.
function IdeaTicketTable({ project, idea, onOpenPr }: { project: Project; idea: Idea; onOpenPr: (pr: PR) => void }) {
  const tickets = useIdeaTickets(project.slug, idea.id)

  if (tickets.error) {
    return idea.linked.length > 0 ? <p className="notice">Couldn't read this Idea's tickets: {tickets.error}</p> : null
  }

  const rows = tickets.data?.rows ?? []

  if (rows.length === 0) {
    return null
  }

  const closed = rows.filter(row => row.status === 'done' || row.status === 'dropped').length

  return (
    <section className="idea-tickets" aria-labelledby={`idea-${idea.id}-tickets`}>
      <h3 className="idea-section-title" id={`idea-${idea.id}-tickets`}>
        Tickets{' '}
        <span className="muted">
          ({closed} of {rows.length} closed)
        </span>
      </h3>
      <table className="table">
        <thead>
          <tr>
            <th>Wave</th>
            <th>Ticket</th>
            <th>Status</th>
            <th>PR</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.issue}>
              <td className="wave">{row.wave}</td>
              <td>
                <a href={href(project.slug, 'issues', row.issue)}>
                  <span className="num">#{row.issue}</span> {row.title}
                </a>
              </td>
              <td>
                <span
                  className={`badge ticket-${row.status}`}
                  title={row.blockedBy.length ? `Blocked by ${row.blockedBy.map(n => `#${n}`).join(', ')}` : undefined}
                >
                  {TICKET_STATUS[row.status]}
                </span>
              </td>
              <td>
                {row.prs.length === 0 ? (
                  <span className="muted">–</span>
                ) : (
                  row.prs.map((number, index) => {
                    const pr = prOf(project, number)

                    return (
                      <React.Fragment key={number}>
                        {index > 0 && ', '}
                        {pr === undefined ? `#${number}` : <PrLink project={project} pr={pr} onOpenPr={onOpenPr} />}
                      </React.Fragment>
                    )
                  })
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

// The next steps of an Idea: the stages the page can start, each opening
// the grooming flyout on its screen (`onNext`), then the skill commands to
// copy into a session, collapsed.
function IdeaNextSteps({ project, idea, onNext }: { project: Project; idea: Idea; onNext?: (stage: NextStage) => void }) {
  const { run: latest, earlier } = useIdeaRun(project.slug, idea.id, 'groom')
  const { data: harnesses } = useHarnesses()
  const { data: settings } = useSettings(project.slug)
  const { run, build } = chainOf(latest, earlier, 'groom', BUILD)
  const stages = onNext === undefined ? [] : nextStages(run, build, idea.status)
  const cantBuild = buildUnavailable(nextHarness(settings, harnesses))
  const next = Object.fromEntries(stages.map(stage => [stage, () => onNext?.(stage)]))

  if (stages.length === 0 && idea.commands.length === 0) {
    return null
  }

  return (
    <section className="idea-next" aria-labelledby={`idea-${idea.id}-next`}>
      <h3 className="idea-section-title" id={`idea-${idea.id}-next`}>
        Next steps
      </h3>
      <NextStepButtons next={next} unavailable={cantBuild === null || !stages.includes('build') ? {} : { build: cantBuild }} />
      {idea.commands.length > 0 && (
        <Collapsible className="copy-commands">
          <CollapsibleTrigger className="btn btn-ghost btn-small copy-commands-toggle">
            <span aria-hidden="true" className="copy-commands-mark">
              ▸
            </span>{' '}
            Copy commands
          </CollapsibleTrigger>
          <CollapsiblePanel className="next-commands">
            <span className="muted">Copy into a session:</span>
            {idea.commands.map(command => (
              <CopyCommand key={command} command={command} />
            ))}
          </CollapsiblePanel>
        </Collapsible>
      )}
    </section>
  )
}

// `onGroom` opens the grooming flyout, starting a run unless one is going
// (`isGrooming`). `onNext` opens it to start a next stage.
export function IdeaDetail({ project, idea, onOpenPr, onGroom, onNext, isGrooming = false }: {
  project: Project
  idea: Idea
  onOpenPr: (pr: PR) => void
  onGroom?: () => void
  onNext?: (stage: NextStage) => void
  isGrooming?: boolean
}) {
  const [isEditing, setEditing] = React.useState(false)
  // An open Idea without a status is not merged away: its status is missing.
  const isMergedAway = idea.status === 'merged' && project.issues.find(one => one.number === idea.id)?.state !== 'OPEN'

  return (
    <article className="detail">
      <header className="detail-head">
        <h2>
          <span className="num">#{idea.id}</span> {idea.name}
        </h2>
        <div className="row-meta">
          <span className={`badge status-${idea.status}`}>{idea.status === 'merged' ? 'merged away' : idea.status}</span>
          <span className="muted">added {idea.added}</span>
          <span className="muted">
            linked:{' '}
            {idea.linked.length
              ? idea.linked.map((n, index) => (
                  <React.Fragment key={n}>
                    {index > 0 && ', '}
                    <a href={href(project.slug, 'issues', n)}>#{n}</a>
                  </React.Fragment>
                ))
              : 'none'}
          </span>
          <Button className="btn btn-small" disabled={project.trackerProblem !== null} onClick={() => setEditing(true)}>
            Edit
          </Button>
          {onGroom !== undefined && (isGrooming || GROOMABLE.has(idea.status)) && (
            <Button className="btn btn-small btn-primary" onClick={onGroom}>
              {isGrooming ? 'Open grooming' : 'Groom'}
            </Button>
          )}
        </div>
      </header>
      <StatusTrack label={`Progress of Idea #${idea.id}`} track={idea.track} />
      {/* Keyed by Idea so a new Idea starts fresh; the prefixes keep the two sibling keys apart, since a duplicate key leaves the old one mounted. */}
      {!isMergedAway && <CheckRun key={`check:${project.slug}/${idea.id}`} project={project} idea={idea} />}
      <IdeaTicketTable project={project} idea={idea} onOpenPr={onOpenPr} />
      <IdeaPrList project={project} idea={idea} onOpenPr={onOpenPr} />
      {project.trackerProblem === null ? <VoteControl slug={project.slug} idea={idea} /> : <TrackerProblem project={project} />}
      <Markdown text={idea.description} />
      {!isMergedAway && <IdeaNextSteps key={`next:${project.slug}/${idea.id}`} project={project} idea={idea} onNext={onNext} />}
      <IdeaDialog slug={project.slug} idea={idea} open={isEditing} onOpenChange={setEditing} />
    </article>
  )
}

export function RefreshButton({ project }: { project: Project }) {
  const [isPending, setPending] = React.useState(false)

  return (
    <Button
      className="btn btn-small"
      data-pending={isPending ? '' : undefined}
      disabled={isPending}
      onClick={async () => {
        setPending(true)
        await act(project.slug, 'project.refresh', {})
        setPending(false)
      }}
    >
      ↻ Refresh
    </Button>
  )
}
