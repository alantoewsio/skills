// PROTOTYPE, throwaway. Variation B, "Dashboard": the project page is one dense
// overview (sync, PRs waiting on you, the Idea leaderboard with inline votes,
// recent Issues). Anything you open takes over the screen as a focus view with
// its actions pinned in a bar at the bottom; Esc or Back returns to the board.
import * as React from 'react'
import { type Project, ideaOf, issueKind, recentProjects, useStore } from '../data'
import { type Section, go, href, useRoute } from '../router'
import { AddIdeaButton, Button, Pager, ProjectSearch, useProjectDirectory, FileIssueDialog, Filter, ItemList, PrConversation, PrFiles, ReviewActions, VoteControl } from '../components'
import {
  ACTIVE_IDEA, BranchTable, CommitList, IdeaDetail, IdeaRow, IssueDetail, IssueRow, MissingProject, PrHeader, PrRow, ProjectFacts,
  RefreshButton, type StateFilter, StatusBlock, behindBranches, byState, ideasOf, needsReview, openPrs,
} from '../views'

export function VariationB() {
  const { projects } = useStore()
  const route = useRoute()
  const p = projects.find((x) => x.slug === route.slug)
  return (
    <div className="b-shell">
      <header className="b-top">
        <a className="b-brand" href={href()}>dev-skills UI</a>
        <nav className="b-chips" aria-label="Projects">
          {recentProjects(projects, 5).map((x) => <a key={x.slug} href={href(x.slug)} className={`chip ${x.slug === route.slug ? 'active' : ''} ${x.missing ? 'missing' : ''}`}>{x.name.split('/')[1]}</a>)}
          {projects.length > 5 && <a className="chip chip-more" href={href()}>More ({projects.length - 5}) →</a>}
        </nav>
        {p && !p.missing && <RefreshButton p={p} />}
      </header>
      {!p ? <Home /> : p.missing ? <div className="b-pad"><MissingProject p={p} /></div> : <Board p={p} />}
      {p && !p.missing && route.section !== 'status' && <Focus p={p} section={route.section} id={route.id} />}
    </div>
  )
}

function Home() {
  const { projects } = useStore()
  const dir = useProjectDirectory(projects, 12)
  return (
    <div className="b-home-wrap">
    <ProjectSearch value={dir.query} onChange={dir.setQuery} count={dir.matches.length} total={dir.total} />
    {dir.matches.length === 0 && <p className="empty">No project matches “{dir.query}”.</p>}
    <div className="b-home">
      {dir.items.map((p) => (
        <a key={p.slug} href={href(p.slug)} className={`b-card ${p.missing ? 'missing' : ''}`}>
          <h2>{p.name}{p.stub && <span className="stub">stub</span>}</h2>
          <p className="muted small"><code>{p.local.path}</code></p>
          <ProjectFacts p={p} />
          {!p.missing && <p className="small">{needsReview(p).length} PRs need review · {ideasOf(p).filter((i) => i.status === 'new').length} new Ideas</p>}
        </a>
      ))}
    </div>
    <Pager page={dir.page} pageCount={dir.pageCount} onPageChange={dir.setPage} />
    </div>
  )
}

function Panel({ title, action, children, className }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return <section className={`b-panel ${className ?? ''}`}><header><h3>{title}</h3>{action}</header>{children}</section>
}

function Board({ p }: { p: Project }) {
  const [filing, setFiling] = React.useState(false)
  const ideas = ideasOf(p).filter((i) => ACTIVE_IDEA.has(i.status)).slice(0, 8)
  const behind = behindBranches(p)
  return (
    <div className="b-board">
      <Panel title="Sync with GitHub" className="span-2" action={<a href={href(p.slug, 'branches')}>All {p.branches.length} branches →</a>}>
        <StatusBlock p={p} />
        {behind.length > 0 && <BranchTable p={{ ...p, branches: behind }} />}
      </Panel>
      <Panel title={`Waiting on review (${needsReview(p).length})`} action={<a href={href(p.slug, 'prs')}>All PRs →</a>}>
        <ul className="b-list">{openPrs(p).map((pr) => <li key={pr.number}><a href={href(p.slug, 'prs', pr.number)}><PrRow pr={pr} /></a></li>)}
          {openPrs(p).length === 0 && <li className="empty">No open PRs.</li>}</ul>
      </Panel>
      <Panel title="Idea leaderboard" className="row-2" action={<a href={href(p.slug, 'ideas')}>All Ideas →</a>}>
        <div className="add-idea add-idea-inline"><AddIdeaButton slug={p.slug} /></div>
        <ol className="b-leader">{ideas.map((idea) => (
          <li key={idea.id}>
            <a href={href(p.slug, 'ideas', idea.id)} className="b-leader-name"><span className="num">#{idea.id}</span> {idea.name} <span className={`badge status-${idea.status}`}>{idea.status}</span></a>
            <VoteControl slug={p.slug} idea={idea} compact />
          </li>
        ))}</ol>
      </Panel>
      <Panel title="Recent Issues" action={<span className="b-actions"><Button className="btn btn-small" onClick={() => setFiling(true)}>File Issue</Button><a href={href(p.slug, 'issues')}>All →</a></span>}>
        <ul className="b-list">{p.issues.filter((i) => !i.labels.includes('idea')).slice(0, 6).map((i) => <li key={i.number}><a href={href(p.slug, 'issues', i.number)}><IssueRow p={p} issue={i} /></a></li>)}</ul>
      </Panel>
      <Panel title={`origin/${p.local.defaultBranch.name}`}><CommitList p={p} limit={6} /></Panel>
      <FileIssueDialog project={p} open={filing} onOpenChange={setFiling} />
    </div>
  )
}

