// The Workspace layout (variation A of the prototype): recent projects as
// tabs across the top, a sidebar of sections, and each section a list
// beside the picked item's detail. The homepage lists every project.
import * as React from 'react'

import { useProject, useProjects, useRunsOverview } from './api.ts'
import type { Project, ProjectSummary, RunsAtAGlance } from './api.ts'
import { AddIdeaButton, Button, CopyCommand, FileIssueButton, FileIssueDialog, Filter, ItemList, Pager, ProjectFiles, ProjectSearch, ProjectTabs, behindText, useProjectDirectory } from './components.tsx'
import { GROOM, GroomingFlyout, PageWithFlyout } from './flyout.tsx'
import type { FlyoutIntent } from './flyout.tsx'
import type { NextStage } from './next-steps.tsx'
import { BUILD } from './build.tsx'

// The skills whose runs the grooming flyout shows.
const isInFlyout = (skill: string | undefined): boolean => skill === GROOM || skill === BUILD
import { ProblemPage } from './problem.tsx'
import { go, href, useRoute } from './router.ts'
import type { Section } from './router.ts'
import { SettingsBlock } from './settings.tsx'
import { TrackerProblem } from './setup-notes.tsx'
import { SetupSection } from './setup.tsx'
import {
  ACTIVE_IDEA,
  BranchTable,
  CommitList,
  IdeaDetail,
  IdeaRow,
  IssueDetail,
  IssueRow,
  PrDialog,
  PrRow,
  PrView,
  RefreshButton,
  ReleaseTickets,
  StatusBlock,
  TestSummary,
  WaitingNote,
  byState,
  openPrs,
} from './views.tsx'
import type { StateFilter } from './views.tsx'
import type { PR, Problem } from '../server/types.ts'

const SECTIONS: { key: Section; label: string }[] = [
  { key: 'status', label: 'Status' },
  { key: 'branches', label: 'Branches' },
  { key: 'prs', label: 'Pull requests' },
  { key: 'issues', label: 'Issues' },
  { key: 'ideas', label: 'Ideas' },
  { key: 'settings', label: 'Settings' },
]

const count = (project: Project, section: Section): number | '' =>
  section === 'prs'
    ? openPrs(project).length
    : section === 'issues'
      ? project.issues.filter(issue => issue.state === 'OPEN').length
      : section === 'ideas'
        ? project.ideas.filter(idea => ACTIVE_IDEA.has(idea.status)).length
        : section === 'branches'
          ? project.branches.length
          : ''

export function App() {
  const route = useRoute()
  const projects = useProjects()
  const project = useProject(route.slug)
  const summary = projects.data?.find(one => one.slug === route.slug)

  return (
    <div className="a-shell">
      <header className="a-bar">
        <a className="a-brand" href={href()}>
          dev-skills UI
        </a>
        <ProjectTabs projects={projects.data ?? []} current={route.slug} />
      </header>
      <nav className="a-side" aria-label="Sections">
        {route.slug !== null && <div className="a-side-project">{summary?.name ?? route.slug}</div>}
        {project.data && !project.data.missing && (
          <ul className="a-sections">
            {SECTIONS.map(section => (
              <li key={section.key}>
                <a
                  href={href(project.data!.slug, section.key)}
                  className={route.section === section.key ? 'active' : ''}
                  aria-current={route.section === section.key ? 'page' : undefined}
                >
                  {section.label}
                  {count(project.data!, section.key) !== '' && <span className="count">{count(project.data!, section.key)}</span>}
                </a>
              </li>
            ))}
          </ul>
        )}
      </nav>
      <main className="a-main">
        {route.slug === null ? (
          <Home projects={projects.data} problem={projects.problem} />
        ) : project.data === null ? (
          project.problem === null ? (
            <p className="loading">Reading the project from git and GitHub…</p>
          ) : (
            <ProblemPage key={route.slug} problem={project.problem} />
          )
        ) : project.data.missing ? (
          <MissingProject project={project.data} />
        ) : (
          // Images in a project's text may show its own files.
          <ProjectFiles key={project.data.slug} value={project.data.slug}>
            <ProjectView project={project.data} section={route.section} id={route.id} />
          </ProjectFiles>
        )}
      </main>
    </div>
  )
}

function ProjectFacts({ project }: { project: ProjectSummary }) {
  if (project.missing) {
    return <span className="badge sync-gone">folder missing</span>
  }

  const behind = behindText(project)

  return behind === null ? <span className="badge sync-ok">default branch in sync</span> : <span className="badge sync-behind" title={behind}>{project.behind?.branch} {project.behind?.count} behind</span>
}

