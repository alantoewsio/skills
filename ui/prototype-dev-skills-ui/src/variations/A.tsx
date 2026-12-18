// PROTOTYPE, throwaway. Variation A, "Workspace": a persistent sidebar (projects,
// then sections with counts) and a list/detail split in the main area. Closest
// to a GitHub-like app; every section has the same list-then-detail rhythm.
import * as React from 'react'
import { type PR, type Project, useStore } from '../data'
import { type Section, go, href, useRoute } from '../router'
import { AddIdeaButton, FileIssueButton, Button, ProjectTabs, Pager, ProjectSearch, useProjectDirectory, FileIssueDialog, Filter, ItemList, PrConversation, PrFiles, ReviewActions, Tabs, TabsList, TabsPanel, TabsTab } from '../components'
import {
  ACTIVE_IDEA, BranchTable, CommitList, IdeaDetail, IdeaRow, IssueDetail, IssueRow, MissingProject, PrDialog, PrHeader, PrSummary, ReleaseTickets, TestSummary, PrRow, ProjectFacts,
  RefreshButton, type StateFilter, StatusBlock, byState, ideasOf, openPrs,
} from '../views'
import { issueKind } from '../data'

const SECTIONS: { key: Section; label: string }[] = [
  { key: 'status', label: 'Status' }, { key: 'branches', label: 'Branches' }, { key: 'prs', label: 'Pull requests' },
  { key: 'issues', label: 'Issues' }, { key: 'ideas', label: 'Ideas' },
]

export function VariationA() {
  const { projects } = useStore()
  const route = useRoute()
  const p = projects.find((x) => x.slug === route.slug)
  return (
    <div className="a-shell">
      <header className="a-bar">
        <a className="a-brand" href={href()}>dev-skills UI</a>
        <ProjectTabs projects={projects} current={route.slug} />
      </header>
      <nav className="a-side" aria-label="Sections">
        {p && <div className="a-side-project">{p.name}</div>}
        {p && !p.missing && (
          <ul className="a-sections">
            {SECTIONS.map((s) => (
              <li key={s.key}><a href={href(p.slug, s.key)} className={route.section === s.key ? 'active' : ''}>
                {s.label}<span className="count">{count(p, s.key)}</span></a></li>
            ))}
          </ul>
        )}
      </nav>
      <main className="a-main">{!p ? <Home /> : p.missing ? <MissingProject p={p} /> : <ProjectView p={p} section={route.section} id={route.id} />}</main>
    </div>
  )
}

const count = (p: Project, s: Section) => s === 'prs' ? openPrs(p).length
  : s === 'issues' ? p.issues.filter((i) => i.state === 'OPEN' && !i.labels.includes('idea')).length
  : s === 'ideas' ? ideasOf(p).filter((i) => ACTIVE_IDEA.has(i.status)).length
  : s === 'branches' ? p.branches.length : ''

function Home() {
  const { projects } = useStore()
  const dir = useProjectDirectory(projects, 10)
  return (
    <section className="a-home">
      <h1>Projects</h1>
      <p className="muted">Every project registered with <code>/dev-skills-ui</code> on this machine, served from one port. Most recently used first.</p>
      <ProjectSearch value={dir.query} onChange={dir.setQuery} count={dir.matches.length} total={dir.total} />
      {dir.matches.length === 0 ? <p className="empty">No project matches “{dir.query}”.</p> : <table className="table">
        <thead><tr><th>Project</th><th>Folder</th><th>State</th></tr></thead>
        <tbody>{dir.items.map((p) => (
          <tr key={p.slug} className="clickable" onClick={() => go(p.slug)}>
            <td><a href={href(p.slug)}>{p.name}</a>{p.stub && <span className="stub">stub</span>}</td>
            <td><code className="muted">{p.local.path}</code></td>
            <td><ProjectFacts p={p} /></td>
          </tr>
        ))}</tbody>
      </table>}
      <Pager page={dir.page} pageCount={dir.pageCount} onPageChange={dir.setPage} />
    </section>
  )
}

function ProjectView({ p, section, id }: { p: Project; section: Section; id: string | null }) {
  const [filing, setFiling] = React.useState(false)
  return (
    <>
      <header className="a-top">
        <h1>{p.name}</h1>
        <div className="a-top-actions"><RefreshButton p={p} /><Button className="btn btn-small" onClick={() => setFiling(true)}>File Issue</Button></div>
      </header>
      {section === 'status' && <StatusPage p={p} />}
      {section === 'branches' && <div className="a-pad"><BranchTable p={p} /></div>}
      {section === 'prs' && <PrSplit p={p} id={id} />}
      {section === 'issues' && <IssueSplit p={p} id={id} />}
      {section === 'ideas' && <IdeaSplit p={p} id={id} />}
      <FileIssueDialog project={p} open={filing} onOpenChange={setFiling} />
    </>
  )
}

