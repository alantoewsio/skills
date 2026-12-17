// PROTOTYPE, throwaway. The shared UI components every variation imports as
// they are (Interaction specs in ../PROTOTYPE.md). Variations disagree about
// layout and flow, never about how one of these behaves.
import * as React from 'react'
import { marked } from 'marked'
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
import { href } from './router'
import { recentProjects } from './data'
import { type Branch, type Issue, type Idea, type LineComment, type PR, type Project, nextCommands, relTime, runAction } from './data'

// ---------------------------------------------------------------- Markdown
export function Markdown({ text, className }: { text: string; className?: string }) {
  const html = React.useMemo(() => marked.parse(text || '', { async: false }) as string, [text])
  return <div className={`md ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: html }} />
}

// ---------------------------------------------------------------- ItemList (Listbox)
export type Row = { value: string; disabled?: boolean }
export function ItemList<T extends Row>({ label, items, value, onChange, render, empty }: {
  label: string; items: T[]; value: string | null; onChange: (v: string | null) => void; render: (item: T) => React.ReactNode; empty?: string
}) {
  if (items.length === 0) return <p className="empty">{empty ?? 'Nothing here.'}</p>
  return (
    <Listbox aria-label={label} className="item-list" value={value} onValueChange={(v) => onChange(v as string | null)} activation="automatic" deselectable={false}>
      {items.map((item) => (
        <ListboxItem key={item.value} value={item.value} disabled={item.disabled} className="item-row">{render(item)}</ListboxItem>
      ))}
    </Listbox>
  )
}

// ---------------------------------------------------------------- Filter (SegmentedControl)
export function Filter<V extends string>({ label, options, value, onChange }: {
  label: string; options: { value: V; label: React.ReactNode }[]; value: V; onChange: (v: V) => void
}) {
  return (
    <SegmentedControl aria-label={label} className="filter" value={value} onValueChange={(v) => v && onChange(v as V)}>
      <SegmentedControlIndicator className="filter-indicator" />
      {options.map((o) => <SegmentedControlItem key={o.value} value={o.value} className="filter-item">{o.label}</SegmentedControlItem>)}
    </SegmentedControl>
  )
}

// ---------------------------------------------------------------- Section tabs (Tabs), re-exported so variations share one Tabs
export { Tabs, TabsList, TabsPanel, TabsTab, Button }

// ---------------------------------------------------------------- Badges
export const StateBadge = ({ state, draft }: { state: string; draft?: boolean }) =>
  <span className={`badge state-${draft ? 'draft' : state.toLowerCase()}`}>{draft ? 'draft' : state.toLowerCase()}</span>
export const Label = ({ name }: { name: string }) => <span className={`label ${name.startsWith('idea') ? 'label-idea' : ''}`}>{name}</span>
export const ReviewBadge = ({ decision }: { decision: string }) => decision
  ? <span className={`badge review-${decision.toLowerCase()}`}>{decision.replace(/_/g, ' ').toLowerCase()}</span> : null

// ---------------------------------------------------------------- Branch sync status + Update (fast-forward only)
export function SyncBadge({ b }: { b: Branch }) {
  if (!b.upstream) return <span className="badge sync-local">no upstream</span>
  if (b.gone) return <span className="badge sync-gone">upstream gone</span>
  if (b.ahead && b.behind) return <span className="badge sync-diverged">diverged {b.ahead}↑ {b.behind}↓</span>
  if (b.behind) return <span className="badge sync-behind">{b.behind} behind</span>
  if (b.ahead) return <span className="badge sync-ahead">{b.ahead} ahead</span>
  return <span className="badge sync-ok">in sync</span>
}
export function UpdateButton({ project, b }: { project: Project; b: Branch }) {
  if (!b.behind || !b.upstream || b.gone) return null
  return <Button className="btn btn-small" onClick={() => runAction(project.slug, 'repo.fastForward', { branch: b.name })}>Update</Button>
}

// ---------------------------------------------------------------- CopyCommand
export function CopyCommand({ command }: { command: string }) {
  return (
    <Button className="btn btn-copy" onClick={async () => {
      try { await navigator.clipboard.writeText(command); toast(`Copied ${command}`) } catch { toast(`Copy this: ${command}`) }
    }}><code>{command}</code> <span aria-hidden="true">⧉</span></Button>
  )
}
export const NextCommands = ({ idea }: { idea: Idea }) => {
  const cmds = nextCommands(idea)
  if (!cmds.length) return null
  return <div className="next-commands"><span className="muted">Next (copy into a session):</span>{cmds.map((c) => <CopyCommand key={c} command={c} />)}</div>
}

// ---------------------------------------------------------------- VoteControl (Toolbar + NumberInput)
const STEPS = [-10, -5, -2, -1, 1, 2, 5, 10]
export function VoteControl({ slug, idea, compact }: { slug: string; idea: Idea; compact?: boolean }) {
  const [score, setScore] = React.useState<number | null>(idea.score)
  React.useEffect(() => setScore(idea.score), [idea.score])
  return (
    <div className={`vote ${compact ? 'vote-compact' : ''}`}>
      <Toolbar aria-label={`Vote on #${idea.id}`} className="vote-toolbar">
        {STEPS.filter((s) => s < 0).map((s) => (
          <ToolbarButton key={s} className="vote-btn down" aria-label={`Vote down ${-s}`} disabled={idea.score === 0}
            onClick={() => runAction(slug, 'idea.vote', { id: idea.id, delta: s })}>{s}</ToolbarButton>
        ))}
        <ToolbarSeparator className="vote-sep" />
        <span className="vote-score" aria-live="polite" title="Score">{idea.score}</span>
        <ToolbarSeparator className="vote-sep" />
        {STEPS.filter((s) => s > 0).map((s) => (
          <ToolbarButton key={s} className="vote-btn up" aria-label={`Vote up ${s}`}
            onClick={() => runAction(slug, 'idea.vote', { id: idea.id, delta: s })}>+{s}</ToolbarButton>
        ))}
      </Toolbar>
      {!compact && (
        <form className="vote-set" onSubmit={(e) => { e.preventDefault(); if (score !== null && score !== idea.score) runAction(slug, 'idea.setScore', { id: idea.id, score }) }}>
          <NumberInput value={score} onValueChange={(v) => setScore(v)} min={0} step={1}>
            <NumberInputGroup className="num-group">
              <NumberInputDecrement className="num-step" aria-label="Decrease">−</NumberInputDecrement>
              <NumberInputControl className="num-control" aria-label={`Set Score of #${idea.id}`} />
              <NumberInputIncrement className="num-step" aria-label="Increase">+</NumberInputIncrement>
            </NumberInputGroup>
          </NumberInput>
          <Button type="submit" className="btn btn-small" disabled={score === null || score === idea.score}>Set</Button>
        </form>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- MarkdownField (Tabs Write/Preview + Textarea)
export function MarkdownField({ label, value, onChange, rows = 8, description, grow }: { label: string; value: string; onChange: (v: string) => void; rows?: number; description?: string; grow?: boolean }) {
  return (
    <Field className={`field ${grow ? 'field-grow' : ''}`}>
      <FieldLabel className="field-label">{label}</FieldLabel>
      <Tabs defaultValue="write" className="md-tabs">
        <TabsList aria-label={`${label} mode`} className="md-tablist">
          <TabsTab value="write" className="md-tab">Write</TabsTab>
          <TabsTab value="preview" className="md-tab">Preview</TabsTab>
        </TabsList>
        <TabsPanel value="write" className="md-panel"><Textarea className="textarea" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} /></TabsPanel>
        <TabsPanel value="preview" className="md-panel md-preview"><Markdown text={value || '_Nothing to preview._'} /></TabsPanel>
      </Tabs>
      {description && <FieldDescription className="field-desc">{description}</FieldDescription>}
    </Field>
  )
}

// ---------------------------------------------------------------- Dialogs
/** The one modal: large (92% of the window), with a toggle to fill the whole window. Fullscreen resets on close. */
export function Modal({ open, onOpenChange, title, description, children }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: React.ReactNode }) {
  const [full, setFull] = React.useState(false)
  React.useEffect(() => { if (!open) setFull(false) }, [open])
  const toggleLabel = full ? 'Exit full screen' : 'Full screen'
  return (
    <Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
      <DialogBackdrop className="backdrop" />
      <DialogContent className={`dialog dialog-large ${full ? 'dialog-full' : ''}`}>
        <div className="dialog-head">
          <DialogTitle className="dialog-title">{title}</DialogTitle>
          <span className="dialog-head-actions">
            <Tooltip delay={300}>
              <TooltipTrigger className="btn btn-ghost btn-icon-ghost" aria-label={toggleLabel} aria-pressed={full} onClick={() => setFull((f) => !f)}>
                <span aria-hidden="true">{full ? '↙' : '↗'}</span></TooltipTrigger>
              <TooltipContent className="tooltip" side="bottom">{toggleLabel}</TooltipContent>
            </Tooltip>
            <DialogClose className="btn btn-ghost btn-icon-ghost" aria-label="Close">✕</DialogClose>
          </span>
        </div>
        {description && <DialogDescription className="muted">{description}</DialogDescription>}
        {children}
      </DialogContent>
    </Dialog>
  )
}

export function FileIssueDialog({ project, open, onOpenChange }: { project: Project; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [title, setTitle] = React.useState('')
  const [body, setBody] = React.useState('')
  const [labels, setLabels] = React.useState<string[]>([])
  const reset = () => { setTitle(''); setBody(''); setLabels([]) }
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={`File an Issue in ${project.name}`} description="No triage labels are added for you: /triage decides those.">
      <form className="form" onSubmit={async (e) => {
        e.preventDefault(); if (!title.trim()) return
        await runAction(project.slug, 'issue.file', { title, body, labels }); reset(); onOpenChange(false)
      }}>
        <Field className="field"><FieldLabel className="field-label">Title</FieldLabel><Input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus /></Field>
        <MarkdownField label="Body" value={body} onChange={setBody} grow />
        <Field className="field">
          <FieldLabel className="field-label">Labels (optional)</FieldLabel>
          <Select multiple value={labels} onValueChange={(v) => setLabels(v as string[])} placeholder="None">
            <SelectTrigger className="select-trigger"><SelectValue /></SelectTrigger>
            <SelectContent className="select-content">
              {project.labels.filter((l) => !l.name.startsWith('idea')).map((l) => (
                <SelectItem key={l.name} value={l.name} className="select-item"><SelectItemIndicator>✓</SelectItemIndicator> {l.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="form-actions">
          <DialogCloseButton />
          <Button type="submit" className="btn btn-primary" disabled={!title.trim()}>File Issue</Button>
        </div>
      </form>
    </Modal>
  )
}
const DialogCloseButton = () => <DialogClose className="btn">Cancel</DialogClose>

export function EditIdeaDialog({ slug, idea, open, onOpenChange }: { slug: string; idea: Idea | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [name, setName] = React.useState('')
  const [description, setDescription] = React.useState('')
  const [score, setScore] = React.useState<number | null>(0)
  React.useEffect(() => { if (idea && open) { setName(idea.name); setDescription(idea.description); setScore(idea.score) } }, [idea, open])
  if (!idea) return null
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={`Edit Idea #${idea.id}`} description="Status changes and merges stay with their skills.">
      <form className="form" onSubmit={async (e) => {
        e.preventDefault(); await runAction(slug, 'idea.edit', { id: idea.id, name, description, score: score ?? 0 }); onOpenChange(false)
      }}>
        <Field className="field"><FieldLabel className="field-label">Name</FieldLabel><Input className="input" value={name} onChange={(e) => setName(e.target.value)} required /></Field>
        <MarkdownField label="Description" value={description} onChange={setDescription} rows={6} grow />
        <Field className="field">
          <FieldLabel className="field-label">Score</FieldLabel>
          <NumberInput value={score} onValueChange={setScore} min={0} step={1}>
            <NumberInputGroup className="num-group">
              <NumberInputDecrement className="num-step" aria-label="Decrease">−</NumberInputDecrement>
              <NumberInputControl className="num-control" />
              <NumberInputIncrement className="num-step" aria-label="Increase">+</NumberInputIncrement>
            </NumberInputGroup>
          </NumberInput>
        </Field>
        <div className="form-actions"><DialogCloseButton /><Button type="submit" className="btn btn-primary">Save</Button></div>
      </form>
    </Modal>
  )
}

/** An icon-only + button with hover text; used for Add idea and File issue. */
export function AddIconButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Tooltip delay={300}>
      <TooltipTrigger className="btn btn-primary btn-icon" aria-label={label} onClick={onClick}><span aria-hidden="true">+</span></TooltipTrigger>
      <TooltipContent className="tooltip" side="bottom">{label}</TooltipContent>
    </Tooltip>
  )
}

/** Add Idea: a + that opens the large Add Idea modal. */
export function AddIdeaButton({ slug }: { slug: string }) {
  const [open, setOpen] = React.useState(false)
  return <><AddIconButton label="Add idea" onClick={() => setOpen(true)} /><AddIdeaDialog slug={slug} open={open} onOpenChange={setOpen} /></>
}

/** File Issue: a + that opens the File Issue modal. */
export function FileIssueButton({ project }: { project: Project }) {
  const [open, setOpen] = React.useState(false)
  return <><AddIconButton label="File issue" onClick={() => setOpen(true)} /><FileIssueDialog project={project} open={open} onOpenChange={setOpen} /></>
}

export function AddIdeaDialog({ slug, open, onOpenChange }: { slug: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [name, setName] = React.useState('')
  const [description, setDescription] = React.useState('')
  React.useEffect(() => { if (open) { setName(''); setDescription('') } }, [open])
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Add an Idea" description="It starts as new, with Score 0.">
      <form className="form" onSubmit={async (e) => {
        e.preventDefault(); if (!name.trim()) return
        await runAction(slug, 'idea.add', { name: name.trim(), description: description.trim() }); onOpenChange(false)
      }}>
        <Field className="field"><FieldLabel className="field-label">Name</FieldLabel><Input className="input" value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></Field>
        <MarkdownField label="Description" value={description} onChange={setDescription} grow />
        <div className="form-actions"><DialogCloseButton /><Button type="submit" className="btn btn-primary" disabled={!name.trim()}>Add Idea</Button></div>
      </form>
    </Modal>
  )
}

export function ReviewDialog({ slug, pr, kind, open, onOpenChange }: { slug: string; pr: PR; kind: 'approve' | 'changes'; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [body, setBody] = React.useState('')
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={kind === 'approve' ? `Approve #${pr.number}` : `Request changes on #${pr.number}`}
      description={kind === 'approve' ? 'A comment is optional.' : 'Say what needs to change. The PR stays open.'}>
      <form className="form" onSubmit={async (e) => {
        e.preventDefault(); if (kind === 'changes' && !body.trim()) return
        await runAction(slug, kind === 'approve' ? 'pr.approve' : 'pr.requestChanges', { number: pr.number, body }); setBody(''); onOpenChange(false)
      }}>
        <MarkdownField label={kind === 'approve' ? 'Comment (optional)' : 'What needs to change'} value={body} onChange={setBody} rows={6} grow />
        <div className="form-actions"><DialogCloseButton />
          <Button type="submit" className={`btn ${kind === 'approve' ? 'btn-approve' : 'btn-danger'}`} disabled={kind === 'changes' && !body.trim()}>
            {kind === 'approve' ? 'Approve' : 'Request changes'}</Button>
        </div>
      </form>
    </Modal>
  )
}

/** The two review buttons plus their dialogs; variations place it where they like. */
export function ReviewActions({ slug, pr }: { slug: string; pr: PR }) {
  const [kind, setKind] = React.useState<'approve' | 'changes' | null>(null)
  if (pr.state !== 'OPEN') return null
  return (
    <div className="review-actions">
      <Button className="btn btn-approve" onClick={() => setKind('approve')}>Approve</Button>
      <Button className="btn btn-danger" onClick={() => setKind('changes')}>Request changes</Button>
      <ReviewDialog slug={slug} pr={pr} kind={kind ?? 'approve'} open={kind !== null} onOpenChange={(o) => !o && setKind(null)} />
    </div>
  )
}

// ---------------------------------------------------------------- Diff parsing
type DiffLine = { kind: 'add' | 'del' | 'ctx' | 'hunk'; text: string; oldNo?: number; newNo?: number }
export type FileDiff = { path: string; lines: DiffLine[]; additions: number; deletions: number }
export function parseDiff(diff: string): FileDiff[] {
  const files: FileDiff[] = []
  let cur: FileDiff | null = null; let o = 0; let n = 0
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git')) { const m = / b\/(.+)$/.exec(line); cur = { path: m?.[1] ?? line, lines: [], additions: 0, deletions: 0 }; files.push(cur); continue }
    if (!cur || line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ ') || line.startsWith('new file') || line.startsWith('deleted file') || line.startsWith('similarity') || line.startsWith('rename ')) continue
    if (line.startsWith('@@')) { const m = /@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line); o = Number(m?.[1] ?? 0); n = Number(m?.[2] ?? 0); cur.lines.push({ kind: 'hunk', text: line }); continue }
    if (line.startsWith('+')) { cur.lines.push({ kind: 'add', text: line.slice(1), newNo: n++ }); cur.additions++ }
    else if (line.startsWith('-')) { cur.lines.push({ kind: 'del', text: line.slice(1), oldNo: o++ }); cur.deletions++ }
    else if (line.startsWith('\\')) continue
    else cur.lines.push({ kind: 'ctx', text: line.slice(1), oldNo: o++, newNo: n++ })
  }
  return files
}

// ---------------------------------------------------------------- FileTree (Tree with paths)
export function FileTree({ files, value, onChange }: { files: FileDiff[]; value: string | null; onChange: (path: string) => void }) {
  const paths = files.map((f) => f.path)
  const items = React.useMemo(() => treeFromPaths(paths), [paths.join('|')])
  const byPath = new Map(files.map((f) => [f.path, f]))
  const folders = React.useMemo(() => { const s: string[] = []; const walk = (it: TreeItemData[]) => it.forEach((i) => { if (i.children) { s.push(i.value); walk(i.children) } }); walk(items); return s }, [items])
  const Items = ({ items }: { items: TreeItemData[] }) => <>{items.map((item) => {
    const f = byPath.get(item.value)
    return (
      <TreeItem key={item.value} value={item.value} className="tree-item">
        <TreeItemLabel className="tree-label">
          {item.children ? <TreeItemIndicator className="tree-ind">›</TreeItemIndicator> : <span className="tree-ind-spacer" />}
          <span className="tree-name">{item.label}</span>
          {f && <span className="tree-stat"><span className="add">+{f.additions}</span> <span className="del">−{f.deletions}</span></span>}
        </TreeItemLabel>
        {item.children && <TreeGroup><Items items={item.children} /></TreeGroup>}
      </TreeItem>
    )
  })}</>
  return (
    <Tree aria-label="Changed files" className="tree" items={items} value={value} defaultExpanded={folders} activation="automatic"
      onValueChange={(v) => { if (typeof v === 'string' && byPath.has(v)) onChange(v) }}>
      <Items items={items} />
    </Tree>
  )
}

// ---------------------------------------------------------------- DiffView (static display; unified or split)
export function DiffView({ file, mode, comments }: { file: FileDiff; mode: 'unified' | 'split'; comments: LineComment[] }) {
  const byLine = new Map<number, LineComment[]>()
  comments.filter((c) => c.path === file.path).forEach((c) => byLine.set(c.line, [...(byLine.get(c.line) ?? []), c]))
  const commentRow = (no: number | undefined, span: number) => no !== undefined && byLine.get(no)?.length ? (
    <tr className="diff-comments"><td colSpan={span}>{byLine.get(no)!.map((c, i) => (
      <div key={i} className="line-comment"><strong>{c.author}</strong> <span className="muted">{relTime(c.createdAt)}</span><Markdown text={c.body} /></div>
    ))}</td></tr>) : null
  if (mode === 'unified') {
    return (
      <table className="diff diff-unified"><colgroup><col className="c-ln" /><col className="c-ln" /><col /></colgroup><tbody>{file.lines.map((l, i) => (
        <React.Fragment key={i}>
          <tr className={`dl dl-${l.kind}`}>
            {l.kind === 'hunk' ? <td colSpan={3} className="hunk">{l.text}</td> : <>
              <td className="ln">{l.oldNo ?? ''}</td><td className="ln">{l.newNo ?? ''}</td>
              <td className="code"><span className="sign">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>{l.text}</td></>}
          </tr>
          {commentRow(l.newNo, 3)}
        </React.Fragment>
      ))}</tbody></table>
    )
  }
  // split: pair runs of deletions with following additions
  const rows: { left?: DiffLine; right?: DiffLine; hunk?: string }[] = []
  for (let i = 0; i < file.lines.length;) {
    const l = file.lines[i]
    if (l.kind === 'hunk') { rows.push({ hunk: l.text }); i++; continue }
    if (l.kind === 'ctx') { rows.push({ left: l, right: l }); i++; continue }
    const dels: DiffLine[] = []; const adds: DiffLine[] = []
    while (i < file.lines.length && file.lines[i].kind === 'del') dels.push(file.lines[i++])
    while (i < file.lines.length && file.lines[i].kind === 'add') adds.push(file.lines[i++])
    for (let k = 0; k < Math.max(dels.length, adds.length); k++) rows.push({ left: dels[k], right: adds[k] })
  }
  return (
    <table className="diff diff-split"><colgroup><col className="c-ln" /><col /><col className="c-ln" /><col /></colgroup><tbody>{rows.map((r, i) => (
      <React.Fragment key={i}>
        <tr className="dl">
          {r.hunk ? <td colSpan={4} className="hunk">{r.hunk}</td> : <>
            <td className="ln">{r.left?.oldNo ?? ''}</td><td className={`code half dl-${r.left?.kind ?? 'empty'}`}>{r.left?.text ?? ''}</td>
            <td className="ln">{r.right?.newNo ?? ''}</td><td className={`code half dl-${r.right?.kind ?? 'empty'}`}>{r.right?.text ?? ''}</td></>}
        </tr>
        {commentRow(r.right?.newNo, 4)}
      </React.Fragment>
    ))}</tbody></table>
  )
}

/** File tree + unified/split toggle + diff. Shared so all variations review the same way. */
export function PrFiles({ pr, layout = 'side' }: { pr: PR; layout?: 'side' | 'stack' }) {
  const files = React.useMemo(() => parseDiff(pr.diff ?? ''), [pr.diff])
  const [path, setPath] = React.useState<string | null>(files[0]?.path ?? null)
  const [mode, setMode] = React.useState<'unified' | 'split'>('unified')
  React.useEffect(() => setPath(files[0]?.path ?? null), [pr.number])
  if (!pr.diff) return <p className="empty">No diff in the snapshot for #{pr.number} (only the 4 newest PRs carry one).</p>
  const file = files.find((f) => f.path === path) ?? files[0]
  return (
    <div className={`pr-files pr-files-${layout}`}>
      <aside className="pr-tree"><FileTree files={files} value={file?.path ?? null} onChange={setPath} /></aside>
      <section className="pr-diff">
        <div className="pr-diff-head">
          <code className="path">{file?.path}</code>
          <Filter label="Diff layout" value={mode} onChange={setMode} options={[{ value: 'unified', label: 'Unified' }, { value: 'split', label: 'Split' }]} />
        </div>
        {file && <DiffView file={file} mode={mode} comments={pr.lineComments ?? []} />}
      </section>
    </div>
  )
}

/** PR conversation: body, comments, reviews, in time order. */
export function PrConversation({ pr }: { pr: PR }) {
  const events = [
    { at: pr.createdAt, author: pr.author, kind: 'opened', body: pr.body },
    ...(pr.comments ?? []).map((c) => ({ at: c.createdAt, author: c.author, kind: 'commented', body: c.body })),
    ...(pr.reviews ?? []).map((r) => ({ at: r.submittedAt, author: r.author, kind: r.state.toLowerCase().replace(/_/g, ' '), body: r.body })),
  ].sort((a, b) => a.at.localeCompare(b.at))
  return (
    <ol className="timeline">{events.map((e, i) => (
      <li key={i} className="event"><div className="event-head"><strong>{e.author}</strong> {e.kind} <span className="muted">{relTime(e.at)}</span></div>
        {e.body && <Markdown text={e.body} />}</li>
    ))}
      {!pr.comments && <li className="muted">Comments are in the snapshot for the 4 newest PRs only.</li>}
    </ol>
  )
}

// ---------------------------------------------------------------- Toasts
export function ToastHost() {
  return (
    <ToastRegion className="toast-region">
      {() => (
        <Toast className="toast">
          <div><ToastTitle className="toast-title" /><ToastDescription className="toast-desc" /></div>
          <ToastClose className="btn btn-ghost" aria-label="Dismiss">✕</ToastClose>
        </Toast>
      )}
    </ToastRegion>
  )
}

// ---------------------------------------------------------------- Project directory: search + pages (homepage)
/** Filters the registered projects by a search (name, slug or folder) and pages the result, recent first. */
export function useProjectDirectory(projects: Project[], pageSize: number) {
  const [query, setQueryRaw] = React.useState('')
  const [page, setPage] = React.useState(1)
  const q = query.trim().toLowerCase()
  const matches = [...projects]
    .sort((a, b) => (b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? ''))
    .filter((p) => !q || [p.name, p.slug, p.local.path].some((f) => f.toLowerCase().includes(q)))
  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize))
  const current = Math.min(page, pageCount)
  const setQuery = (v: string) => { setQueryRaw(v); setPage(1) }
  return { query, setQuery, page: current, setPage, pageCount, total: projects.length, matches, items: matches.slice((current - 1) * pageSize, current * pageSize) }
}

export function ProjectSearch({ value, onChange, count, total }: { value: string; onChange: (v: string) => void; count: number; total: number }) {
  return (
    <div className="project-search">
      <InputGroup className="search-group">
        <Input type="search" className="input" aria-label="Search projects" placeholder="Search projects by name or folder" value={value} onChange={(e) => onChange(e.target.value)} autoFocus />
        <InputClear className="btn btn-ghost" aria-label="Clear search" onClick={() => onChange('')}>✕</InputClear>
      </InputGroup>
      <span className="muted small" aria-live="polite">{value ? `${count} of ${total} projects` : `${total} projects`}</span>
    </div>
  )
}

/** Page links; renders nothing when everything fits on one page. */
export function Pager({ page, pageCount, onPageChange, label = 'Project pages' }: { page: number; pageCount: number; onPageChange: (p: number) => void; label?: string }) {
  if (pageCount <= 1) return null
  return (
    <Pagination aria-label={label} className="pager" pageCount={pageCount} page={page} onPageChange={(p) => onPageChange(p)}>
      <PaginationList className="pager-list">
        {({ items }) => (
          <>
            <PaginationItem><PaginationPrevious className="btn btn-small">← Previous</PaginationPrevious></PaginationItem>
            {items.map((item) => (
              <PaginationItem key={item}>{typeof item === 'number' ? <PaginationLink page={item} className="btn btn-small pager-link" /> : <PaginationEllipsis className="muted" />}</PaginationItem>
            ))}
            <PaginationItem><PaginationNext className="btn btn-small">Next →</PaginationNext></PaginationItem>
          </>
        )}
      </PaginationList>
    </Pagination>
  )
}

// ---------------------------------------------------------------- ProjectTabs: recent projects across the top, as many as fit
/**
 * Most recently used projects as a row of tabs, as many as fit the width, with
 * More (n) right-most linking to the homepage. A project already showing keeps
 * its place when you switch to it, so tabs don't jump under the pointer; one
 * opened from More or the homepage moves to the front.
 */
export function ProjectTabs({ projects, current }: { projects: Project[]; current: string | null }) {
  const navRef = React.useRef<HTMLDivElement>(null)
  const measureRef = React.useRef<HTMLDivElement>(null)
  const [order, setOrder] = React.useState<string[]>(() => recentProjects(projects, projects.length).map((p) => p.slug))
  const [fit, setFit] = React.useState(projects.length)
  // Keep the order in step with the registry, and bring a project opened from outside the row to the front.
  React.useEffect(() => {
    setOrder((prev) => {
      const known = new Set(projects.map((p) => p.slug))
      let next = prev.filter((s) => known.has(s))
      for (const p of recentProjects(projects, projects.length)) if (!next.includes(p.slug)) next.push(p.slug)
      if (current && next.indexOf(current) >= fit) next = [current, ...next.filter((s) => s !== current)]
      return next
    })
  }, [current, projects.length])
  const bySlug = new Map(projects.map((p) => [p.slug, p]))
  const ordered = order.map((s) => bySlug.get(s)).filter((p): p is Project => !!p)
  React.useLayoutEffect(() => {
    const nav = navRef.current, m = measureRef.current
    if (!nav || !m) return
    const compute = () => {
      const gap = 4
      const kids = [...m.children] as HTMLElement[]
      const more = kids.pop()!.offsetWidth
      const widths = kids.map((k) => k.offsetWidth)
      const avail = nav.clientWidth
      if (widths.reduce((a, w) => a + w, 0) + gap * (widths.length - 1) <= avail) { setFit(widths.length); return }
      let used = more, n = 0
      for (const w of widths) { if (used + gap + w > avail) break; used += gap + w; n++ }
      setFit(Math.max(1, n))
    }
    compute()
    const ro = new ResizeObserver(compute); ro.observe(nav)
    return () => ro.disconnect()
  }, [ordered.map((p) => p.slug).join('|')])
  const label = (p: Project) => p.name.split('/')[1] ?? p.name
  const behindText = (p: Project) => {
    const d = p.local.defaultBranch
    return d.behind > 0 ? `${d.name} is ${d.behind} commit${d.behind === 1 ? '' : 's'} behind GitHub. Update it from Status.` : null
  }
  const tab = (p: Project, measure = false) => (
    <a key={p.slug} href={measure ? undefined : href(p.slug)} title={`${p.name}  ${p.local.path}${behindText(p) ? `\n${behindText(p)}` : ''}`} aria-current={!measure && p.slug === current ? 'page' : undefined}
      className={`ptab ${p.slug === current ? 'active' : ''} ${p.missing ? 'missing' : ''}`}>{label(p)}{behindText(p) && <span className="ptab-dot" title={behindText(p)!} aria-label={behindText(p)!} />}</a>
  )
  const hidden = ordered.length - fit
  return (
    <div className="ptabs-wrap">
      <nav ref={navRef} className="ptabs" aria-label="Recent projects">
        {ordered.slice(0, fit).map((p) => tab(p))}
        {hidden > 0 && <a className="ptab ptab-more" href={href()}>More ({hidden}) →</a>}
      </nav>
      <div ref={measureRef} className="ptabs ptabs-measure" aria-hidden="true">
        {ordered.map((p) => tab(p, true))}
        <span className="ptab ptab-more">More ({ordered.length}) →</span>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- IdeaTrack: one-line lifecycle, this Idea's place in it
const TRACK = [
  { key: 'new', label: 'New' }, { key: 'grooming', label: 'Grooming' }, { key: 'has-spec', label: 'Has spec' },
  { key: 'has-tickets', label: 'Has tickets' }, { key: 'development', label: 'Development' }, { key: 'done', label: 'Done' },
] as const
type StepState = 'done' | 'current' | 'todo' | 'skipped'
const STEP_ICON: Record<StepState, string> = { done: '✓', current: '●', todo: '○', skipped: '–' }
const STEP_WORD: Record<StepState, string> = { done: 'done', current: 'current stage', todo: 'not yet', skipped: 'skipped' }

/** Draws a one-line track: each step done, current, not yet or skipped, plus an optional exit pill. */
export function StatusTrack({ label, steps, exit }: { label: string; steps: { label: string; state: StepState }[]; exit?: { text: string; tone: 'bad' | 'muted' } }) {
  return (
    <div className={`track ${exit ? 'track-off' : ''}`}>
      {exit && <span className={`track-exit ${exit.tone === 'muted' ? 'merged' : ''}`}><span aria-hidden="true">✕</span> {exit.text}</span>}
      <ol className="track-steps" aria-label={label}>
        {steps.map((t, i) => (
          <li key={t.label} className={`track-step step-${t.state}`} aria-current={t.state === 'current' ? 'step' : undefined}>
            {i > 0 && <span className={`track-line ${t.state !== 'todo' ? 'line-done' : ''}`} aria-hidden="true" />}
            <span className="track-icon" aria-hidden="true">{STEP_ICON[t.state]}</span>
            <span className="track-label">{t.label}</span>
            <span className="sr-only">, {STEP_WORD[t.state]}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Where an Idea sits in New → Grooming → Has spec → Has tickets → Development → Done. */
export function IdeaTrack({ idea }: { idea: Idea }) {
  const status = idea.status === 'planning' ? 'grooming' : idea.status
  const off = status === 'rejected' || status === 'merged'
  const at = TRACK.findIndex((t) => t.key === status)
  // Tickets written straight from grooming (several links, no spec) mean the spec step was skipped.
  const links = idea.linked === 'none' ? 0 : idea.linked.split(',').length
  const specSkipped = status === 'has-tickets' && links > 1
  const stateOf = (i: number): StepState => {
    if (off) return 'todo'
    if (status === 'done') return 'done'
    if (i === at) return 'current'
    if (i > at) return 'todo'
    return TRACK[i].key === 'has-spec' && specSkipped ? 'skipped' : 'done'
  }
  return <StatusTrack label={`Progress of Idea #${idea.id}`} steps={TRACK.map((t, i) => ({ label: t.label, state: stateOf(i) }))}
    exit={off ? { text: status === 'rejected' ? 'Rejected' : 'Merged away', tone: status === 'rejected' ? 'bad' : 'muted' } : undefined} />
}

/** The PR that works on an Issue: one whose title, body or branch names it. The furthest along wins. */
export function prForIssue(p: Project, issue: Issue): PR | undefined {
  return prsNaming(p, issue.number)[0]
}

/** Every PR whose title, body or branch names #n, furthest along first (merged, open, closed). */
export function prsNaming(p: Project, n: number): PR[] {
  const ref = new RegExp(`(^|[^\\w])#${n}(?!\\d)`)
  const branchRef = new RegExp(`(^|[^\\d])${n}([^\\d]|$)`)
  const rank = (x: PR) => (x.state === 'MERGED' ? 3 : x.state === 'OPEN' ? 2 : 1)
  return p.prs.filter((x) => ref.test(`${x.title}\n${x.body}`) || branchRef.test(x.headRefName)).sort((a, b) => rank(b) - rank(a))
}

/** Where an Issue sits in the GitHub flow: Filed → Branch → Pull request → Review → Merged → Closed. */
export function IssueTrack({ p, issue, onOpenPr }: { p: Project; issue: Issue; onOpenPr?: (pr: PR) => void }) {
  const pr = prForIssue(p, issue)
  const n = String(issue.number)
  const hasBranch = !!pr || p.branches.some((b) => new RegExp(`(^|[^\\d])${n}([^\\d]|$)`).test(b.name))
  const closed = issue.state !== 'OPEN'
  const notPlanned = closed && issue.stateReason === 'NOT_PLANNED'
  const reached = [true, hasBranch, !!pr, pr?.reviewDecision === 'APPROVED' || pr?.state === 'MERGED', pr?.state === 'MERGED', closed]
  const labels = ['Filed', 'Branch', 'Pull request', 'Review', 'Merged', 'Closed']
  const firstOpen = reached.indexOf(false)
  const steps = labels.map((label, i): { label: string; state: StepState } => {
    if (notPlanned) return { label, state: i === 0 ? 'done' : 'todo' }
    if (reached[i]) return { label, state: 'done' }
    if (closed) return { label, state: 'skipped' } // closed without this step
    return { label, state: i === firstOpen ? 'current' : 'todo' }
  })
  return (
    <>
      <StatusTrack label={`Progress of Issue #${issue.number}`} steps={steps} exit={notPlanned ? { text: 'Closed: not planned', tone: 'muted' } : undefined} />
      {pr && <p className="track-note muted small">Worked on in <a href={`#/${p.slug}/prs/${pr.number}`} onClick={onOpenPr ? (e) => { e.preventDefault(); onOpenPr(pr) } : undefined}>#{pr.number}</a> ({pr.state.toLowerCase()}{pr.reviewDecision ? `, ${pr.reviewDecision.replace(/_/g, ' ').toLowerCase()}` : ''})</p>}
    </>
  )
}