function Home({ projects, problem }: { projects: ProjectSummary[] | null; problem: Problem | null }) {
  const directory = useProjectDirectory(projects ?? [], 10)

  if (projects === null) {
    return problem === null ? <p className="loading">Reading the projects…</p> : <ProblemPage problem={problem} />
  }

  return (
    <section className="a-home">
      <h1>Projects</h1>
      <p className="muted">
        Every project <code>/dev-skills-ui</code> was run from on this machine, most recently used first.
      </p>
      <ProjectSearch value={directory.query} onChange={directory.setQuery} count={directory.matches.length} total={directory.total} />
      {directory.matches.length === 0 ? (
        <p className="empty">{projects.length === 0 ? 'No projects yet.' : `No project matches “${directory.query}”.`}</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Project</th>
              <th>Folder</th>
              <th>State</th>
            </tr>
          </thead>
          <tbody>
            {directory.items.map(project => (
              <tr key={project.slug} className="clickable" onClick={() => go(project.slug)}>
                <td>
                  <a href={href(project.slug)} className={project.missing ? 'missing-name' : undefined} style={project.missing ? { textDecoration: 'line-through' } : undefined}>
                    {project.name}
                  </a>
                </td>
                <td>
                  <code className="muted">{project.path}</code>
                </td>
                <td>
                  <ProjectFacts project={project} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pager page={directory.page} pageCount={directory.pageCount} onPageChange={directory.setPage} />
    </section>
  )
}

function MissingProject({ project }: { project: Project }) {
  return (
    <div className="missing">
      <h2 style={{ textDecoration: 'line-through' }}>{project.name}</h2>
      <p>
        The folder <code>{project.path}</code> is gone, so there is nothing to show. It stays listed until you forget it: run this in a
        Claude Code session in that folder, or move the folder back.
      </p>
      <CopyCommand command="/dev-skills-ui forget" />
    </div>
  )
}

// The Idea whose grooming flyout is open, kept for the tab so a reload
// opens it again. `isStarting`: opened from Groom, to start a run.
// `intent`: opened from a next step's button, to start that stage.
type FlyoutOpen = { idea: number; isStarting: boolean; intent: FlyoutIntent | null }

const useFlyout = (slug: string) => {
  const key = `grooming-open:${slug}`
  const [open, setOpen] = React.useState<FlyoutOpen | null>(() => {
    const idea = Number(sessionStorage.getItem(key))

    return Number.isSafeInteger(idea) && idea > 0 ? { idea, isStarting: false, intent: null } : null
  })
  // What had focus when it opened gets it back when it closes.
  const opener = React.useRef<HTMLElement | null>(null)
  // Counts the next steps' clicks, so each one starts its stage.
  const clicks = React.useRef(0)

  return {
    open,
    show: (idea: number, isStarting: boolean, stage: NextStage | null = null) => {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      sessionStorage.setItem(key, String(idea))
      clicks.current += 1
      setOpen({ idea, isStarting, intent: stage === null ? null : { stage, n: clicks.current } })
    },
    close: () => {
      sessionStorage.removeItem(key)
      setOpen(null)
      requestAnimationFrame(() => opener.current?.isConnected && opener.current.focus())
    },
  }
}

function ProjectView({ project, section, id }: { project: Project; section: Section; id: string | null }) {
  const [isFiling, setFiling] = React.useState(false)
  const [openPr, setOpenPr] = React.useState<PR | null>(null)
  const runs = useRunsOverview(project.slug)
  const flyout = useFlyout(project.slug)

  return (
    <PageWithFlyout
      slug={project.slug}
      flyout={
        flyout.open === null ? null : (
          <GroomingFlyout key={flyout.open.idea} project={project} idea={flyout.open.idea} isStarting={flyout.open.isStarting} intent={flyout.open.intent} onClose={flyout.close} />
        )
      }
    >
      <header className="a-top">
        <h1>{project.name}</h1>
        <div className="a-top-actions">
          <RefreshButton project={project} />
          <Button className="btn btn-small" onClick={() => setFiling(true)}>
            File Issue
          </Button>
        </div>
      </header>
      {section === 'status' && (
        <div className="a-pad">
          <StatusBlock project={project} />
          <SetupSection project={project} />
          <WaitingNote project={project} />
          <TestSummary project={project} />
          <ReleaseTickets project={project} onOpenPr={setOpenPr} />
          <h3>Recent commits on origin/{project.local.defaultBranch.name}</h3>
          <CommitList project={project} />
        </div>
      )}
      {section === 'branches' && (
        <div className="a-pad">
          <BranchTable project={project} />
        </div>
      )}
      {section === 'prs' && <PrSplit project={project} id={id} />}
      {section === 'issues' && <IssueSplit project={project} id={id} onOpenPr={setOpenPr} />}
      {section === 'ideas' && <IdeaSplit project={project} id={id} runs={runs} onOpenPr={setOpenPr} onGroom={flyout.show} />}
      {section === 'settings' && (
        <div className="a-pad">
          <SettingsBlock key={project.slug} project={project} />
        </div>
      )}
      <FileIssueDialog project={project} open={isFiling} onOpenChange={setFiling} />
      <PrDialog project={project} pr={openPr} onClose={() => setOpenPr(null)} />
    </PageWithFlyout>
  )
}

function Split({ list, detail }: { list: React.ReactNode; detail: React.ReactNode }) {
  return (
    <div className="a-split">
      <div className="a-list">{list}</div>
      <div className="a-detail">{detail}</div>
    </div>
  )
}

const STATE_OPTIONS: { value: StateFilter; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'closed', label: 'Closed' },
  { value: 'all', label: 'All' },
]

function PrSplit({ project, id }: { project: Project; id: string | null }) {
  const [filter, setFilter] = React.useState<StateFilter>('open')
  const prs = byState(project.prs, filter)
  const pr = project.prs.find(one => String(one.number) === id) ?? prs[0]

  return (
    <Split
      list={
        <>
          <div className="list-tools">
            <Filter label="PR state" value={filter} onChange={setFilter} options={STATE_OPTIONS} />
          </div>
          <ItemList
            label="Pull requests"
            items={prs.map(one => ({ ...one, value: String(one.number) }))}
            value={pr ? String(pr.number) : null}
            onChange={value => value && go(project.slug, 'prs', value)}
            render={one => <PrRow pr={one} />}
            empty="No pull requests."
          />
        </>
      }
      detail={
        pr ? (
          <article className="detail">
            <PrView key={pr.number} project={project} pr={pr} />
          </article>
        ) : (
          <p className="empty">Pick a pull request.</p>
        )
      }
    />
  )
}

function IssueSplit({ project, id, onOpenPr }: { project: Project; id: string | null; onOpenPr: (pr: PR) => void }) {
  const [filter, setFilter] = React.useState<StateFilter>('open')
  const [kind, setKind] = React.useState<'all' | 'ticket' | 'other'>('all')
  const issues = byState(project.issues, filter)
    .filter(issue => kind === 'all' || issue.kind === kind)
  const issue = project.issues.find(one => String(one.number) === id) ?? issues[0]

  return (
    <Split
      list={
        <>
          <div className="list-tools">
            <Filter label="Issue state" value={filter} onChange={setFilter} options={STATE_OPTIONS} />
            <Filter
              label="Issue kind"
              value={kind}
              onChange={setKind}
              options={[
                { value: 'all', label: 'All' },
                { value: 'ticket', label: 'Tickets' },
                { value: 'other', label: 'Other' },
              ]}
            />
            <span className="list-tools-end">
              <FileIssueButton project={project} />
            </span>
          </div>
          <ItemList
            label="Issues"
            items={issues.map(one => ({ ...one, value: String(one.number) }))}
            value={issue ? String(issue.number) : null}
            onChange={value => value && go(project.slug, 'issues', value)}
            render={one => <IssueRow issue={one} />}
            empty="No Issues match."
          />
        </>
      }
      detail={issue ? <IssueDetail project={project} issue={issue} onOpenPr={onOpenPr} /> : <p className="empty">Pick an Issue.</p>}
    />
  )
}

type IdeaFilter = 'active' | 'uat' | 'done' | 'shipped' | 'rejected' | 'all'

const matchesIdeaFilter = (status: string, filter: IdeaFilter): boolean =>
  filter === 'all' ||
  (filter === 'active' ? ACTIVE_IDEA.has(status) : filter === 'rejected' ? status === 'rejected' || status === 'merged' : status === filter)

function IdeaSplit({ project, id, runs, onOpenPr, onGroom }: {
  project: Project
  id: string | null
  // The project's unfinished Skill runs.
  runs: RunsAtAGlance
  onOpenPr: (pr: PR) => void
  // Opens an Idea's grooming flyout, starting a run when `isStarting`, or
  // the next stage `stage`.
  onGroom: (idea: number, isStarting: boolean, stage?: NextStage) => void
}) {
  const [filter, setFilter] = React.useState<IdeaFilter>('active')
  const ideas = project.ideas.filter(idea => matchesIdeaFilter(idea.status, filter))
  const idea = project.ideas.find(one => String(one.id) === id) ?? ideas[0]

  return (
    <Split
      list={
        <>
          <div className="list-tools">
            <Filter
              label="Idea status"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'uat', label: 'UAT' },
                { value: 'done', label: 'Done' },
                { value: 'shipped', label: 'Shipped' },
                { value: 'rejected', label: 'Rejected' },
                { value: 'all', label: 'All' },
              ]}
            />
            {project.trackerProblem === null && (
              <span className="list-tools-end">
                <AddIdeaButton slug={project.slug} />
              </span>
            )}
          </div>
          <TrackerProblem project={project} />
          <ItemList
            label="Ideas"
            items={ideas.map(one => ({ ...one, value: String(one.id) }))}
            value={idea ? String(idea.id) : null}
            onChange={value => value && go(project.slug, 'ideas', value)}
            render={one => <IdeaRow idea={one} run={runs.unfinished.get(one.id)} onOpenRun={() => onGroom(one.id, false)} />}
            empty="No Ideas match."
          />
        </>
      }
      detail={
        idea ? (
          <IdeaDetail
            project={project}
            idea={idea}
            onOpenPr={onOpenPr}
            // A Build goes on from grooming, in the same flyout.
            isGrooming={isInFlyout(runs.unfinished.get(idea.id)?.skill)}
            onGroom={() => onGroom(idea.id, !isInFlyout(runs.unfinished.get(idea.id)?.skill))}
            onNext={stage => onGroom(idea.id, false, stage)}
          />
        ) : (
          <p className="empty">Pick an Idea.</p>
        )
      }
    />
  )
}
