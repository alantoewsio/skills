// PROTOTYPE, throwaway. Content blocks (not layouts) the variations arrange as
// they like: selectors over a Project, and the bodies of detail views.
import * as React from 'react'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { type Idea, type Issue, type PR, type Project, ideaOf, issueKind, relTime, runAction } from './data'
import { Modal, PrConversation, PrFiles, ReviewActions, Tabs, TabsList, TabsPanel, TabsTab, Button, CopyCommand, EditIdeaDialog, IdeaTrack, IssueTrack, Label, Markdown, NextCommands, ReviewBadge, StateBadge, SyncBadge, UpdateButton, VoteControl } from './components'

// ---------------------------------------------------------------- selectors
export const ideasOf = (p: Project) => p.issues.map(ideaOf).filter((i): i is Idea => i !== null)
  .sort((a, b) => b.score - a.score || a.added.localeCompare(b.added))
export const openPrs = (p: Project) => p.prs.filter((x) => x.state === 'OPEN')
export const needsReview = (p: Project) => openPrs(p).filter((x) => !x.isDraft && x.reviewDecision !== 'APPROVED')
export const behindBranches = (p: Project) => p.branches.filter((b) => b.behind > 0)
export const lastRun = (p: Project) => p.runs[0]
export const ACTIVE_IDEA = new Set(['new', 'grooming', 'has-spec', 'has-tickets', 'planning'])

export type StateFilter = 'open' | 'closed' | 'all'
export const byState = <T extends { state: string }>(xs: T[], f: StateFilter) =>
  f === 'all' ? xs : xs.filter((x) => (f === 'open' ? x.state === 'OPEN' : x.state !== 'OPEN'))

// ---------------------------------------------------------------- status
export function CiBadge({ p }: { p: Project }) {
  const r = lastRun(p)
  if (!r) return <span className="badge">no CI runs</span>
  const c = r.status !== 'completed' ? 'running' : r.conclusion
  return <span className={`badge ci-${c}`} title={`${r.name}: ${r.displayTitle}`}>CI {c}</span>
}

export function SyncSummary({ p }: { p: Project }) {
  const d = p.local.defaultBranch
  const main = p.branches.find((b) => b.name === d.name)
  return (
    <div className="sync-summary">
      <div className="sync-line">
        <span className="muted">default</span> <code>{d.name}</code>
        {main ? <SyncBadge b={main} /> : <span className="badge">not checked out</span>}
        {main && <UpdateButton project={p} b={main} />}
      </div>
      <div className="sync-line">
        <span className="muted">on</span> <code>{p.local.currentBranch}</code>
        {p.local.dirtyFiles > 0 ? <span className="badge sync-dirty">{p.local.dirtyFiles} uncommitted</span> : <span className="badge sync-ok">clean</span>}
      </div>
    </div>
  )
}

export function StatusBlock({ p }: { p: Project }) {
  return (
    <div className="status-block">
      <div className="status-row">
        <SyncSummary p={p} />
        <div className="status-facts">
          <CiBadge p={p} />
          <span className="badge">{openPrs(p).length} open PRs</span>
          <span className="badge">{p.issues.filter((i) => i.state === 'OPEN' && !i.labels.includes('idea')).length} open Issues</span>
          <span className="badge">{ideasOf(p).filter((i) => ACTIVE_IDEA.has(i.status)).length} active Ideas</span>
        </div>
      </div>
      <p className="muted small">Local folder <code>{p.local.path}</code>, compared with <a href={p.url} target="_blank" rel="noreferrer">{p.name}</a>. Fetched on load.</p>
    </div>
  )
}

export function CommitList({ p, limit = 8 }: { p: Project; limit?: number }) {
  return <ul className="commits">{p.commits.slice(0, limit).map((c) => (
    <li key={c.sha}><code>{c.sha}</code> <span className="commit-subject">{c.subject}</span> <span className="muted">{c.author}, {relTime(c.date)}</span></li>
  ))}</ul>
}

