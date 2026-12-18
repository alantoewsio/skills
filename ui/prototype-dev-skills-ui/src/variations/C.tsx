// PROTOTYPE, throwaway. Variation C, "Queue": keyboard first. One feed per
// project; its Inbox tab mixes everything that wants you (PRs to review,
// branches behind, new Ideas, Issues needing triage). The detail pane on the
// right acts on the picked item with single-key shortcuts, and Ctrl+K opens a
// command palette for everything else, across every project.
import * as React from 'react'
import { Command, CommandEmpty, CommandGroup, CommandGroupLabel, CommandInput, CommandItem, CommandList } from '@ui-sdk/react/command'
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from '@ui-sdk/react/dialog'
import { type Branch, type Idea, type Issue, type PR, type Project, ideaOf, runAction, useStore } from '../data'
import { type Section, go, href, useRoute } from '../router'
import {
  EditIdeaDialog, FileIssueDialog, IdeaTrack, ProjectTabs, Pager, ProjectSearch, useProjectDirectory, ItemList, PrConversation, PrFiles, ReviewDialog, SyncBadge, Tabs, TabsList, TabsTab, VoteControl,
  NextCommands, Markdown, AddIdeaButton, FileIssueButton,
} from '../components'
import { BranchTable, IdeaRow, IssueDetail, IssueRow, MissingProject, PrHeader, PrRow, ProjectFacts, StatusBlock, ideasOf, needsReview } from '../views'

type Item =
  | { value: string; kind: 'pr'; pr: PR; why?: string }
  | { value: string; kind: 'issue'; issue: Issue; why?: string }
  | { value: string; kind: 'idea'; idea: Idea; why?: string }
  | { value: string; kind: 'branch'; branch: Branch; why?: string }

type Tab = 'inbox' | 'prs' | 'issues' | 'ideas' | 'branches'
const TAB_OF: Record<Tab, Section> = { inbox: 'status', prs: 'prs', issues: 'issues', ideas: 'ideas', branches: 'branches' }

function itemsFor(p: Project, tab: Tab): Item[] {
  const prItems = (prs: PR[], why?: string) => prs.map((pr): Item => ({ value: `pr-${pr.number}`, kind: 'pr', pr, why }))
  const issueItems = (xs: Issue[], why?: string) => xs.map((issue): Item => ({ value: `issue-${issue.number}`, kind: 'issue', issue, why }))
  const ideaItems = (xs: Idea[], why?: string) => xs.map((idea): Item => ({ value: `idea-${idea.id}`, kind: 'idea', idea, why }))
  const branchItems = (xs: Branch[], why?: string) => xs.map((branch): Item => ({ value: `branch-${branch.name}`, kind: 'branch', branch, why }))
  switch (tab) {
    case 'inbox': return [
      ...branchItems(p.branches.filter((b) => b.behind > 0), 'behind its upstream'),
      ...prItems(needsReview(p), 'waiting on review'),
      ...issueItems(p.issues.filter((i) => i.state === 'OPEN' && i.labels.includes('needs-triage') && !i.labels.includes('idea')), 'needs triage'),
      ...ideaItems(ideasOf(p).filter((i) => i.status === 'new'), 'new Idea'),
    ]
    case 'prs': return prItems(p.prs)
    case 'issues': return issueItems(p.issues.filter((i) => !i.labels.includes('idea')))
    case 'ideas': return ideaItems(ideasOf(p))
    case 'branches': return branchItems(p.branches)
  }
}

export function VariationC() {
  const { projects } = useStore()
  const route = useRoute()
  const p = projects.find((x) => x.slug === route.slug)
  const [palette, setPalette] = React.useState(false)
  React.useEffect(() => {
    const on = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette(true) } }
    window.addEventListener('keydown', on); return () => window.removeEventListener('keydown', on)
  }, [])
  return (
    <div className="c-shell">
      <header className="c-top">
        <a href={href()} className="c-brand">dev-skills UI</a>
        <ProjectTabs projects={projects} current={route.slug} />
        <button type="button" className="c-k" onClick={() => setPalette(true)}>Search or run… <kbd>Ctrl K</kbd></button>
      </header>
      {!p ? <Home /> : p.missing ? <div className="c-pad"><MissingProject p={p} /></div> : <Queue p={p} />}
      <Palette open={palette} onOpenChange={setPalette} />
    </div>
  )
}