function StatusPage({ p }: { p: Project }) {
  const [openPr, setOpenPr] = React.useState<PR | null>(null)
  return (
    <div className="a-pad">
      <StatusBlock p={p} />
      <TestSummary p={p} />
      <ReleaseTickets p={p} onOpenPr={setOpenPr} />
      <h3>Recent commits on origin/{p.local.defaultBranch.name}</h3><CommitList p={p} />
      <PrDialog p={p} pr={openPr} onClose={() => setOpenPr(null)} />
    </div>
  )
}

function Split({ list, detail }: { list: React.ReactNode; detail: React.ReactNode }) {
  return <div className="a-split"><div className="a-list">{list}</div><div className="a-detail">{detail}</div></div>
}

function PrSplit({ p, id }: { p: Project; id: string | null }) {
  const [f, setF] = React.useState<StateFilter>('open')
  const prs = byState(p.prs, f)
  const pr = p.prs.find((x) => String(x.number) === id) ?? prs[0]
  return (
    <Split
      list={<>
        <div className="list-tools"><Filter label="PR state" value={f} onChange={setF} options={[{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }, { value: 'all', label: 'All' }]} /></div>
        <ItemList label="Pull requests" items={prs.map((x) => ({ ...x, value: String(x.number) }))} value={pr ? String(pr.number) : null}
          onChange={(v) => v && go(p.slug, 'prs', v)} render={(x) => <PrRow pr={x} />} empty="No pull requests." />
      </>}
      detail={pr ? (
        <article className="detail">
          <PrSummary p={p} pr={pr} />
          <Tabs defaultValue="files" className="detail-tabs">
            <TabsList aria-label="Pull request" className="tablist"><TabsTab value="conversation" className="tab">Conversation</TabsTab><TabsTab value="files" className="tab">Files changed</TabsTab></TabsList>
            <TabsPanel value="conversation"><PrConversation pr={pr} /></TabsPanel>
            <TabsPanel value="files"><PrFiles pr={pr} layout="stack" /></TabsPanel>
          </Tabs>
        </article>
      ) : <p className="empty">Pick a pull request.</p>}
    />
  )
}

function IssueSplit({ p, id }: { p: Project; id: string | null }) {
  const [f, setF] = React.useState<StateFilter>('open')
  const [kind, setKind] = React.useState<'all' | 'ticket' | 'other'>('all')
  const issues = byState(p.issues, f).filter((i) => !i.labels.includes('idea')).filter((i) => kind === 'all' || issueKind(p, i) === kind)
  const issue = p.issues.find((x) => String(x.number) === id) ?? issues[0]
  return (
    <Split
      list={<>
        <div className="list-tools">
          <Filter label="Issue state" value={f} onChange={setF} options={[{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }, { value: 'all', label: 'All' }]} />
          <Filter label="Issue kind" value={kind} onChange={setKind} options={[{ value: 'all', label: 'All' }, { value: 'ticket', label: 'Tickets' }, { value: 'other', label: 'Other' }]} />
          <span className="list-tools-end"><FileIssueButton project={p} /></span>
        </div>
        <ItemList label="Issues" items={issues.map((x) => ({ ...x, value: String(x.number) }))} value={issue ? String(issue.number) : null}
          onChange={(v) => v && go(p.slug, 'issues', v)} render={(x) => <IssueRow p={p} issue={x} />} empty="No Issues match." />
      </>}
      detail={issue ? <IssueDetail p={p} issue={issue} prInModal /> : <p className="empty">Pick an Issue.</p>}
    />
  )
}

function IdeaSplit({ p, id }: { p: Project; id: string | null }) {
  const [f, setF] = React.useState<'active' | 'done' | 'rejected' | 'all'>('active')
  const ideas = ideasOf(p).filter((i) => f === 'all' || (f === 'active' ? ACTIVE_IDEA.has(i.status) : f === 'done' ? i.status === 'done' || i.status === 'development' : i.status === 'rejected' || i.status === 'merged'))
  const idea = ideasOf(p).find((x) => String(x.id) === id) ?? ideas[0]
  return (
    <Split
      list={<>
        <div className="list-tools"><Filter label="Idea status" value={f} onChange={setF} options={[{ value: 'active', label: 'Active' }, { value: 'done', label: 'Done' }, { value: 'rejected', label: 'Rejected' }, { value: 'all', label: 'All' }]} />
          <span className="list-tools-end"><AddIdeaButton slug={p.slug} /></span></div>
        <ItemList label="Ideas" items={ideas.map((x) => ({ ...x, value: String(x.id) }))} value={idea ? String(idea.id) : null}
          onChange={(v) => v && go(p.slug, 'ideas', v)} render={(x) => <IdeaRow idea={x} />} empty="No Ideas match." />
      </>}
      detail={idea ? <IdeaDetail p={p} idea={idea} prInModal /> : <p className="empty">Pick an Idea.</p>}
    />
  )
}