export function BranchTable({ p }: { p: Project }) {
  const prFor = (name: string) => p.prs.find((x) => x.headRefName === name && x.state === 'OPEN')
  return (
    <table className="table">
      <thead><tr><th>Branch</th><th>vs upstream</th><th>Last commit</th><th>PR</th><th /></tr></thead>
      <tbody>{p.branches.map((b) => {
        const pr = prFor(b.name)
        return (
          <tr key={b.name} className={b.name === p.local.currentBranch ? 'current' : ''}>
            <td><code>{b.name}</code>{b.name === p.local.currentBranch && <span className="badge">checked out</span>}</td>
            <td><SyncBadge b={b} /></td>
            <td><span className="commit-subject">{b.subject}</span> <span className="muted">{relTime(b.date)}</span></td>
            <td>{pr ? <a href={`#/${p.slug}/prs/${pr.number}`}>#{pr.number}</a> : <span className="muted">none</span>}</td>
            <td><UpdateButton project={p} b={b} /></td>
          </tr>
        )
      })}</tbody>
    </table>
  )
}

// ---------------------------------------------------------------- rows (used inside ItemList)
export const PrRow = ({ pr }: { pr: PR }) => (
  <div className="row">
    <div className="row-main"><span className="num">#{pr.number}</span> <span className="row-title">{pr.title}</span></div>
    <div className="row-meta"><StateBadge state={pr.state} draft={pr.isDraft} /><ReviewBadge decision={pr.reviewDecision} />
      <span className="muted">{pr.headRefName} · {pr.author} · {relTime(pr.updatedAt)}</span>
      <span className="add">+{pr.additions}</span><span className="del">−{pr.deletions}</span></div>
  </div>
)
export const IssueRow = ({ p, issue }: { p: Project; issue: Issue }) => (
  <div className="row">
    <div className="row-main"><span className="num">#{issue.number}</span> <span className="row-title">{issue.title}</span></div>
    <div className="row-meta"><StateBadge state={issue.state} /><span className={`badge kind-${issueKind(p, issue)}`}>{issueKind(p, issue)}</span>
      {issue.labels.filter((l) => !l.startsWith('idea')).map((l) => <Label key={l} name={l} />)}
      <span className="muted">{issue.author} · {relTime(issue.updatedAt)}</span></div>
  </div>
)
export const IdeaRow = ({ idea }: { idea: Idea }) => (
  <div className="row row-idea">
    <span className="score" title="Score">{idea.score}</span>
    <div><div className="row-main"><span className="num">#{idea.id}</span> <span className="row-title">{idea.name}</span></div>
      <div className="row-meta"><span className={`badge status-${idea.status}`}>{idea.status}</span><span className="muted">added {idea.added}</span>
        {idea.linked !== 'none' && <span className="muted">→ {idea.linked}</span>}</div></div>
  </div>
)

// ---------------------------------------------------------------- details
export function PrHeader({ p, pr }: { p: Project; pr: PR }) {
  return (
    <header className="detail-head">
      <h2><span className="num">#{pr.number}</span> {pr.title}</h2>
      <div className="row-meta"><StateBadge state={pr.state} draft={pr.isDraft} /><ReviewBadge decision={pr.reviewDecision} />
        <span className="muted"><code>{pr.headRefName}</code> → <code>{pr.baseRefName}</code> · {pr.author} · {pr.changedFiles} files</span>
        <span className="add">+{pr.additions}</span><span className="del">−{pr.deletions}</span>
        <a className="muted" href={`${p.url}/pull/${pr.number}`} target="_blank" rel="noreferrer">on GitHub ↗</a></div>
    </header>
  )
}

let summaryOpen = true // remembered while you move between PRs, like a real app would per session

/** The PR's title, meta and review buttons; collapses to the title line to give the diff more room. */
export function PrSummary({ p, pr }: { p: Project; pr: PR }) {
  const [open, setOpen] = React.useState(summaryOpen)
  return (
    <Collapsible open={open} onOpenChange={(o: boolean) => { summaryOpen = o; setOpen(o) }} className="pr-summary">
      <div className="pr-summary-head">
        <CollapsibleTrigger className="btn btn-ghost btn-icon-ghost summary-toggle" aria-label={open ? 'Collapse summary' : 'Expand summary'}>
          <span aria-hidden="true">{open ? '▾' : '▸'}</span></CollapsibleTrigger>
        <h2><span className="num">#{pr.number}</span> {pr.title}</h2>
        {!open && <span className="pr-summary-mini"><StateBadge state={pr.state} draft={pr.isDraft} /><ReviewBadge decision={pr.reviewDecision} /></span>}
      </div>
      <CollapsiblePanel className="pr-summary-panel">
        <div className="row-meta"><StateBadge state={pr.state} draft={pr.isDraft} /><ReviewBadge decision={pr.reviewDecision} />
          <span className="muted"><code>{pr.headRefName}</code> → <code>{pr.baseRefName}</code> · {pr.author} · {pr.changedFiles} files</span>
          <span className="add">+{pr.additions}</span><span className="del">−{pr.deletions}</span>
          <a className="muted" href={`${p.url}/pull/${pr.number}`} target="_blank" rel="noreferrer">on GitHub ↗</a></div>
        <ReviewActions slug={p.slug} pr={pr} />
      </CollapsiblePanel>
    </Collapsible>
  )
}

/** A pull request in a large modal: the same header, review actions and tabs as the PR view. */
export function PrDialog({ p, pr, onClose }: { p: Project; pr: PR | null; onClose: () => void }) {
  return (
    <Modal open={!!pr} onOpenChange={(o) => { if (!o) onClose() }} title={pr ? `Pull request #${pr.number}` : ''}>
      {pr && <div className="pr-modal-body">
        <PrSummary p={p} pr={pr} />
        <Tabs defaultValue="files" className="detail-tabs">
          <TabsList aria-label="Pull request" className="tablist"><TabsTab value="conversation" className="tab">Conversation</TabsTab><TabsTab value="files" className="tab">Files changed</TabsTab></TabsList>
          <TabsPanel value="conversation"><PrConversation pr={pr} /></TabsPanel>
          <TabsPanel value="files"><PrFiles pr={pr} layout="stack" /></TabsPanel>
        </Tabs>
        <p className="small"><a href={`#/${p.slug}/prs/${pr.number}`} onClick={onClose}>Open in Pull requests →</a></p>
      </div>}
    </Modal>
  )
}

export function IssueDetail({ p, issue, prInModal }: { p: Project; issue: Issue; prInModal?: boolean }) {
  const [openPr, setOpenPr] = React.useState<PR | null>(null)
  return (
    <article className="detail">
      <header className="detail-head">
        <h2><span className="num">#{issue.number}</span> {issue.title}</h2>
        <div className="row-meta"><StateBadge state={issue.state} /><span className={`badge kind-${issueKind(p, issue)}`}>{issueKind(p, issue)}</span>
          {issue.labels.map((l) => <Label key={l} name={l} />)}
          <span className="muted">{issue.author} · opened {relTime(issue.createdAt)} · {issue.comments} comments</span>
          <a className="muted" href={`${p.url}/issues/${issue.number}`} target="_blank" rel="noreferrer">on GitHub ↗</a></div>
      </header>
      {ideaOf(issue) ? <IdeaTrack idea={ideaOf(issue)!} /> : <IssueTrack p={p} issue={issue} onOpenPr={prInModal ? setOpenPr : undefined} />}
      <Markdown text={issue.body} />
      {issue.labels.includes('idea') && <p><a href={`#/${p.slug}/ideas/${issue.number}`}>Open as an Idea →</a></p>}
      {prInModal && <PrDialog p={p} pr={openPr} onClose={() => setOpenPr(null)} />}
    </article>
  )
}

export function IdeaDetail({ p, idea }: { p: Project; idea: Idea }) {
  const [editing, setEditing] = React.useState(false)
  return (
    <article className="detail">
      <header className="detail-head">
        <h2><span className="num">#{idea.id}</span> {idea.name}</h2>
        <div className="row-meta"><span className={`badge status-${idea.status}`}>{idea.status}</span>
          <span className="muted">added {idea.added}</span>
          <span className="muted">linked: {idea.linked}</span>
          <Button className="btn btn-small" onClick={() => setEditing(true)}>Edit</Button></div>
      </header>
      <IdeaTrack idea={idea} />
      <VoteControl slug={p.slug} idea={idea} />
      <Markdown text={idea.description} />
      <NextCommands idea={idea} />
      {idea.status === 'new' && <div className="next-commands"><span className="muted">Merge (skill):</span><CopyCommand command={`/merge-ideas ${idea.id} <other ids>`} /></div>}
      <EditIdeaDialog slug={p.slug} idea={idea} open={editing} onOpenChange={setEditing} />
    </article>
  )
}

export function RefreshButton({ p }: { p: Project }) {
  return <Button className="btn btn-small" onClick={() => runAction(p.slug, 'project.refresh', {})}>↻ Refresh</Button>
}

export function ProjectFacts({ p }: { p: Project }) {
  if (p.missing) return <span className="badge sync-gone">folder missing</span>
  const behind = behindBranches(p).length
  return (
    <span className="project-facts">
      <code>{p.local.currentBranch}</code>
      {p.local.defaultBranch.behind ? <span className="badge sync-behind">{p.local.defaultBranch.name} {p.local.defaultBranch.behind} behind</span> : <span className="badge sync-ok">{p.local.defaultBranch.name} in sync</span>}
      {behind > 0 && <span className="badge sync-behind">{behind} branches behind</span>}
      <span className="badge">{openPrs(p).length} open PRs</span>
      <CiBadge p={p} />
    </span>
  )
}

export function MissingProject({ p }: { p: Project }) {
  return (
    <div className="missing">
      <h2>{p.name}</h2>
      <p>The folder <code>{p.local.path}</code> is gone. It stays listed until you remove it.</p>
      <CopyCommand command="/dev-skills-ui forget" />
      <p className="muted small">Run that inside the project to forget it (here it would come from the homepage; stubbed).</p>
    </div>
  )
}