/** Full-screen focus view over the board. */
function Focus({ p, section, id }: { p: Project; section: Section; id: string | null }) {
  const close = () => go(p.slug)
  React.useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target as HTMLElement).closest('[role="dialog"], input, textarea')) close() }
    window.addEventListener('keydown', on); return () => window.removeEventListener('keydown', on)
  })
  return (
    <div className="b-focus" role="region" aria-label="Focus view">
      <header className="b-focus-top"><Button className="btn" onClick={close}>← Board</Button><span className="muted">{p.name} / {section}{id ? ` / #${id}` : ''}</span></header>
      <div className="b-focus-body">
        {section === 'branches' && <BranchTable p={p} />}
        {section === 'prs' && (id ? <PrFocus p={p} id={id} /> : <ListFocus p={p} kind="prs" />)}
        {section === 'issues' && (id ? <IssueFocus p={p} id={id} /> : <ListFocus p={p} kind="issues" />)}
        {section === 'ideas' && (id ? <IdeaFocus p={p} id={id} /> : <ListFocus p={p} kind="ideas" />)}
      </div>
    </div>
  )
}

function ListFocus({ p, kind }: { p: Project; kind: 'prs' | 'issues' | 'ideas' }) {
  const [f, setF] = React.useState<StateFilter>('open')
  const opts = [{ value: 'open' as const, label: 'Open' }, { value: 'closed' as const, label: 'Closed' }, { value: 'all' as const, label: 'All' }]
  if (kind === 'prs') {
    const xs = byState(p.prs, f)
    return <div className="b-listfocus"><Filter label="PR state" value={f} onChange={setF} options={opts} />
      <ItemList label="Pull requests" items={xs.map((x) => ({ ...x, value: String(x.number) }))} value={null} onChange={(v) => v && go(p.slug, 'prs', v)} render={(x) => <PrRow pr={x} />} /></div>
  }
  if (kind === 'issues') {
    const xs = byState(p.issues, f).filter((i) => !i.labels.includes('idea'))
    return <div className="b-listfocus"><Filter label="Issue state" value={f} onChange={setF} options={opts} />
      <ItemList label="Issues" items={xs.map((x) => ({ ...x, value: String(x.number) }))} value={null} onChange={(v) => v && go(p.slug, 'issues', v)} render={(x) => <IssueRow p={p} issue={x} />} /></div>
  }
  const xs = byState(p.issues, f).map(ideaOf).filter((i) => i !== null).sort((a, b) => b!.score - a!.score)
  return <div className="b-listfocus"><Filter label="Idea state" value={f} onChange={setF} options={opts} />
    <ItemList label="Ideas" items={xs.map((x) => ({ ...x!, value: String(x!.id) }))} value={null} onChange={(v) => v && go(p.slug, 'ideas', v)} render={(x) => <IdeaRow idea={x} />} /></div>
}

function PrFocus({ p, id }: { p: Project; id: string }) {
  const pr = p.prs.find((x) => String(x.number) === id)
  if (!pr) return <p className="empty">No PR #{id}.</p>
  return (
    <div className="b-pr">
      <PrHeader p={p} pr={pr} />
      <div className="b-pr-cols">
        <div className="b-pr-files"><PrFiles pr={pr} layout="side" /></div>
        <aside className="b-pr-convo"><h3>Conversation</h3><PrConversation pr={pr} /></aside>
      </div>
      <footer className="b-actionbar"><span className="muted">Review #{pr.number} as you</span><ReviewActions slug={p.slug} pr={pr} /></footer>
    </div>
  )
}

function IssueFocus({ p, id }: { p: Project; id: string }) {
  const issue = p.issues.find((x) => String(x.number) === id)
  if (!issue) return <p className="empty">No Issue #{id}.</p>
  return <div className="b-narrow"><IssueDetail p={p} issue={issue} /><p className="muted small">Kind: {issueKind(p, issue)}</p></div>
}

function IdeaFocus({ p, id }: { p: Project; id: string }) {
  const idea = ideasOf(p).find((x) => String(x.id) === id)
  if (!idea) return <p className="empty">No Idea #{id}.</p>
  return <div className="b-narrow"><IdeaDetail p={p} idea={idea} /></div>
}
