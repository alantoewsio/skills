// The UI components every page uses, each following its Interaction spec in
// the spec (#28): ui-sdk shipped components, or composed from them, except
// the static displays (DiffView, StatusTrack, ProjectTabs).
import * as React from 'react'
import { createPortal } from 'react-dom'
import { Marked, type Token, type Tokens } from 'marked'
import { Button } from '@ui-sdk/react/button'
import { Listbox, ListboxItem } from '@ui-sdk/react/listbox'
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel, treeFromPaths, type TreeItemData } from '@ui-sdk/react/tree'
import { Toolbar, ToolbarButton, ToolbarSeparator } from '@ui-sdk/react/toolbar'
import { NumberInput, NumberInputControl, NumberInputDecrement, NumberInputGroup, NumberInputIncrement } from '@ui-sdk/react/number-input'
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@ui-sdk/react/dialog'
import { Field, FieldDescription, FieldLabel } from '@ui-sdk/react/field'
import { Input, InputClear, InputGroup } from '@ui-sdk/react/input'
import { Pagination, PaginationEllipsis, PaginationItem, PaginationLink, PaginationList, PaginationNext, PaginationPrevious } from '@ui-sdk/react/pagination'
import { Textarea } from '@ui-sdk/react/textarea'
import { Select, SelectContent, SelectItem, SelectItemIndicator, SelectTrigger, SelectValue } from '@ui-sdk/react/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip'
import { Toast, ToastClose, ToastDescription, ToastRegion, ToastTitle, toast } from '@ui-sdk/react/toast'

import { act, relTime } from './api.ts'
import { href } from './router.ts'
import type { Branch, Idea, LineComment, PR, PrDetail, Project, ProjectSummary, StepState, Track } from '../server/types.ts'