function Home() {
  const { projects } = useStore()
  const dir = useProjectDirectory(projects, 10)
  return (
    <div className="c-home">
      <p className="muted">Projects on this machine, most recently used first. Type to search; Tab to the list, arrow to one, Enter to open.</p>
      <div className="c-home-search"><ProjectSearch value={dir.query} onChange={dir.setQuery} count={dir.matches.length} total={dir.total} /></div>
      <ItemList label="Projects" empty={`No project matches “${dir.query}”.`} items={dir.items.map((p) => ({ ...p, value: p.slug }))} value={null} onChange={(v) => v && go(v)}
        render={(p) => <div className="row"><div className="row-main"><span className="row-title">{p.name}</span>{p.stub && <span className="stub">stub</span>}</div><div className="row-meta"><ProjectFacts p={p} /></div></div>} />
      <div className="c-home-search"><Pager page={dir.page} pageCount={dir.pageCount} onPageChange={dir.setPage} /></div>
    </div>
  )
}

function Queue({ p }: { p: Project }) {
  const route = useRoute()
  const tab: Tab = route.section === 'status' ? 'inbox' : (route.section as Tab)
  const items = itemsFor(p, tab)
  const [picked, setPicked] = React.useState<string | null>(null)
  React.useEffect(() => setPicked(route.id ?? items[0]?.value ?? null), [p.slug, tab, route.id])
  const item = items.find((i) => i.value === picked) ?? items[0]
  return (
    <div className="c-body">
      <div className="c-left">
        <StatusBlock p={p} />
        <Tabs value={tab} onValueChange={(v) => go(p.slug, TAB_OF[v as Tab])} className="c-tabs">
          <TabsList aria-label="Feed" className="tablist">
            <TabsTab value="inbox" className="tab">Inbox <span className="count">{itemsFor(p, 'inbox').length}</span></TabsTab>
            <TabsTab value="prs" className="tab">PRs</TabsTab>
            <TabsTab value="issues" className="tab">Issues</TabsTab>
            <TabsTab value="ideas" className="tab">Ideas</TabsTab>
            <TabsTab value="branches" className="tab">Branches</TabsTab>
          </TabsList>
        </Tabs>
        {tab === 'issues' && <div className="list-tools list-tools-bare"><span className="list-tools-end"><FileIssueButton project={p} /></span></div>}
        {tab === 'ideas' && <div className="list-tools list-tools-bare"><span className="list-tools-end"><AddIdeaButton slug={p.slug} /></span></div>}
        <ItemList label="Feed" items={items} value={item?.value ?? null} onChange={setPicked} empty="Inbox zero." render={(i) => (
          <div className="c-item">
            {i.why && <span className="c-why">{i.why}</span>}
            {i.kind === 'pr' && <PrRow pr={i.pr} />}
            {i.kind === 'issue' && <IssueRow p={p} issue={i.issue} />}
            {i.kind === 'idea' && <IdeaRow idea={i.idea} />}
            {i.kind === 'branch' && <div className="row"><div className="row-main"><code>{i.branch.name}</code></div><div className="row-meta"><SyncBadge b={i.branch} /><span className="muted">{i.branch.subject}</span></div></div>}
          </div>
        )} />
        <Keys />
      </div>
      <div className="c-right">{item ? <Detail p={p} item={item} /> : <p className="empty">Nothing picked.</p>}</div>
    </div>
  )
}

function Keys() {
  return <p className="c-keys muted small"><kbd>↑↓</kbd> move · <kbd>a</kbd> approve · <kbd>r</kbd> request changes · <kbd>u</kbd> update branch · <kbd>+</kbd>/<kbd>-</kbd> vote 1 (Shift ×5) · <kbd>e</kbd> edit Idea · <kbd>n</kbd> file Issue · <kbd>Ctrl K</kbd> everything</p>
}