// ---------------------------------------------------------------- Markdown
// The one renderer for every piece of reply, Issue and PR text, all of it
// written by an agent or by anyone on GitHub: raw HTML is shown as text, and
// links and images keep only http, https and mailto addresses. A path inside
// the project (no scheme, not absolute, never up a folder) leads to that
// file, which the server serves read-only from the project: an image as
// itself, anything else as plain text.
const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const isWeb = (url: string): boolean => /^https?:\/\//i.test(url)
const isInProject = (url: string): boolean =>
  url !== '' && !/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^[\\/#?]/.test(url) && !url.split(/[\\/]/).includes('..')

// The slug of the project whose files a relative image path shows, if any.
export const ProjectFiles = React.createContext<string | null>(null)

// ---------------------------------------------------------------- Action bar
// The foot a section pins its stage's action row to, below its scrolling
// content. `null` while that foot is not yet in the page; left unset outside
// such a section.
export const ActionBarFoot = React.createContext<HTMLElement | null | undefined>(undefined)

// A stage's action row: rendered into the foot of the section it shows in,
// so it stays in view while the content scrolls. Outside such a section, as
// in the setup run, it stays where it is.
export function ActionBar({ children }: { children: React.ReactNode }) {
  const foot = React.useContext(ActionBarFoot)

  if (foot === undefined) {
    return children
  }

  return foot === null ? null : createPortal(children, foot)
}

const renderer = new Marked({
  renderer: {
    html: ({ text }) => escapeHtml(text),
    // A dropped address leaves the words: the link's text, the image's alt.
    link(token) {
      return token.href === '' ? this.parser.parseInline(token.tokens) : false
    },
    image(token) {
      return token.href === '' ? escapeHtml(token.text) : false
    },
  },
})

// Where a link or image may lead, or '' when nowhere. Inside a control
// (`isInline`) nothing leads anywhere: the words stay.
const addressOf = (token: { type: string; href: string }, slug: string | null, isInline: boolean): string => {
  const url = token.href.trim()

  if (isInline) {
    return ''
  }

  if (isWeb(url) || (token.type === 'link' && /^mailto:/i.test(url))) {
    return url
  }

  // A link's #part or ?part is no part of the file's path.
  const path = token.type === 'link' ? url.replace(/[#?].*$/, '') : url

  return slug !== null && isInProject(path) ? `/_/api/projects/${encodeURIComponent(slug)}/files/${path.split('/').map(encodeURIComponent).join('/')}` : ''
}

export function Markdown({ text, className, isInline = false }: { text: string; className?: string; isInline?: boolean }) {
  const slug = React.useContext(ProjectFiles)
  const html = React.useMemo(() => {
    const options = {
      async: false as const,
      walkTokens: (token: Token) => {
        if (token.type === 'link' || token.type === 'image') {
          const linked = token as Tokens.Link | Tokens.Image

          linked.href = addressOf(linked, slug, isInline)
        }
      },
    }

    return (isInline ? renderer.parseInline(text || '', options) : renderer.parse(text || '', options)) as string
  }, [text, slug, isInline])

  return isInline ? <span className={`md md-inline ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: html }} /> : <div className={`md ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: html }} />
}

// ---------------------------------------------------------------- ItemList (Listbox)
export type Row = { value: string; disabled?: boolean }

export function ItemList<T extends Row>({ label, items, value, onChange, render, empty }: {
  label: string
  items: T[]
  value: string | null
  onChange: (value: string | null) => void
  render: (item: T) => React.ReactNode
  empty?: string
}) {
  if (items.length === 0) {
    return <p className="empty">{empty ?? 'Nothing here.'}</p>
  }

  return (
    <Listbox aria-label={label} className="item-list" value={value} onValueChange={v => onChange(v as string | null)} activation="automatic" deselectable={false}>
      {items.map(item => (
        <ListboxItem key={item.value} value={item.value} disabled={item.disabled} className="item-row">
          {render(item)}
        </ListboxItem>
      ))}
    </Listbox>
  )
}

// ---------------------------------------------------------------- Filter (SegmentedControl)
export function Filter<V extends string>({ label, options, value, onChange }: {
  label: string
  options: { value: V; label: React.ReactNode }[]
  value: V
  onChange: (value: V) => void
}) {
  return (
    <SegmentedControl aria-label={label} className="filter" value={value} onValueChange={v => v && onChange(v as V)}>
      <SegmentedControlIndicator className="filter-indicator" />
      {options.map(option => (
        <SegmentedControlItem key={option.value} value={option.value} className="filter-item">
          {option.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}

export { Tabs, TabsList, TabsPanel, TabsTab, Button }

// ---------------------------------------------------------------- Badges
export const StateBadge = ({ state, draft }: { state: string; draft?: boolean }) => (
  <span className={`badge state-${draft ? 'draft' : state.toLowerCase()}`}>{draft ? 'draft' : state.toLowerCase()}</span>
)
export const Label = ({ name }: { name: string }) => <span className={`label ${name.startsWith('idea') ? 'label-idea' : ''}`}>{name}</span>
export const ReviewBadge = ({ decision }: { decision: string }) =>
  decision ? <span className={`badge review-${decision.toLowerCase()}`}>{decision.replace(/_/g, ' ').toLowerCase()}</span> : null

// ---------------------------------------------------------------- Branch sync status + Update (fast-forward only)
export function SyncBadge({ branch }: { branch: Branch }) {
  if (!branch.upstream) {
    return <span className="badge sync-local">local only</span>
  }

  if (branch.gone) {
    return <span className="badge sync-gone">upstream gone</span>
  }

  if (branch.ahead && branch.behind) {
    return <span className="badge sync-diverged">diverged {branch.ahead}↑ {branch.behind}↓</span>
  }

  if (branch.behind) {
    return <span className="badge sync-behind">{branch.behind} behind</span>
  }

  if (branch.ahead) {
    return <span className="badge sync-ahead">{branch.ahead} ahead</span>
  }

  return <span className="badge sync-ok">in sync</span>
}

// Fast-forwards the local default branch; the server refuses, with the
// reason, on a dirty tree or a diverged branch.
export function UpdateButton({ project }: { project: Project }) {
  const [isPending, setPending] = React.useState(false)

  if (project.local.defaultBranch.behind === 0) {
    return null
  }

  return (
    <Button
      className="btn btn-small"
      data-pending={isPending ? '' : undefined}
      disabled={isPending}
      onClick={async () => {
        setPending(true)
        await act(project.slug, 'repo.fastForward', {})
        setPending(false)
      }}
    >
      Update
    </Button>
  )
}

// ---------------------------------------------------------------- CopyCommand
export function CopyCommand({ command }: { command: string }) {
  return (
    <Button
      className="btn btn-copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(command)
          toast(`Copied ${command}`)
        } catch {
          toast(`Couldn't copy, so here it is to copy by hand: ${command}`)
        }
      }}
    >
      <code>{command}</code> <span aria-hidden="true">⧉</span>
    </Button>
  )
}

// ---------------------------------------------------------------- VoteControl (Toolbar + NumberInput)
const STEPS = [-10, -5, -2, -1, 1, 2, 5, 10]

export function VoteControl({ slug, idea, compact }: { slug: string; idea: Idea; compact?: boolean }) {
  const [score, setScore] = React.useState<number | null>(idea.score)
  const [pending, setPending] = React.useState<number | 'set' | null>(null)

  React.useEffect(() => setScore(idea.score), [idea.score])

  const run = async (key: number | 'set', name: string, input: unknown) => {
    setPending(key)
    await act(slug, name, input)
    setPending(null)
  }

  const voteButton = (step: number) => (
    <ToolbarButton
      key={step}
      className={`vote-btn ${step < 0 ? 'down' : 'up'}`}
      aria-label={`Vote ${step < 0 ? 'down' : 'up'} ${Math.abs(step)}`}
      disabled={(step < 0 && idea.score === 0) || pending !== null}
      data-pending={pending === step ? '' : undefined}
      onClick={() => run(step, 'idea.vote', { id: idea.id, delta: step })}
    >
      {step > 0 ? `+${step}` : step}
    </ToolbarButton>
  )

  return (
    <div className={`vote ${compact ? 'vote-compact' : ''}`}>
      <Toolbar aria-label={`Vote on #${idea.id}`} className="vote-toolbar">
        {STEPS.filter(step => step < 0).map(voteButton)}
        <ToolbarSeparator className="vote-sep" />
        <span className="vote-score" aria-live="polite" title="Score">
          {idea.score}
        </span>
        <ToolbarSeparator className="vote-sep" />
        {STEPS.filter(step => step > 0).map(voteButton)}
      </Toolbar>
      {!compact && (
        <form
          className="vote-set"
          onSubmit={event => {
            event.preventDefault()

            if (score !== null && score !== idea.score) {
              void run('set', 'idea.setScore', { id: idea.id, score })
            }
          }}
        >
          <NumberInput value={score} onValueChange={value => setScore(value)} min={0} step={1}>
            <NumberInputGroup className="num-group">
              <NumberInputDecrement className="num-step" aria-label="Decrease">−</NumberInputDecrement>
              <NumberInputControl className="num-control" aria-label={`Set Score of #${idea.id}`} />
              <NumberInputIncrement className="num-step" aria-label="Increase">+</NumberInputIncrement>
            </NumberInputGroup>
          </NumberInput>
          <Button
            type="submit"
            className="btn btn-small"
            data-pending={pending === 'set' ? '' : undefined}
            disabled={score === null || score === idea.score || pending !== null}
          >
            Set
          </Button>
        </form>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- MarkdownField (Tabs Write/Preview + Textarea)
export function MarkdownField({ label, value, onChange, rows = 8, description, grow }: {
  label: string
  value: string
  onChange: (value: string) => void
  rows?: number
  description?: string
  grow?: boolean
}) {
  return (
    <Field className={`field ${grow ? 'field-grow' : ''}`}>
      <FieldLabel className="field-label">{label}</FieldLabel>
      <Tabs defaultValue="write" className="md-tabs">
        <TabsList aria-label={`${label} mode`} className="md-tablist">
          <TabsTab value="write" className="md-tab">Write</TabsTab>
          <TabsTab value="preview" className="md-tab">Preview</TabsTab>
        </TabsList>
        <TabsPanel value="write" className="md-panel">
          <Textarea className="textarea" rows={rows} value={value} onChange={event => onChange(event.target.value)} />
        </TabsPanel>
        <TabsPanel value="preview" className="md-panel md-preview">
          <Markdown text={value || '_Nothing to preview._'} />
        </TabsPanel>
      </Tabs>
      {description && <FieldDescription className="field-desc">{description}</FieldDescription>}
    </Field>
  )
}

// ---------------------------------------------------------------- Modal
/** The one modal: large (92% of the window), with a toggle to fill the whole window. Full screen resets on close. */
export function Modal({ open, onOpenChange, title, description, children }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  children: React.ReactNode
}) {
  const [isFull, setFull] = React.useState(false)

  React.useEffect(() => {
    if (!open) {
      setFull(false)
    }
  }, [open])

  const toggleLabel = isFull ? 'Exit full screen' : 'Full screen'

  return (
    <Dialog open={open} onOpenChange={next => onOpenChange(next)}>
      <DialogBackdrop className="backdrop" />
      <DialogContent className={`dialog dialog-large ${isFull ? 'dialog-full' : ''}`}>
        <div className="dialog-head">
          <DialogTitle className="dialog-title">{title}</DialogTitle>
          <span className="dialog-head-actions">
            <Tooltip delay={300}>
              <TooltipTrigger className="btn btn-ghost btn-icon-ghost" aria-label={toggleLabel} aria-pressed={isFull} onClick={() => setFull(full => !full)}>
                <span aria-hidden="true">{isFull ? '↙' : '↗'}</span>
              </TooltipTrigger>
              <TooltipContent className="tooltip" side="bottom">
                {toggleLabel}
              </TooltipContent>
            </Tooltip>
            <DialogClose className="btn btn-ghost btn-icon-ghost" aria-label="Close">
              ✕
            </DialogClose>
          </span>
        </div>
        {description && <DialogDescription className="muted">{description}</DialogDescription>}
        {children}
      </DialogContent>
    </Dialog>
  )
}

const CancelButton = () => <DialogClose className="btn">Cancel</DialogClose>

// A submit button that shows it is pending.
const Submit = ({ isPending, disabled, className, children }: { isPending: boolean; disabled?: boolean; className: string; children: React.ReactNode }) => (
  <Button type="submit" className={className} data-pending={isPending ? '' : undefined} disabled={disabled || isPending}>
    {children}
  </Button>
)

export function FileIssueDialog({ project, open, onOpenChange }: { project: Project; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [title, setTitle] = React.useState('')
  const [body, setBody] = React.useState('')
  const [labels, setLabels] = React.useState<string[]>([])
  const [isPending, setPending] = React.useState(false)

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={`File an Issue in ${project.name}`} description="No triage labels are added for you: /triage decides those.">
      <form
        className="form"
        onSubmit={async event => {
          event.preventDefault()

          if (!title.trim()) {
            return
          }

          setPending(true)
          const result = await act(project.slug, 'issue.file', { title, body, labels })

          setPending(false)

          if (result.ok) {
            setTitle('')
            setBody('')
            setLabels([])
            onOpenChange(false)
          }
        }}
      >
        <Field className="field">
          <FieldLabel className="field-label">Title</FieldLabel>
          <Input className="input" value={title} onChange={event => setTitle(event.target.value)} required autoFocus />
        </Field>
        <MarkdownField label="Body" value={body} onChange={setBody} grow />
        <Field className="field">
          <FieldLabel className="field-label">Labels (optional)</FieldLabel>
          <Select multiple value={labels} onValueChange={value => setLabels(value as string[])} placeholder="None">
            <SelectTrigger className="select-trigger">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="select-content">
              {project.labels
                .filter(label => !label.name.startsWith('idea'))
                .map(label => (
                  <SelectItem key={label.name} value={label.name} className="select-item">
                    <SelectItemIndicator>✓</SelectItemIndicator> {label.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="form-actions">
          <CancelButton />
          <Submit className="btn btn-primary" isPending={isPending} disabled={!title.trim()}>
            File Issue
          </Submit>
        </div>
      </form>
    </Modal>
  )
}

type Draft = { name: string; description: string; score: number | null }

/** Add Idea (no idea given) or Edit Idea: the same large modal. */
export function IdeaDialog({ slug, idea, open, onOpenChange }: { slug: string; idea: Idea | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [draft, setDraft] = React.useState<Draft>({ name: '', description: '', score: 0 })
  // The record the form was opened on; after a refused save, the one read then.
  const [base, setBase] = React.useState<{ title: string; body: string } | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)
  const [isPending, setPending] = React.useState(false)

  React.useEffect(() => {
    if (open) {
      setDraft(idea === null ? { name: '', description: '', score: 0 } : { name: idea.name, description: idea.description, score: idea.score })
      setBase(idea?.base ?? null)
      setNotice(null)
    }
    // Only on open: a refetch while the form is open must not overwrite the person's text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const isEdit = idea !== null

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? `Edit Idea #${idea.id}` : 'Add an Idea'}
      description={isEdit ? 'Status changes and merges stay with their skills.' : 'It starts as new, with Score 0.'}
    >
      <form
        className="form"
        onSubmit={async event => {
          event.preventDefault()

          if (!draft.name.trim()) {
            return
          }

          setPending(true)
          const result = isEdit
            ? await act(slug, 'idea.edit', { id: idea.id, name: draft.name, description: draft.description, score: draft.score ?? 0, base })
            : await act(slug, 'idea.add', { name: draft.name.trim(), description: draft.description.trim() })

          setPending(false)

          if (result.ok) {
            onOpenChange(false)
          } else if (result.stale !== undefined) {
            // Refused once: keep the text, and save against what is there now.
            setBase({ title: result.stale.title, body: result.stale.body })
            setNotice(result.error)
          } else {
            setNotice(result.error)
          }
        }}
      >
        <Field className="field">
          <FieldLabel className="field-label">Name</FieldLabel>
          <Input className="input" value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} required autoFocus />
        </Field>
        <MarkdownField label="Description" value={draft.description} onChange={description => setDraft({ ...draft, description })} grow />
        {isEdit && (
          <Field className="field">
            <FieldLabel className="field-label">Score</FieldLabel>
            <NumberInput value={draft.score} onValueChange={score => setDraft({ ...draft, score })} min={0} step={1}>
              <NumberInputGroup className="num-group">
                <NumberInputDecrement className="num-step" aria-label="Decrease">−</NumberInputDecrement>
                <NumberInputControl className="num-control" />
                <NumberInputIncrement className="num-step" aria-label="Increase">+</NumberInputIncrement>
              </NumberInputGroup>
            </NumberInput>
          </Field>
        )}
        {notice && (
          <p className="form-notice" role="alert">
            {notice}
          </p>
        )}
        <div className="form-actions">
          <CancelButton />
          <Submit className="btn btn-primary" isPending={isPending} disabled={!draft.name.trim()}>
            {isEdit ? 'Save' : 'Add Idea'}
          </Submit>
        </div>
      </form>
    </Modal>
  )
}

/** An icon-only + button with hover text; used for Add idea and File issue. */
export function AddIconButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Tooltip delay={300}>
      <TooltipTrigger className="btn btn-primary btn-icon" aria-label={label} onClick={onClick}>
        <span aria-hidden="true">+</span>
      </TooltipTrigger>
      <TooltipContent className="tooltip" side="bottom">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

export function AddIdeaButton({ slug }: { slug: string }) {
  const [open, setOpen] = React.useState(false)

  return (
    <>
      <AddIconButton label="Add idea" onClick={() => setOpen(true)} />
      <IdeaDialog slug={slug} idea={null} open={open} onOpenChange={setOpen} />
    </>
  )
}

export function FileIssueButton({ project }: { project: Project }) {
  const [open, setOpen] = React.useState(false)

  return (
    <>
      <AddIconButton label="File issue" onClick={() => setOpen(true)} />
      <FileIssueDialog project={project} open={open} onOpenChange={setOpen} />
    </>
  )
}

export function ReviewDialog({ slug, pr, kind, open, onOpenChange }: {
  slug: string
  pr: PR
  kind: 'approve' | 'changes'
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [body, setBody] = React.useState('')
  const [isPending, setPending] = React.useState(false)
  const isApprove = kind === 'approve'

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={isApprove ? `Approve #${pr.number}` : `Request changes on #${pr.number}`}
      description={isApprove ? 'A comment is optional.' : 'Say what needs to change. The PR stays open.'}
    >
      <form
        className="form"
        onSubmit={async event => {
          event.preventDefault()

          if (!isApprove && !body.trim()) {
            return
          }

          setPending(true)
          const result = await act(slug, isApprove ? 'pr.approve' : 'pr.requestChanges', { number: pr.number, body })

          setPending(false)

          if (result.ok) {
            setBody('')
            onOpenChange(false)
          }
        }}
      >
        <MarkdownField label={isApprove ? 'Comment (optional)' : 'What needs to change'} value={body} onChange={setBody} rows={6} grow />
        <div className="form-actions">
          <CancelButton />
          <Submit className={`btn ${isApprove ? 'btn-approve' : 'btn-danger'}`} isPending={isPending} disabled={!isApprove && !body.trim()}>
            {isApprove ? 'Approve' : 'Request changes'}
          </Submit>
        </div>
      </form>
    </Modal>
  )
}

/** The two review buttons and their dialogs. The UI never merges or closes a PR. */
export function ReviewActions({ slug, pr }: { slug: string; pr: PR }) {
  const [kind, setKind] = React.useState<'approve' | 'changes' | null>(null)

  if (pr.state !== 'OPEN') {
    return null
  }

  return (
    <div className="review-actions">
      <Button className="btn btn-approve" onClick={() => setKind('approve')}>
        Approve
      </Button>
      <Button className="btn btn-danger" onClick={() => setKind('changes')}>
        Request changes
      </Button>
      <ReviewDialog slug={slug} pr={pr} kind={kind ?? 'approve'} open={kind !== null} onOpenChange={open => !open && setKind(null)} />
    </div>
  )
}

// ---------------------------------------------------------------- Diff parsing
type DiffLine = { kind: 'add' | 'del' | 'ctx' | 'hunk'; text: string; oldNo?: number; newNo?: number }
export type FileDiff = { path: string; lines: DiffLine[]; additions: number; deletions: number }

export function parseDiff(diff: string): FileDiff[] {
  const files: FileDiff[] = []
  let file: FileDiff | null = null
  let oldNo = 0
  let newNo = 0

  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git')) {
      file = { path: / b\/(.+)$/.exec(line)?.[1] ?? line, lines: [], additions: 0, deletions: 0 }
      files.push(file)
      continue
    }

    if (file === null || /^(index |--- |\+\+\+ |new file|deleted file|similarity|rename |old mode|new mode|Binary files)/.test(line)) {
      continue
    }

    if (line.startsWith('@@')) {
      const match = /@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line)

      oldNo = Number(match?.[1] ?? 0)
      newNo = Number(match?.[2] ?? 0)
      file.lines.push({ kind: 'hunk', text: line })
    } else if (line.startsWith('+')) {
      file.lines.push({ kind: 'add', text: line.slice(1), newNo: newNo++ })
      file.additions += 1
    } else if (line.startsWith('-')) {
      file.lines.push({ kind: 'del', text: line.slice(1), oldNo: oldNo++ })
      file.deletions += 1
    } else if (!line.startsWith('\\') && line !== '') {
      file.lines.push({ kind: 'ctx', text: line.slice(1), oldNo: oldNo++, newNo: newNo++ })
    }
  }

  return files
}

// ---------------------------------------------------------------- FileTree (Tree with paths)
export function FileTree({ files, value, onChange }: { files: FileDiff[]; value: string | null; onChange: (path: string) => void }) {
  const key = files.map(file => file.path).join('|')
  const items = React.useMemo(() => treeFromPaths(files.map(file => file.path)), [key])
  const byPath = new Map(files.map(file => [file.path, file]))
  const folders = React.useMemo(() => {
    const found: string[] = []
    const walk = (level: TreeItemData[]) =>
      level.forEach(item => {
        if (item.children) {
          found.push(item.value)
          walk(item.children)
        }
      })

    walk(items)

    return found
  }, [items])

  const Items = ({ level }: { level: TreeItemData[] }) => (
    <>
      {level.map(item => {
        const file = byPath.get(item.value)

        return (
          <TreeItem key={item.value} value={item.value} className="tree-item">
            <TreeItemLabel className="tree-label">
              {item.children ? <TreeItemIndicator className="tree-ind">›</TreeItemIndicator> : <span className="tree-ind-spacer" />}
              <span className="tree-name">{item.label}</span>
              {file && (
                <span className="tree-stat">
                  <span className="add">+{file.additions}</span> <span className="del">−{file.deletions}</span>
                </span>
              )}
            </TreeItemLabel>
            {item.children && (
              <TreeGroup>
                <Items level={item.children} />
              </TreeGroup>
            )}
          </TreeItem>
        )
      })}
    </>
  )

  return (
    <Tree
      aria-label="Changed files"
      className="tree"
      items={items}
      value={value}
      defaultExpanded={folders}
      activation="automatic"
      onValueChange={next => {
        if (typeof next === 'string' && byPath.has(next)) {
          onChange(next)
        }
      }}
    >
      <Items level={items} />
    </Tree>
  )
}

// ---------------------------------------------------------------- DiffView (static display; unified or split)
export function DiffView({ file, mode, comments, label }: { file: FileDiff; mode: 'unified' | 'split'; comments: LineComment[]; label?: string }) {
  const byLine = new Map<number, LineComment[]>()

  comments
    .filter(comment => comment.path === file.path)
    .forEach(comment => byLine.set(comment.line, [...(byLine.get(comment.line) ?? []), comment]))

  const commentRow = (no: number | undefined, span: number) => {
    const here = no === undefined ? undefined : byLine.get(no)

    return here?.length ? (
      <tr className="diff-comments">
        <td colSpan={span}>
          {here.map((comment, index) => (
            <div key={index} className="line-comment">
              <strong>{comment.author}</strong> <span className="muted">{relTime(comment.createdAt)}</span>
              <Markdown text={comment.body} />
            </div>
          ))}
        </td>
      </tr>
    ) : null
  }

  if (mode === 'unified') {
    return (
      <table className="diff diff-unified" aria-label={label}>
        <colgroup>
          <col className="c-ln" />
          <col className="c-ln" />
          <col />
        </colgroup>
        <tbody>
          {file.lines.map((line, index) => (
            <React.Fragment key={index}>
              <tr className={`dl dl-${line.kind}`}>
                {line.kind === 'hunk' ? (
                  <td colSpan={3} className="hunk">
                    {line.text}
                  </td>
                ) : (
                  <>
                    <td className="ln">{line.oldNo ?? ''}</td>
                    <td className="ln">{line.newNo ?? ''}</td>
                    <td className="code">
                      <span className="sign">{line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}</span>
                      {line.text}
                    </td>
                  </>
                )}
              </tr>
              {commentRow(line.newNo, 3)}
            </React.Fragment>
          ))}
        </tbody>
      </table>
    )
  }

  // Split: runs of deletions paired with the additions that follow them.
  const rows: { left?: DiffLine; right?: DiffLine; hunk?: string }[] = []

  for (let index = 0; index < file.lines.length; ) {
    const line = file.lines[index]!

    if (line.kind === 'hunk') {
      rows.push({ hunk: line.text })
      index += 1
      continue
    }

    if (line.kind === 'ctx') {
      rows.push({ left: line, right: line })
      index += 1
      continue
    }

    const dels: DiffLine[] = []
    const adds: DiffLine[] = []

    while (index < file.lines.length && file.lines[index]!.kind === 'del') {
      dels.push(file.lines[index++]!)
    }

    while (index < file.lines.length && file.lines[index]!.kind === 'add') {
      adds.push(file.lines[index++]!)
    }

    for (let pair = 0; pair < Math.max(dels.length, adds.length); pair += 1) {
      rows.push({ left: dels[pair], right: adds[pair] })
    }
  }

  return (
    <table className="diff diff-split">
      <colgroup>
        <col className="c-ln" />
        <col />
        <col className="c-ln" />
        <col />
      </colgroup>
      <tbody>
        {rows.map((row, index) => (
          <React.Fragment key={index}>
            <tr className="dl">
              {row.hunk ? (
                <td colSpan={4} className="hunk">
                  {row.hunk}
                </td>
              ) : (
                <>
                  <td className="ln">{row.left?.oldNo ?? ''}</td>
                  <td className={`code half dl-${row.left?.kind ?? 'empty'}`}>{row.left?.text ?? ''}</td>
                  <td className="ln">{row.right?.newNo ?? ''}</td>
                  <td className={`code half dl-${row.right?.kind ?? 'empty'}`}>{row.right?.text ?? ''}</td>
                </>
              )}
            </tr>
            {commentRow(row.right?.newNo, 4)}
          </React.Fragment>
        ))}
      </tbody>
    </table>
  )
}

/** File tree, unified/split toggle and the selected file's diff. */
export function PrFiles({ pr, detail }: { pr: PR; detail: PrDetail | null }) {
  const files = React.useMemo(() => parseDiff(detail?.diff ?? ''), [detail?.diff])
  const [path, setPath] = React.useState<string | null>(null)
  const [mode, setMode] = React.useState<'unified' | 'split'>('unified')

  React.useEffect(() => setPath(null), [pr.number])

  if (detail === null) {
    return <p className="loading">Reading the diff…</p>
  }

  if (files.length === 0) {
    return <p className="empty">#{pr.number} has no diff to show.</p>
  }

  const file = files.find(one => one.path === path) ?? files[0]!

  return (
    <div className="pr-files pr-files-stack">
      <aside className="pr-tree">
        <FileTree files={files} value={file.path} onChange={setPath} />
      </aside>
      <section className="pr-diff">
        <div className="pr-diff-head">
          <code className="path">{file.path}</code>
          <Filter label="Diff layout" value={mode} onChange={setMode} options={[{ value: 'unified', label: 'Unified' }, { value: 'split', label: 'Split' }]} />
        </div>
        <DiffView file={file} mode={mode} comments={detail.lineComments} />
      </section>
    </div>
  )
}

/** The PR's conversation: its body, comments and reviews, in time order. */
export function PrConversation({ pr, detail }: { pr: PR; detail: PrDetail | null }) {
  if (detail === null) {
    return <p className="loading">Reading the conversation…</p>
  }

  const events = [
    { at: pr.createdAt, author: pr.author, kind: 'opened', body: pr.body },
    ...detail.comments.map(comment => ({ at: comment.createdAt, author: comment.author, kind: 'commented', body: comment.body })),
    ...detail.reviews.map(review => ({ at: review.submittedAt, author: review.author, kind: review.state.toLowerCase().replace(/_/g, ' '), body: review.body })),
  ].sort((a, b) => a.at.localeCompare(b.at))

  return (
    <ol className="timeline">
      {events.map((event, index) => (
        <li key={index} className="event">
          <div className="event-head">
            <strong>{event.author}</strong> {event.kind} <span className="muted">{relTime(event.at)}</span>
          </div>
          {event.body && <Markdown text={event.body} />}
        </li>
      ))}
    </ol>
  )
}

// ---------------------------------------------------------------- Toasts
export function ToastHost() {
  return (
    <ToastRegion className="toast-region">
      {() => (
        <Toast className="toast">
          <div>
            <ToastTitle className="toast-title" />
            <ToastDescription className="toast-desc" />
          </div>
          <ToastClose className="btn btn-ghost" aria-label="Dismiss">
            ✕
          </ToastClose>
        </Toast>
      )}
    </ToastRegion>
  )
}

// ---------------------------------------------------------------- Project directory: search and pages (homepage)
/** Filters the registered projects by name, slug or folder and pages the result, most recently used first. */
export function useProjectDirectory(projects: ProjectSummary[], pageSize: number) {
  const [query, setQueryRaw] = React.useState('')
  const [page, setPage] = React.useState(1)
  const wanted = query.trim().toLowerCase()
  const matches = [...projects]
    .sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt))
    .filter(project => !wanted || [project.name, project.slug, project.path].some(field => field.toLowerCase().includes(wanted)))
  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize))
  const current = Math.min(page, pageCount)
  const setQuery = (value: string) => {
    setQueryRaw(value)
    setPage(1)
  }

  return { query, setQuery, page: current, setPage, pageCount, total: projects.length, matches, items: matches.slice((current - 1) * pageSize, current * pageSize) }
}

export function ProjectSearch({ value, onChange, count, total }: { value: string; onChange: (value: string) => void; count: number; total: number }) {
  return (
    <div className="project-search">
      <InputGroup className="search-group">
        <Input type="search" className="input" aria-label="Search projects" placeholder="Search projects by name or folder" value={value} onChange={event => onChange(event.target.value)} autoFocus />
        <InputClear className="btn btn-ghost" aria-label="Clear search" onClick={() => onChange('')}>
          ✕
        </InputClear>
      </InputGroup>
      <span className="muted small" aria-live="polite">
        {value ? `${count} of ${total} projects` : `${total} projects`}
      </span>
    </div>
  )
}

/** Page links; nothing when everything fits on one page. */
export function Pager({ page, pageCount, onPageChange, label = 'Project pages' }: { page: number; pageCount: number; onPageChange: (page: number) => void; label?: string }) {
  if (pageCount <= 1) {
    return null
  }

  return (
    <Pagination aria-label={label} className="pager" pageCount={pageCount} page={page} onPageChange={next => onPageChange(next)}>
      <PaginationList className="pager-list">
        {({ items }) => (
          <>
            <PaginationItem>
              <PaginationPrevious className="btn btn-small">← Previous</PaginationPrevious>
            </PaginationItem>
            {items.map((item, index) => (
              <PaginationItem key={typeof item === 'number' ? item : `gap-${index}`}>
                {typeof item === 'number' ? <PaginationLink page={item} className="btn btn-small pager-link" /> : <PaginationEllipsis className="muted" />}
              </PaginationItem>
            ))}
            <PaginationItem>
              <PaginationNext className="btn btn-small">Next →</PaginationNext>
            </PaginationItem>
          </>
        )}
      </PaginationList>
    </Pagination>
  )
}

// ---------------------------------------------------------------- ProjectTabs
export const behindText = (project: ProjectSummary): string | null =>
  project.behind === null
    ? null
    : `${project.behind.branch} is ${project.behind.count} commit${project.behind.count === 1 ? '' : 's'} behind GitHub. Update it from Status.`

const byRecent = (projects: ProjectSummary[]) => [...projects].sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt)).map(project => project.slug)

/**
 * Recent projects as tabs, as many as fit, More (n) right-most to the
 * homepage. A project already showing keeps its place when opened, so tabs
 * never jump under the pointer; one opened from elsewhere moves to the front.
 */
export function ProjectTabs({ projects, current }: { projects: ProjectSummary[]; current: string | null }) {
  const navRef = React.useRef<HTMLElement>(null)
  const measureRef = React.useRef<HTMLDivElement>(null)
  const [order, setOrder] = React.useState<string[]>(() => byRecent(projects))
  const [fit, setFit] = React.useState(projects.length)
  const known = projects.map(project => project.slug).join('|')

  React.useEffect(() => {
    setOrder(previous => {
      const slugs = new Set(projects.map(project => project.slug))
      let next = previous.filter(slug => slugs.has(slug))

      for (const slug of byRecent(projects)) {
        if (!next.includes(slug)) {
          next.push(slug)
        }
      }

      if (current !== null && next.indexOf(current) >= fit) {
        next = [current, ...next.filter(slug => slug !== current)]
      }

      return next
    })
  }, [current, known])

  const bySlug = new Map(projects.map(project => [project.slug, project]))
  const ordered = order.map(slug => bySlug.get(slug)).filter((project): project is ProjectSummary => project !== undefined)

  React.useLayoutEffect(() => {
    const nav = navRef.current
    const measure = measureRef.current

    if (nav === null || measure === null) {
      return
    }

    const compute = () => {
      const gap = 4
      const children = [...measure.children] as HTMLElement[]
      const more = children.pop()?.offsetWidth ?? 0
      const widths = children.map(child => child.offsetWidth)
      const room = nav.clientWidth

      if (widths.reduce((sum, width) => sum + width, 0) + gap * (widths.length - 1) <= room) {
        setFit(widths.length)

        return
      }

      let used = more
      let count = 0

      for (const width of widths) {
        if (used + gap + width > room) {
          break
        }

        used += gap + width
        count += 1
      }

      setFit(Math.max(1, count))
    }

    compute()
    const observer = new ResizeObserver(compute)

    observer.observe(nav)

    return () => observer.disconnect()
  }, [ordered.map(project => project.slug).join('|')])

  const label = (project: ProjectSummary) => project.name.split('/')[1] ?? project.name
  const tab = (project: ProjectSummary, isMeasure = false) => {
    const behind = behindText(project)

    return (
      <a
        key={project.slug}
        href={isMeasure ? undefined : href(project.slug)}
        title={`${project.name}  ${project.path}${project.missing ? '\nThe folder is gone.' : ''}${behind ? `\n${behind}` : ''}`}
        aria-current={!isMeasure && project.slug === current ? 'page' : undefined}
        className={`ptab ${project.slug === current ? 'active' : ''} ${project.missing ? 'missing' : ''}`}
      >
        {label(project)}
        {behind && <span className="ptab-dot" role="img" title={behind} aria-label={behind} />}
      </a>
    )
  }
  const hidden = ordered.length - fit

  return (
    <div className="ptabs-wrap">
      <nav ref={navRef} className="ptabs" aria-label="Recent projects">
        {ordered.slice(0, fit).map(project => tab(project))}
        {hidden > 0 && (
          <a className="ptab ptab-more" href={href()}>
            More ({hidden}) →
          </a>
        )}
      </nav>
      <div ref={measureRef} className="ptabs ptabs-measure" aria-hidden="true">
        {ordered.map(project => tab(project, true))}
        <span className="ptab ptab-more">More ({ordered.length}) →</span>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- StatusTrack: IdeaTrack and IssueTrack
const STEP_ICON: Record<StepState, string> = { done: '✓', current: '●', todo: '○', skipped: '–' }
const STEP_WORD: Record<StepState, string> = { done: 'done', current: 'current stage', todo: 'not yet', skipped: 'skipped' }

/** A one-line track: each step done, current, not yet or skipped, plus an exit pill that dims it. */
export function StatusTrack({ label, track }: { label: string; track: Track }) {
  return (
    <div className={`track ${track.exit ? 'track-off' : ''}`}>
      {track.exit && (
        <span className={`track-exit ${track.exit.tone === 'muted' ? 'merged' : ''}`}>
          <span aria-hidden="true">✕</span> {track.exit.text}
        </span>
      )}
      <ol className="track-steps" aria-label={label}>
        {track.steps.map((step, index) => (
          <li key={step.label} className={`track-step step-${step.state}`} aria-current={step.state === 'current' ? 'step' : undefined}>
            {index > 0 && <span className={`track-line ${step.state !== 'todo' ? 'line-done' : ''}`} aria-hidden="true" />}
            <span className="track-icon" aria-hidden="true">
              {STEP_ICON[step.state]}
            </span>
            <span className="track-label">{step.label}</span>
            <span className="sr-only">, {STEP_WORD[step.state]}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