function Detail({ p, item }: { p: Project; item: Item }) {
  const [review, setReview] = React.useState<'approve' | 'changes' | null>(null)
  const [editing, setEditing] = React.useState(false)
  const [filing, setFiling] = React.useState(false)
  React.useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.ctrlKey || e.metaKey || e.altKey || t.closest('input, textarea, [role="dialog"], [contenteditable]')) return
      if (e.key === 'n') { e.preventDefault(); setFiling(true) }
      if (item.kind === 'pr' && item.pr.state === 'OPEN') {
        if (e.key === 'a') { e.preventDefault(); setReview('approve') }
        if (e.key === 'r') { e.preventDefault(); setReview('changes') }
      }
      if (item.kind === 'idea') {
        const step = e.shiftKey ? 5 : 1
        if (e.key === '+' || e.key === '=') runAction(p.slug, 'idea.vote', { id: item.idea.id, delta: step })
        if (e.key === '-' || e.key === '_') runAction(p.slug, 'idea.vote', { id: item.idea.id, delta: -step })
        if (e.key === 'e') { e.preventDefault(); setEditing(true) }
      }
      if (item.kind === 'branch' && e.key === 'u' && item.branch.behind) runAction(p.slug, 'repo.fastForward', { branch: item.branch.name })
    }
    window.addEventListener('keydown', on); return () => window.removeEventListener('keydown', on)
  }, [item, p.slug])
  return (
    <div className="c-detail">
      {item.kind === 'pr' && <>
        <PrHeader p={p} pr={item.pr} />
        {item.pr.state === 'OPEN' && <p className="c-hint"><kbd>a</kbd> Approve · <kbd>r</kbd> Request changes</p>}
        <PrFiles pr={item.pr} layout="side" />
        <h3>Conversation</h3><PrConversation pr={item.pr} />
        <ReviewDialog slug={p.slug} pr={item.pr} kind={review ?? 'approve'} open={review !== null} onOpenChange={(o) => !o && setReview(null)} />
      </>}
      {item.kind === 'issue' && <IssueDetail p={p} issue={item.issue} />}
      {item.kind === 'idea' && <>
        <h2><span className="num">#{item.idea.id}</span> {item.idea.name}</h2>
        <p className="c-hint"><kbd>+</kbd>/<kbd>-</kbd> vote · <kbd>e</kbd> edit · status <span className={`badge status-${item.idea.status}`}>{item.idea.status}</span></p>
        <IdeaTrack idea={item.idea} />
        <VoteControl slug={p.slug} idea={item.idea} />
        <Markdown text={item.idea.description} />
        <NextCommands idea={item.idea} />
        <EditIdeaDialog slug={p.slug} idea={item.idea} open={editing} onOpenChange={setEditing} />
      </>}
      {item.kind === 'branch' && <>
        <h2><code>{item.branch.name}</code></h2>
        <p className="c-hint">{item.branch.behind ? <><kbd>u</kbd> fast-forward from {item.branch.upstream}</> : 'Nothing to update.'}</p>
        <BranchTable p={{ ...p, branches: [item.branch] }} />
      </>}
      <FileIssueDialog project={p} open={filing} onOpenChange={setFiling} />
    </div>
  )
}

function Palette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { projects } = useStore()
  const route = useRoute()
  const p = projects.find((x) => x.slug === route.slug)
  const run = (value: string) => {
    onOpenChange(false)
    const [kind, a, b] = value.split(':')
    if (kind === 'project') go(a)
    if (kind === 'tab') go(p!.slug, a as Section)
    if (kind === 'pr') go(p!.slug, 'prs', `pr-${a}`)
    if (kind === 'issue') go(p!.slug, 'issues', `issue-${a}`)
    if (kind === 'idea') go(p!.slug, 'ideas', `idea-${a}`)
    if (kind === 'refresh') runAction(p!.slug, 'project.refresh', {})
    void b
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="backdrop" />
      <DialogContent className="dialog c-palette">
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <Command onAction={(v) => run(String(v))} className="cmd">
          <CommandInput aria-label="Search commands" className="input cmd-input" placeholder="Jump to a project, PR, Issue or Idea, or run an action" autoFocus />
          <CommandEmpty className="empty">No match.</CommandEmpty>
          <CommandList className="cmd-list">
            <CommandGroup><CommandGroupLabel className="cmd-group">Projects</CommandGroupLabel>
              {projects.map((x) => <CommandItem key={x.slug} value={`project:${x.slug}`} className="cmd-item">Open {x.name}</CommandItem>)}</CommandGroup>
            {p && !p.missing && <>
              <CommandGroup><CommandGroupLabel className="cmd-group">{p.name}</CommandGroupLabel>
                <CommandItem value="refresh" className="cmd-item">Refresh from git and GitHub</CommandItem>
                {(['status', 'prs', 'issues', 'ideas', 'branches'] as Section[]).map((s) => <CommandItem key={s} value={`tab:${s}`} className="cmd-item">Go to {s === 'status' ? 'Inbox' : s}</CommandItem>)}
              </CommandGroup>
              <CommandGroup><CommandGroupLabel className="cmd-group">Pull requests</CommandGroupLabel>
                {p.prs.map((x) => <CommandItem key={x.number} value={`pr:${x.number}`} className="cmd-item">#{x.number} {x.title}</CommandItem>)}</CommandGroup>
              <CommandGroup><CommandGroupLabel className="cmd-group">Issues and Ideas</CommandGroupLabel>
                {p.issues.map((x) => <CommandItem key={x.number} value={`${ideaOf(x) ? 'idea' : 'issue'}:${x.number}`} className="cmd-item">#{x.number} {x.title}</CommandItem>)}</CommandGroup>
            </>}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
