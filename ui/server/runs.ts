// Skill runs: starting one, following its turns, and ending it. Each Idea has
// one saved chain of runs in a file of its own in the data folder: its latest
// run, and the ended runs that run went on from. At most one run of a chain,
// its latest, is unfinished. A project-level entry's run is about the project
// instead: the project has one saved run of that entry, in a file of its own,
// and no chain. A run is saved after every change, so a reload, a second tab
// or the next server reads the same one.

import { randomBytes, randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'

import { afterBuildTurn, buildWorktree, countLines, LINES_EVERY_MS } from './build.ts'
import type { Deps } from './deps.ts'
import type { Harness, PermissionAsk, RunningTurn, TurnEnd } from './harness.ts'
import { harnessOf, harnessStatuses } from './harness-list.ts'
import { changesOf, revise } from './lookups.ts'
import { serialPerKey } from './serial.ts'
import { createUatStage } from './run-uat.ts'
import { ideaLabels, loadIdea, releasesRepo } from './project.ts'
import type { FoundIdea } from './project.ts'
import { repoOf } from './registry.ts'
import type { Entry } from './registry.ts'
import { parseChain } from './saved-run.ts'
import { attachmentProblem, attachmentType, boardOf, diagramOf, diagramPath, isImageType, prototypeBranch, prototypeFolder, prototypesOf, SETUP_WRITES, setupDraftOf, specOf } from './shared.ts'
import { setupDraftProblem } from './setup-draft.ts'
import { afterTurn, changedSinceDraft, reidentify, withBefore, writeDraft } from './setup-writes.ts'
import { addTokens, NO_TOKENS, stageTokens } from './tokens.ts'
import { readSettings } from './settings.ts'
import { isAsChanged, isProjectLevel, NO_CHANGE, singleStatus, SKILLS, specCommands, ticketCommands } from './skills.ts'
import { literal } from './commands.ts'
import type { SkillEntry, SkillRegistry, SkillTarget } from './skills.ts'
import type { LookupRequest } from './reply.ts'
import { checkModel, isStaleFor, MODEL_PATH } from './architecture-model.ts'
import { renderDiagram, TEMPLATE_PATH } from './diagram.ts'
import type { Answer, Attachment, DiagramView, DiagramWritten, DocsLanding, EditWritten, MappedStep, ModelWritten, HarnessId, IdeaState, Lookup, PageWritten, PermissionModeId, ProjectRunView, PrototypePage, PrototypesKept, RunRead, RunView, RunsOverview, RunState, RunStep, RunTurn, Question, SkillRun, StartProblem, StatusChange, Tokens, TurnStep, Written } from './types.ts'
import { ATTACHMENT_ID, withFiles } from './run-requests.ts'
import type { AnswerRequest, AsideRequest, DraftRequest, PermitRequest, RetryRequest, StartRequest, StepRequest } from './run-requests.ts'
import type { Plan } from './run-input.ts'
import { draftFor, inputOf, isFor, isSameIdea, noneOf, stageOfStep, stateOf, whereAt } from './run-input.ts'
import { aboutOf, edited, filesOf, folderOf, ideaOf, isDocEdit, isStatusChange, pathOf, RUN_ID, sentFiles, worktreeOf } from './run-files.ts'
import type { RunAbout } from './run-files.ts'

const FINAL: readonly RunState[] = ['finished', 'declined', 'stopped']
const STEPS_KEPT = 500
const STEP_TEXT_KEPT = 1_000

export const isEnded = (run: SkillRun): boolean => FINAL.includes(run.state)

// What a project-level run's turns are held against: it is about no Idea,
// so there is no state of one to change, and none that could have changed.
const NO_IDEA: IdeaState = { statuses: [], isOpen: true, linked: [] }

// A project-level run's file names its entry, so a name the browser gives is
// one of the registry's project-level entries, or it names no run.
export const projectAbout = (skills: SkillRegistry, name: string): RunAbout | null =>
  Object.hasOwn(skills, name) && isProjectLevel(skills[name]) ? { project: name } : null

// `turn` is null for the moment between saving the turn and starting it.
type Live = { run: SkillRun; turn: RunningTurn | null; isStopping: boolean }

// The chain a saved file holds, as the server keeps it.
type Chain = { run: SkillRun; earlier: SkillRun[] }

export const createRuns = (deps: Deps, skills: SkillRegistry = SKILLS) => {
  // The turns this server has a program working on, by the run's file.
  const live = new Map<string, Live>()
  // The Lookups this server has a program working on, by the run's file and
  // the Lookup's id.
  const looking = new Map<string, Map<string, RunningTurn>>()
  // The Lookups a restarted server is starting again, by their id, until
  // their program is in `looking`.
  const resuming = new Set<string>()
  // The ended runs before each file's latest, oldest first, as last read or
  // started. They never change, so a save writes them as they are.
  const chains = new Map<string, SkillRun[]>()
  // What changes an Idea's run, and the saves of its file, each go one at
  // a time per file.
  const perIdea = serialPerKey()
  const saves = serialPerKey()
  // The server is stopping, so no turn starts any more.
  let isClosing = false
  const now = () => deps.now().toISOString()

  // What starts, answers or ends an Idea's run goes one at a time, so of two
  // clicks at once the second finds what the first did.
  const inOrder = <T>(path: string, work: () => Promise<T>): Promise<T> => perIdea.run(path, work)

  // A saved run names a skill of the registry, so it has an entry.
  const entryOf = (run: Pick<SkillRun, 'skill'>): SkillEntry => {
    const found = skills[run.skill]

    if (found === undefined) {
      throw new Error(`No skill ${run.skill} can be run here.`)
    }

    return found
  }

  // The branch of the run's worktree; null for one in the project's own
  // folder, as every project-level run is.
  const branchOf = (run: Pick<SkillRun, 'skill' | 'idea'>): string | null => (run.idea === null ? null : (entryOf(run).branch?.(run.idea) ?? null))

  // What the run's questions may propose: nothing, for a project-level run.
  const changeFormatOf = (run: Pick<SkillRun, 'skill' | 'idea'>, target: SkillTarget) => (run.idea === null ? NO_CHANGE : entryOf(run).change(target))

  // Saves of one run go out in order, so the newest is what stays.
  const save = (path: string, run: SkillRun): Promise<void> => {
    const text = `${JSON.stringify({ version: 1, run, earlier: chains.get(path) ?? [] }, null, 2)}\n`

    return saves.run(path, () => deps.files.write(path, text))
  }

  // A file that is there but can't be used is told apart from none at all.
  const readSaved = async (path: string, about: RunAbout): Promise<Chain | null | 'damaged'> => {
    try {
      return parseChain(JSON.parse(await deps.files.read(path)), about, skills) ?? 'damaged'
    } catch {
      return (await deps.files.exists(path)) ? 'damaged' : null
    }
  }

  const load = async (entry: Entry, about: RunAbout): Promise<RunRead> => {
    const path = pathOf(deps.dataDir, entry, about)
    const working = live.get(path)

    if (working !== undefined) {
      return { run: working.run, earlier: chains.get(path) ?? [], problem: null }
    }

    await saves.idle(path)
    const chain = await readSaved(path, about)

    if (chain === 'damaged') {
      return {
        run: null,
        problem:
          typeof about === 'number'
            ? `The last check of #${about} was saved in ${path}, and that file can't be read. A new check replaces it.`
            : `The project's last ${about.project} run was saved in ${path}, and that file can't be read. A new run replaces it.`,
      }
    }

    if (chain === null) {
      return { run: null, problem: null }
    }

    const { run, earlier } = chain
    const mine = looking.get(path)
    const open = run.state === 'waiting' && !isClosing ? run.turns.at(-1) : undefined
    const canResume = entryOf(run).reply.lookups !== undefined && harnessOf(run.harness).canBranch

    chains.set(path, earlier)
    // A Lookup's program ended with the server that started it. One of the
    // Round still open runs again (story 9), so Submit stays held until it
    // ends; any other, or one saved without its task, ended there.
    run.turns.forEach(turn =>
      turn.lookups?.forEach(one => {
        if (one.endedAt !== null || mine?.has(one.id) === true || resuming.has(one.id)) {
          return
        }

        if (turn === open && canResume && one.task !== undefined) {
          resumeLookup(path, run, entry, one, one.task)
        } else {
          one.endedAt = now()
          one.error = 'The server stopped before it ended.'
        }
      }),
    )

    // Its program ended with the server that started it.
    return { run: run.state === 'working' && !live.has(path) ? { ...run, state: 'interrupted' } : run, earlier, problem: null }
  }

  // A damaged run counts as none: there is nothing left to go on with.
  const read = async (entry: Entry, about: RunAbout): Promise<SkillRun | null> => (await load(entry, about)).run

  const endTurn = (run: SkillRun, turn: RunTurn, state: RunState) => {
    turn.endedAt = now()
    // Its sub-agents end with it.
    turn.agents?.forEach(agent => {
      agent.endedAt ??= turn.endedAt
    })
    run.state = state
    run.endedAt = FINAL.includes(state) ? turn.endedAt : null
  }

  const targetOf = async (entry: Entry, about: RunAbout): Promise<SkillTarget> => ({
    idea: ideaOf(about),
    repo: repoOf(entry),
    releasesRepo: await releasesRepo(deps, entry.path),
    pluginRoot: deps.pluginRoot,
  })

  // The Idea as it is now, or why it can't be told. A project-level run
  // (null) has none to read.
  const look = async (entry: Entry, idea: number | null): Promise<IdeaState | string> => {
    if (idea === null) {
      return NO_IDEA
    }

    try {
      const found = await loadIdea(deps, entry, idea)

      return found === null ? `#${idea} isn't an Idea any more` : found.isMergedAway ? `#${idea} was merged into another Idea` : stateOf(found)
    } catch (error) {
      return `#${idea} couldn't be read (${error instanceof Error ? error.message : String(error)})`
    }
  }

  // The user is told what GitHub says, never what the agent says it did.
  const writtenOf = (change: StatusChange, found: IdeaState | string): Written =>
    typeof found === 'string' ? { idea: null, error: found, isAsAccepted: false } : { idea: found, error: null, isAsAccepted: isAsChanged(change, found) }

  // What the page reads. When the server stopped during a turn that could
  // write, the Idea is read first, to tell what was written.
  const open = async (entry: Entry, about: RunAbout): Promise<RunRead> => {
    const path = pathOf(deps.dataDir, entry, about)
    const isUntold = ({ run }: RunRead) => {
      const turn = run?.turns.at(-1)

      return run?.state === 'interrupted' && turn?.change != null && (turn.written === null || turn.written.error !== null)
    }
    const found = await load(entry, about)

    if (!isUntold(found)) {
      return found
    }

    return inOrder(path, async () => {
      const again = await load(entry, about)
      const turn = again.run?.turns.at(-1)

      if (again.run !== null && turn?.change != null && isUntold(again)) {
        turn.written = writtenOf(turn.change, await look(entry, ideaOf(about)))
        turn.endedAt = now()
        await save(path, again.run).catch(() => undefined)
      }

      return again
    })
  }

  // The run's worktree, made on its branch when it isn't there: from the
  // branch when that is there already, else from the default branch on
  // GitHub. Null when the run has none; a string says why it couldn't be made.
  const worktree = async (entry: Entry, run: Pick<SkillRun, 'skill' | 'idea'>): Promise<{ path: string } | string | null> => {
    const branch = branchOf(run)

    if (branch === null) {
      return null
    }

    const path = worktreeOf(deps.dataDir, entry, branch)

    if (await deps.files.exists(path)) {
      return { path }
    }

    const git = (...argv: string[]) => deps.run(['git', ...argv], { cwd: entry.path }).catch((error: unknown) => ({ code: 1, stdout: '', stderr: String(error) }))

    await git('worktree', 'prune')
    const isThere = (await git('rev-parse', '--verify', '--quiet', `refs/heads/${branch}`)).code === 0

    if (!isThere) {
      await git('fetch', 'origin', entry.defaultBranch)
    }

    const added = isThere ? await git('worktree', 'add', path, branch) : await git('worktree', 'add', '-b', branch, path, `origin/${entry.defaultBranch}`)

    return added.code === 0 ? { path } : `the worktree for ${branch} couldn't be made (${added.stderr.trim() || 'git worktree add failed'})`
  }

  // A file of the run's worktree, or null when there is none.
  const fileOf = (path: string, file: string): Promise<string | null> => deps.files.read(join(path, file)).catch(() => null)

  // Why one of the edits a Round proposes doesn't fit the file it is for,
  // as the run's worktree has it; null when every one fits.
  const misfitOf = async (entry: Entry, run: SkillRun, questions: readonly Question[]): Promise<string | null> => {
    const edits = questions.map(question => question.change).filter(isDocEdit)

    if (edits.length === 0) {
      return null
    }

    const place = await worktree(entry, run)

    if (place === null || typeof place === 'string') {
      return place ?? 'this run has no worktree to write to'
    }

    for (const edit of edits) {
      const result = edited(await fileOf(place.path, edit.path), edit)

      if ('error' in result) {
        return result.error
      }
    }

    return null
  }

  // Writes each accepted edit to the run's worktree, in the Round's order,
  // exactly as the user saw it, and tells what became of each.
  const writeEdits = async (entry: Entry, run: SkillRun, questions: readonly Question[], answers: readonly Answer[]): Promise<EditWritten[]> => {
    const accepted = questions.flatMap((question, at) => (isDocEdit(question.change) && answers[at]?.kind === 'accepted' ? [{ at, edit: question.change }] : []))

    if (accepted.length === 0) {
      return []
    }

    const place = await worktree(entry, run)
    const written: EditWritten[] = []

    for (const { at, edit } of accepted) {
      if (place === null || typeof place === 'string') {
        written.push({ at, path: edit.path, error: place ?? 'this run has no worktree to write to' })
        continue
      }

      const file = join(place.path, edit.path)
      const result = edited(await fileOf(place.path, edit.path), edit)
      const error = 'error' in result ? result.error : await deps.files.write(file, result.text).then(() => null, (failed: unknown) => `it couldn't be saved (${String(failed)})`)

      written.push({ at, path: edit.path, error })
    }

    return written
  }

  // Why a reply's prototype pages can't be taken: a new page with no HTML,
  // or any page in a run about no Idea.
  const pageProblem = (run: SkillRun, pages: readonly PrototypePage[] | null): string | null => {
    if (run.idea === null && (pages ?? []).length > 0) {
      return 'it gives prototype pages, and this run is about no Idea'
    }

    const known = prototypesOf(run).filter(page => page.at !== null).map(page => page.name)
    const empty = (pages ?? []).find(page => page.html.trim() === '' && !known.includes(page.name))

    return empty === undefined ? null : `its prototype page ${empty.name} is new and has no HTML`
  }

  // Writes each page a reply gives to the groom worktree's prototype folder,
  // and tells what became of each. One with no HTML is only marked.
  const writePages = async (entry: Entry, run: SkillRun, idea: number, pages: readonly PrototypePage[]): Promise<PageWritten[]> => {
    const place = await worktree(entry, run)
    const written: PageWritten[] = []

    for (const { name, title, html, isRejected } of pages) {
      const path = `${prototypeFolder(idea)}/${name}.html`
      const isWritten = html.trim() !== ''
      const error = !isWritten
        ? null
        : place === null || typeof place === 'string'
          ? (place ?? 'this run has no worktree to write to')
          : await deps.files.write(join(place.path, path), html).then(
              () => null,
              (failed: unknown) => `it couldn't be saved (${String(failed)})`,
            )

      written.push({ name, title, path, isRejected, isWritten: isWritten && error === null, error })
    }

    return written
  }

  // What a run's first turn starts with: the change, if any, that the click
  // starting it is a yes to, with the words that make it.
  const startPlan = async (entry: Entry, run: SkillRun, target: SkillTarget, before: IdeaState): Promise<Plan> => {
    const skill = entryOf(run)
    const change = skill.startChange(target, before)
    const writeCommands = change === null ? [] : skill.writeCommands(change, before, await ideaLabels(deps, entry))

    return { answers: null, aside: null, before, isOutdated: false, change, edits: [], writeCommands }
  }

  // Ends a turn with what its program gave back.
  const settle = async (working: Live, turn: RunTurn, end: TurnEnd, entry: Entry, target: SkillTarget): Promise<void> => {
    const { run } = working
    // The Round that the user's reply left open, if one started this turn.
    const open = turn.aside === null ? undefined : run.turns[turn.aside.round - 1]
    const { reply: format } = entryOf(run)
    // Publishing a board or a spec, or making a setup draft's writes, may end with nothing more to ask.
    const reply = 'error' in end ? null : format.parse(end.reply, changeFormatOf(run, target), open !== undefined || turn.step === 'create-tickets' || turn.step === 'create-spec' || turn.step === SETUP_WRITES || turn.step === 'map-architecture' || turn.step === 'fix-diagram')
    const proposed = reply === null || typeof reply === 'string' ? null : (reply.questions.map(question => question.change).find(isStatusChange) ?? null)
    const found = turn.change !== null || proposed !== null ? await look(entry, run.idea) : null
    const misfit = reply === null || typeof reply === 'string' ? null : await misfitOf(entry, run, reply.questions)
    const unwritten = reply === null || typeof reply === 'string' ? null : pageProblem(run, reply.prototypes ?? null)

    // Stopped meanwhile: `stop` says how the run ended.
    if (working.isStopping) {
      return
    }

    if (turn.change !== null && found !== null) {
      turn.written = writtenOf(turn.change, found)
    }

    // What became of each approved setup write, as the turn's steps show it,
    // and the repo worked out again, as a write may have given it a remote.
    if (turn.setupWrites !== undefined) {
      turn.setupWrites = afterTurn(turn.setupWrites, turn.steps)
      await reidentify(deps, entry)
    }

    if ('error' in end) {
      turn.error = { source: 'harness', message: end.error }

      return endTurn(run, turn, 'failed')
    }

    const problem =
      typeof reply === 'string'
        ? reply
        : misfit !== null
          ? `it proposes an edit that doesn't fit: ${misfit}`
          : unwritten !== null
          ? unwritten
          : proposed === null || found === null
          ? null
          : typeof found === 'string'
            ? `it proposes a change, and ${found}`
            : singleStatus(found) === proposed.from
              ? null
              : `it proposes a move from ${proposed.from ?? 'no single status'}, and #${run.idea} has ${found.statuses.join(' and ') || 'no status'}`

    if (problem !== null || reply === null || typeof reply === 'string') {
      turn.error = { source: 'reply', message: `The agent's reply can't be used: ${problem}.` }

      return endTurn(run, turn, 'failed')
    }

    if (open !== undefined && !reply.isFinished && reply.questions.length === 0) {
      // Its proposal still rests on the Idea as it was when it was asked.
      reply.questions = open.reply?.questions ?? []
      turn.before = open.before
    }

    // The pages go to the worktree; the saved reply keeps none of their text.
    if (reply.prototypes != null) {
      if (run.idea !== null) {
        turn.pages = await writePages(entry, run, run.idea, reply.prototypes)
      }

      delete reply.prototypes
    }

    // A diagram becomes its page in the worktree; the saved reply keeps none
    // of its text.
    if (reply.diagram != null) {
      if (run.idea !== null) {
        turn.diagram = await writeDiagram(entry, run, run.idea, turn, reply.diagram)
      }

      delete reply.diagram
    }

    // A setup draft is shown against the project's files as they are now.
    if (reply.setupDraft != null) {
      reply.setupDraft = await withBefore(deps, entry, reply.setupDraft)
    }

    // A mapping turn's model is checked and written; any other reply's is
    // dropped. The saved reply keeps none of its text.
    if (turn.step === 'map-architecture') {
      turn.mapped = await writeModel(entry, run, reply.model)
    }

    delete reply.model

    turn.reply = reply
    turn.drafts = reply.questions.map(question => draftFor(question, open))

    // A published spec lands the grooming's glossary and ADR edits, and its
    // Architecture Model. Published tickets land them when no spec did.
    const isLanded = run.turns.some(one => one !== turn && one.docs != null)

    if (turn.written?.isAsAccepted === true && (turn.step === 'create-spec' || (turn.step === 'create-tickets' && !isLanded))) {
      turn.docs = await landDocs(entry, run, null)
    }

    // A mapping turn leaves the run working: its visual step starts next.
    endTurn(run, turn, reply.isFinished ? 'finished' : turn.step === 'map-architecture' && turn.mapsFor !== undefined ? 'working' : 'waiting')
  }

  // Splices a diagram's JSON into the architecture-visuals template and
  // writes the page for its view to the groom worktree, over any earlier
  // one, with the problems the page reports on its data. A turn of the
  // Tickets stage gives a board when its JSON names no view it can be.
  const writeDiagram = async (entry: Entry, run: SkillRun, idea: number, turn: RunTurn, text: string): Promise<DiagramWritten> => {
    const fallback: DiagramView = turn.step === 'tickets' || turn.fixes === 'tickets' ? 'board' : 'overlay'
    const template = await deps.files.read(join(deps.pluginRoot, TEMPLATE_PATH)).catch(() => null)

    if (template === null) {
      return { view: fallback, problems: [], error: "the architecture-visuals template couldn't be read" }
    }

    const { view, html, problems } = renderDiagram(template, text, fallback)
    const place = await worktree(entry, run)
    const error =
      place === null || typeof place === 'string'
        ? (place ?? 'this run has no worktree to write to')
        : await deps.files.write(join(place.path, diagramPath(idea, view)), html).then(
            () => null,
            (failed: unknown) => `it couldn't be saved (${String(failed)})`,
          )

    return { view, problems, error }
  }

  // What a run is told when the page finds problems in its diagram's data.
  const diagramFix = ({ view, problems }: DiagramWritten): string =>
    [
      `The ${view === 'board' ? 'Issue board' : 'change overlay'} diagram you gave has problems: the page's red banner lists each one.`,
      ...problems.map(problem => `- ${problem}`),
      'Fix the JSON and give the whole diagram again in diagram. Change nothing else: spec and tickets null, no questions, and isFinished false.',
    ].join('\n')

  // Checks the model a mapping turn gave against MODEL.md's shape and, when
  // it is one, writes it to the groom worktree, where it lands with the
  // grooming's glossary and ADR edits.
  const writeModel = async (entry: Entry, run: SkillRun, text: string | undefined): Promise<ModelWritten> => {
    const checked = text === undefined ? { problems: ['the mapping gave no model'] } : checkModel(text)

    if ('problems' in checked) {
      return { path: MODEL_PATH, problems: checked.problems }
    }

    const place = await worktree(entry, run)

    if (place === null || typeof place === 'string') {
      return { path: MODEL_PATH, problems: [place ?? 'this run has no worktree to write to'] }
    }

    const error = await deps.files.write(join(place.path, MODEL_PATH), `${JSON.stringify(checked.model, null, 2)}\n`).then(
      () => null,
      (failed: unknown) => `it couldn't be saved (${String(failed)})`,
    )

    return { path: MODEL_PATH, problems: error === null ? [] : [error] }
  }

  // Whether a visual step must map the architecture first: the groom
  // worktree has no Architecture Model, or none that checks out, or a file
  // under a component's paths changed since its mappedAt, as the
  // architecture-visuals skill tells staleness.
  const needsMapping = async (entry: Entry, run: SkillRun): Promise<boolean> => {
    const place = await worktree(entry, run)

    if (place === null || typeof place === 'string') {
      return true
    }

    const text = await fileOf(place.path, MODEL_PATH)
    const checked = text === null ? null : checkModel(text)

    if (checked === null || 'problems' in checked) {
      return true
    }

    const diff = await deps.run(['git', 'diff', '--name-only', checked.model.mappedAt, 'HEAD'], { cwd: place.path }).catch(() => ({ code: 1, stdout: '', stderr: '' }))

    return diff.code !== 0 || isStaleFor(checked.model, diff.stdout.split(/\r?\n/).map(line => line.trim()).filter(line => line !== ''))
  }

  // Starts the run's next turn and returns once it is saved as working.
  const startTurn = async (path: string, run: SkillRun, entry: Entry, target: SkillTarget, { writeCommands, step, ...plan }: Plan): Promise<void> => {
    if (isClosing) {
      throw new Error('The dev-skills UI is stopping, so nothing was started.')
    }

    const skill = entryOf(run)
    const { lookups } = skill.reply
    // Lookups revise a Round, so a stage step starts none.
    const canLook = lookups !== undefined && step === undefined && harnessOf(run.harness).canBranch
    const schema = skill.reply.schema(changeFormatOf(run, target))
    // The answers are to the last Round asked before this turn, and come
    // after what that Round's Lookups changed in it.
    const asked = run.turns.findLast(one => one.reply !== null)
    const turn: RunTurn = { startedAt: now(), endedAt: null, ...plan, written: null, steps: [], reply: null, drafts: [], error: null, ...(step === undefined ? {} : { step, stage: stageOfStep(step, plan.mapsFor ?? plan.fixes) }) }
    // Publishing tickets or a spec moves the Idea through set-idea-status, as the skill says.
    const writeSkills = turn.change === null ? [] : [...new Set([...skill.writeSkills, ...(step === 'create-tickets' || step === 'create-spec' ? ['set-idea-status'] : [])])]
    const branch = branchOf(run)
    const folder = filesOf(deps.dataDir, entry, aboutOf(run), run.id)
    // The run's folder opens to its reading once the user has attached something.
    const hasFiles = await deps.files.exists(folder)
    // Every Build turn starts in the Permission mode saved when it starts.
    const permissionMode = skill.tools === 'own' ? (await readSettings(deps, entry.path)).effective.permissionModes[run.harness] : undefined
    const working: Live = { run, turn: null, isStopping: false }

    run.turns.push(turn)
    run.state = 'working'
    // A finished Build goes on, as Generate test plan does.
    run.endedAt = null
    live.set(path, working)

    const release = () => {
      if (live.get(path) === working) {
        live.delete(path)
      }
    }

    try {
      await save(path, run)
    } catch (error) {
      release()

      throw error
    }

    // Saved as working, so the next server offers to try it again.
    if (isClosing) {
      return release()
    }

    const onStep = (step: RunStep) => {
      const text = step.text.length > STEP_TEXT_KEPT ? `${step.text.slice(0, STEP_TEXT_KEPT)}…` : step.text
      const output = step.output === undefined || step.output.text.length <= STEP_TEXT_KEPT ? step.output : { ...step.output, text: `${step.output.text.slice(0, STEP_TEXT_KEPT)}…` }
      const at = turn.steps.findIndex(one => one.id === step.id)
      const kept = { ...step, text, ...(output === undefined ? {} : { output }) }

      if (at !== -1) {
        turn.steps[at] = kept
      } else if (turn.steps.length < STEPS_KEPT) {
        turn.steps.push(kept)
      }

      void save(path, run).catch(() => undefined)
    }

    const onPermission = (ask: PermissionAsk) => {
      turn.prompts = [...(turn.prompts ?? []), { ...ask, askedAt: now(), answer: null, answeredAt: null }]
      void save(path, run).catch(() => undefined)
    }
    const given = inputOf(skill, turn, asked?.reply?.questions ?? [], target, writeCommands, folder)
    const changes = turn.answers === null ? null : changesOf(asked)

    working.turn = harnessOf(run.harness).turn(
      deps,
      {
        cwd: branch === null ? entry.path : worktreeOf(deps.dataDir, entry, branch),
        ...(skill.tools === 'own' ? { tools: 'own' as const, permissionMode, checkout: entry.path } : {}),
        model: run.model,
        conversation: run.conversation,
        input: changes === null || !('text' in given) ? given : { text: `${changes}\n${given.text}` },
        instructions: lookups === undefined || step !== undefined ? skill.reply.instructions : `${skill.reply.instructions}\n${canLook ? lookups.branched : lookups.foreground}`,
        schema: canLook ? lookups.withLookups(schema) : schema,
        readDirs: hasFiles ? [folder] : [],
        images: sentFiles(turn).flatMap(file => (isImageType(file.type) ? [join(folder, file.id)] : [])),
        commands: [...skill.readCommands(target), ...writeCommands],
        skills: [...skill.readSkills, ...writeSkills],
      },
      {
        onConversation: id => {
          run.conversation = id
          void save(path, run).catch(() => undefined)
        },
        onStep,
        onPermission,
        onTokens: tokens => {
          turn.tokens = tokens
          void save(path, run).catch(() => undefined)
        },
        onFallback: fallback => {
          turn.fallback = fallback
          void save(path, run).catch(() => undefined)
        },
        onAgent: ({ id, label, isRunning }) => {
          const known = turn.agents?.find(one => one.id === id)

          if (isRunning && known === undefined) {
            turn.agents = [...(turn.agents ?? []), { id, label, startedAt: now(), endedAt: null }]
          } else if (!isRunning && known !== undefined) {
            known.endedAt ??= now()
          }

          void save(path, run).catch(() => undefined)
        },
      },
    )

    void working.turn.done
      .catch((error: unknown): TurnEnd => ({ error: error instanceof Error ? error.message : String(error) }))
      .then(async end => {
        // When it was stopped, `stop` settles and saves it.
        if (!working.isStopping) {
          await settle(working, turn, end, entry, target)
        }

        // A mapping turn that ended well starts its visual step. When that
        // can't start, the run waits, and the step's button starts it again.
        if (!working.isStopping && turn.step === 'map-architecture' && turn.mapsFor !== undefined && run.state === 'working') {
          try {
            await startTurn(path, run, entry, target, { ...(await visualPlan(entry, run, turn.mapsFor)), before: turn.before })
          } catch {
            run.state = 'waiting'
          }
        }

        // A diagram whose data the page finds problems in goes back to be
        // fixed, once: a fix that still has them is left for the user.
        const diagram = turn.diagram

        if (!working.isStopping && diagram !== undefined && diagram.error === null && diagram.problems.length > 0 && turn.step !== 'fix-diagram' && run.state === 'waiting') {
          try {
            await startTurn(path, run, entry, target, { ...NO_PLAN, step: 'fix-diagram', fixes: diagram.view === 'board' ? 'tickets' : 'spec', revise: diagramFix(diagram), before: turn.before })
          } catch {
            run.state = 'waiting'
          }
        }

        // A Build may have written anything: what it opened is read back.
        if (!working.isStopping && skill.tools === 'own') {
          await countInto(run)
        }

        if (!working.isStopping && skill.tools === 'own' && turn.reply !== null) {
          await afterBuildTurn(deps, entry, run).catch(() => undefined)
          const found = await look(entry, run.idea)

          turn.written = typeof found === 'string' ? { idea: null, error: found, isAsAccepted: false } : { idea: found, error: null, isAsAccepted: singleStatus(found) === 'uat' }
        }

        // A Round goes out at once; its Lookups run while it is answered.
        const requests = canLook && run.state === 'waiting' && turn.reply !== null && 'reply' in end && !working.isStopping && !isClosing ? lookups.requested(end.reply) : []

        if (requests.length > 0) {
          turn.lookups = requests.map(({ label, task }) => ({ id: randomUUID(), label, task, startedAt: now(), endedAt: null, error: null }))
        }

        if (!working.isStopping) {
          await save(path, run).catch(() => undefined)
        }

        requests.forEach((request, at) => {
          const lookup = turn.lookups?.[at]

          if (lookup !== undefined) {
            startLookup(path, run, entry, target, lookup, request)
          }
        })
        release()

        if (run.state === 'waiting' && (run.queued ?? []).length > 0) {
          void sendQueued(path, entry, aboutOf(run)).catch(() => undefined)
        }
      })
  }

  // Runs one Lookup of the Round `run` has open, on a branch of its
  // conversation. When it ends, its reply revises that Round if it is still
  // the one open; the conversation itself stays as it was.
  const startLookup = (path: string, run: SkillRun, entry: Entry, target: SkillTarget, lookup: Lookup, { task }: LookupRequest): void => {
    const skill = entryOf(run)
    const format = skill.reply.lookups

    if (format === undefined) {
      return
    }

    const mine = looking.get(path) ?? looking.set(path, new Map()).get(path)!
    // What it used so far, as the harness last told it.
    let used: Tokens | null = null
    const running = harnessOf(run.harness).turn(
      deps,
      {
        cwd: entry.path,
        model: run.model,
        conversation: run.conversation,
        isBranch: true,
        input: { text: format.input(task) },
        instructions: format.instructions,
        schema: format.schema,
        commands: skill.readCommands(target),
        skills: skill.readSkills,
        // The files the conversation was sent stay readable on its branch.
        readDirs: run.turns.some(turn => sentFiles(turn).length > 0) ? [filesOf(deps.dataDir, entry, aboutOf(run), run.id)] : [],
        images: [],
      },
      {
        onConversation: () => undefined,
        onStep: () => undefined,
        onTokens: tokens => {
          used = tokens
        },
      },
    )

    mine.set(lookup.id, running)

    void running.done
      .catch((error: unknown): TurnEnd => ({ error: error instanceof Error ? error.message : String(error) }))
      .then(end =>
        inOrder(path, async () => {
          // A stopping server leaves it as it is: the next one says it ended.
          if (isClosing) {
            return
          }

          const found = (await load(entry, aboutOf(run))).run
          const turn = found?.turns.find(one => one.lookups?.some(({ id }) => id === lookup.id))
          const saved = turn?.lookups?.find(({ id }) => id === lookup.id)

          mine.delete(lookup.id)

          if (found === null || turn === undefined || saved === undefined) {
            return
          }

          // Its tokens count with the Round's turn, even when it was stopped.
          if (used !== null) {
            turn.tokens = addTokens(turn.tokens ?? NO_TOKENS, used)
          }

          if (saved.endedAt !== null) {
            return save(path, found).catch(() => undefined)
          }

          const reply = 'error' in end ? end.error : format.parse(end.reply)

          saved.endedAt = now()

          if (typeof reply === 'string') {
            saved.error = 'error' in end ? reply : `The Lookup's reply can't be used: ${reply}.`
          } else if (found.state !== 'waiting' || found.turns.at(-1) !== turn) {
            saved.error = 'The Round had moved on when it ended.'
          } else {
            const changes = revise(turn, reply)

            if (changes !== null) {
              saved.changes = changes
            }
          }

          await save(path, found).catch(() => undefined)
        }),
      )
      .catch(() => undefined)
  }

  // Starts again a Lookup a stopped server left running. Until its program
  // is there, `resuming` keeps a second read from starting it too.
  const resumeLookup = (path: string, run: SkillRun, entry: Entry, lookup: Lookup, task: string): void => {
    resuming.add(lookup.id)
    void targetOf(entry, aboutOf(run))
      .then(target => startLookup(path, run, entry, target, lookup, { label: lookup.label, task }))
      .catch(() => undefined)
      .finally(() => resuming.delete(lookup.id))
  }

  // Ends the Lookups of `run` that are running, and says so in it.
  const stopLookups = async (path: string, run: SkillRun): Promise<void> => {
    const mine = looking.get(path)

    run.turns.forEach(turn =>
      turn.lookups?.forEach(one => {
        if (one.endedAt === null) {
          one.endedAt = now()
          one.error = 'Stopped.'
        }
      }),
    )
    await Promise.allSettled([...(mine?.values() ?? [])].map(running => running.stop()))
  }

  // Whether the harness can take a turn now, as its status tells it. A turn
  // that would be billed to an API key, or may be, waits for the user's yes,
  // which holds for the rest of the run. Asked before every turn, since a
  // key can appear between them.
  const readiness = async (harness: Harness, isBillingAccepted: boolean): Promise<StartProblem | null> => {
    const status = await harness.status(deps)

    if (status.state === 'not-installed') {
      return { reason: 'not-ready', error: `There is no ${status.name} program on this machine's PATH. Settings says what to do.` }
    }

    if (status.state === 'signed-out') {
      return { reason: 'not-ready', error: `${status.name} isn't signed in. Run ${status.loginCommand} in a terminal, then try again.` }
    }

    if (!isBillingAccepted && status.billing === 'api-key') {
      return { reason: 'billing', error: `${status.name} has an API key, so this run would be billed to it and not to your subscription.` }
    }

    if (!isBillingAccepted && status.state === 'unknown') {
      return { reason: 'billing', error: `${status.name} didn't say how it is signed in, so this run may be billed to an API key.` }
    }

    return null
  }

  // The harness the settings name, or else the one installed. With both
  // installed and none named, the user picks one in Settings. A run keeps
  // the harness it started with, whatever the settings say later.
  const chosenHarness = async (named: HarnessId | null): Promise<Harness | StartProblem> => {
    if (named !== null) {
      return harnessOf(named)
    }

    const statuses = await harnessStatuses(deps)
    const installed = statuses.filter(status => status.state !== 'not-installed')

    if (installed.length === 1 && installed[0] !== undefined) {
      return harnessOf(installed[0].id)
    }

    return installed.length === 0
      ? { reason: 'not-ready', error: `${noneOf(statuses.map(status => status.name))} is on this machine's PATH. Settings says what to do.` }
      : { reason: 'not-ready', error: `${installed.map(status => status.name).join(' and ')} are both installed. Choose the one Skill runs use in Settings.` }
  }

  // The same for a run's next turn. Once it is ready, the user's yes is kept
  // with the run.
  const isReadyFor = async (run: SkillRun, isBillingAccepted: boolean): Promise<StartProblem | null> => {
    const isAccepted = run.isBillingAccepted || isBillingAccepted
    const problem = await readiness(harnessOf(run.harness), isAccepted)

    if (problem === null) {
      run.isBillingAccepted = isAccepted
    }

    return problem
  }

  // Write the spec: the next turn of the grooming conversation runs
  // /to-spec-idea, which drafts the spec and publishes nothing.
  // Starting it approves every prototype page not rejected: they are kept
  // on their branch first, so the spec can link them.
  // With Include architecture visuals on, it runs /to-spec-idea-visual.
  // With no current Architecture Model, a map-architecture step runs first.
  const spec = (entry: Entry, idea: number, request: StepRequest) =>
    stepTurn(entry, idea, request, async run =>
      request.isVisual === true
        ? (await needsMapping(entry, run))
          ? mappingPlan('spec')
          : visualPlan(entry, run, 'spec')
        : { ...NO_PLAN, step: 'spec' as TurnStep, kept: await keepPrototypes(entry, run) },
    )

  // What a stage step's turn answers: nothing, and it writes nothing.
  const NO_PLAN = { answers: null, aside: null, isOutdated: false, change: null, writeCommands: [] }

  // The turn that maps the architecture before the visual `step`.
  const mappingPlan = (step: MappedStep): Omit<Plan, 'before'> => ({ ...NO_PLAN, step: 'map-architecture', mapsFor: step })

  // The visual spec or tickets step. The spec keeps the prototypes first.
  const visualPlan = async (entry: Entry, run: SkillRun, step: MappedStep): Promise<Omit<Plan, 'before'>> =>
    step === 'spec' ? { ...NO_PLAN, step, kept: await keepPrototypes(entry, run), isVisual: true } : { ...NO_PLAN, step, isVisual: true }

  // Prototype: the next turn of the grooming conversation runs /prototype,
  // whose pages come in its reply for the server to write. It writes nothing.
  const prototype = (entry: Entry, idea: number, request: StepRequest) =>
    stepTurn(entry, idea, request, async () => ({ answers: null, aside: null, isOutdated: false, change: null, writeCommands: [], step: 'prototype' as TurnStep }))

  // Commits a groom run's prototype pages not rejected to their branch, and
  // pushes it. The groom worktree's branch, index and files are left as they
  // are: the commit is made with an index of its own, on the branch's tip,
  // or on the worktree's HEAD for a new branch. Null when there is none to keep.
  const keepPrototypes = async (entry: Entry, run: SkillRun): Promise<PrototypesKept | null> => {
    const all = prototypesOf(run).filter(page => page.at !== null)
    const kept = all.filter(page => !page.isRejected)
    const { idea } = run

    if (kept.length === 0 || idea === null) {
      return null
    }

    const branch = prototypeBranch(idea)
    const { repo } = await targetOf(entry, idea)
    const pages = kept.map(({ name, title, path }) => ({ name, title, url: `https://github.com/${repo}/blob/${branch}/${path}` }))
    const told = (error: string): PrototypesKept => ({ branch, pages, commit: null, error })
    const place = await worktree(entry, run)

    if (place === null || typeof place === 'string') {
      return told(place ?? 'this run has no worktree')
    }

    const index = join(folderOf(deps.dataDir, entry), `idea-${run.idea}-prototypes.index`)
    const env = { ...deps.env, GIT_INDEX_FILE: index }
    const git = async (argv: string[], withIndex = false) => {
      const ran = await deps.run(['git', ...argv], { cwd: place.path, ...(withIndex ? { env } : {}) }).catch((error: unknown) => ({ code: 1, stdout: '', stderr: String(error) }))

      return { ...ran, out: ran.stdout.trim(), said: ran.stderr.trim() || ran.stdout.trim() || `git ${argv[0] ?? ''} failed` }
    }
    const ref = `refs/heads/${branch}`

    try {
      const tip = await git(['rev-parse', '--verify', '--quiet', ref])
      const isThere = tip.code === 0 && tip.out !== ''
      const head = isThere ? tip : await git(['rev-parse', 'HEAD'])

      if (head.code !== 0 || head.out === '') {
        return told(`the worktree couldn't be read (${head.said})`)
      }

      const parent = head.out
      const rejected = all.filter(page => page.isRejected).map(page => page.path)
      const steps = [
        ['read-tree', parent],
        ['add', '-f', '--', ...kept.map(page => page.path)],
        ...(rejected.length === 0 ? [] : [['rm', '--cached', '--quiet', '--ignore-unmatch', '--', ...rejected]]),
      ]

      for (const argv of steps) {
        const done = await git(argv, true)

        if (done.code !== 0) {
          return told(`the prototypes couldn't be committed (${done.said})`)
        }
      }

      const tree = await git(['write-tree'], true)

      if (tree.code !== 0 || tree.out === '') {
        return told(`the prototypes couldn't be committed (${tree.said})`)
      }

      const before = isThere ? await git(['rev-parse', `${parent}^{tree}`]) : null
      let commit = parent

      if (before?.out !== tree.out) {
        const made = await git(['commit-tree', tree.out, '-p', parent, '-m', `Prototypes from grooming #${run.idea}\n\nKept for the spec, never merged.`])

        if (made.code !== 0 || made.out === '') {
          return told(`the prototypes couldn't be committed (${made.said})`)
        }

        const moved = await git(['update-ref', ref, made.out])

        if (moved.code !== 0) {
          return told(`${branch} couldn't be moved (${moved.said})`)
        }

        commit = made.out
      }

      const pushed = await git(['push', 'origin', `${ref}:${ref}`])

      return pushed.code === 0 ? { branch, pages, commit, error: null } : { ...told(`${branch} couldn't be pushed (${pushed.said})`), commit }
    } finally {
      await deps.files.remove(index).catch(() => undefined)
    }
  }

  // A prototype page of the Idea's groom run, read from its worktree; null
  // when the name is no page of the run, or its file isn't there.
  const prototypePage = async (entry: Entry, idea: number, name: string): Promise<string | null> => {
    const found = await load(entry, idea)
    const groom = found.run === null ? null : ([...found.earlier, found.run].findLast(one => one.skill === 'groom') ?? null)
    const page = groom === null ? undefined : prototypesOf(groom).find(one => one.name === name && one.at !== null)

    if (groom === null || page === undefined) {
      return null
    }

    const branch = entryOf(groom).branch?.(idea) ?? null

    return branch === null ? null : deps.files.read(join(worktreeOf(deps.dataDir, entry, branch), page.path)).catch(() => null)
  }

  // A diagram page of the Idea's groom run, read from its worktree; null
  // when the run wrote no page of that view, or its file isn't there.
  const diagramPage = async (entry: Entry, idea: number, view: DiagramView): Promise<string | null> => {
    const found = await load(entry, idea)
    const groom = found.run === null ? null : ([...found.earlier, found.run].findLast(one => one.skill === 'groom') ?? null)
    const branch = groom === null || diagramOf(groom, view) === null ? null : (entryOf(groom).branch?.(idea) ?? null)

    return branch === null ? null : deps.files.read(join(worktreeOf(deps.dataDir, entry, branch), diagramPath(idea, view))).catch(() => null)
  }

  // Approve on a spec draft: one turn may publish exactly the draft the user
  // saw, its body from a file the server writes, move the Idea to has-spec
  // and link it. `stale` when there is no draft, or it was published.
  const createSpec = (entry: Entry, idea: number, request: StepRequest) =>
    stepTurn(entry, idea, request, async (run, found) => {
      const draft = specOf(run)
      const isPublished = draft !== null && run.turns.slice(draft.at + 1).some(turn => turn.step === 'create-spec' && turn.error === null && turn.reply !== null)

      if (draft === null || isPublished) {
        return 'stale'
      }

      const file = join(folderOf(deps.dataDir, entry), `idea-${idea}-spec.md`).replaceAll('\\', '/')

      await deps.files.write(file, draft.spec.body)

      const change: StatusChange = { kind: 'idea-status', idea, from: singleStatus(found), to: 'has-spec' }

      return {
        answers: null,
        aside: null,
        isOutdated: false,
        change,
        writeCommands: specCommands(draft.spec, file, change, found, await ideaLabels(deps, entry)),
        step: 'create-spec' as TurnStep,
      }
    })

  // The pull request of a groom run's accepted glossary and ADR edits, from
  // its worktree on its branch: committed, pushed, opened, and merged when
  // nothing stands in the way. Never forced: failing or running checks and
  // a conflict stop it before the merge, and whatever GitHub refuses is told
  // as it said it. `was` is the landing tried before, whose pull request is
  // tried again. Null when no edit was written.
  const landDocs = async (entry: Entry, run: SkillRun, was: DocsLanding | null): Promise<DocsLanding | null> => {
    // The Architecture Model a mapping turn wrote lands with them.
    const files = was?.files ?? [
      ...new Set(run.turns.flatMap(turn => [...(turn.edits ?? []).filter(edit => edit.error === null).map(edit => edit.path), ...(turn.mapped?.problems.length === 0 ? [turn.mapped.path] : [])])),
    ]

    if (files.length === 0) {
      return null
    }

    const branch = branchOf(run)
    const place = await worktree(entry, run)
    let pr = was?.pr ?? null
    const told = (error: string): DocsLanding => ({ files, pr, isMerged: false, error })

    if (branch === null || place === null || typeof place === 'string') {
      return told(typeof place === 'string' ? place : 'this run has no worktree')
    }

    const at = async (argv: string[]) => {
      const ran = await deps.run(argv, { cwd: place.path }).catch((error: unknown) => ({ code: 1, stdout: '', stderr: String(error) }))

      return { ...ran, said: ran.stderr.trim() || ran.stdout.trim() || `${argv.slice(0, 3).join(' ')} failed` }
    }

    if (pr === null) {
      const status = await at(['git', 'status', '--porcelain', '--', ...files])

      if (status.code !== 0) {
        return told(`the worktree couldn't be read (${status.said})`)
      }

      if (status.stdout.trim() !== '') {
        const added = await at(['git', 'add', '--', ...files])
        const committed = added.code === 0 ? await at(['git', 'commit', '-m', `Glossary and ADR edits from grooming #${run.idea}`]) : added

        if (committed.code !== 0) {
          return told(`the edits couldn't be committed (${committed.said})`)
        }
      }

      const pushed = await at(['git', 'push', '-u', 'origin', branch])

      if (pushed.code !== 0) {
        return told(`${branch} couldn't be pushed (${pushed.said})`)
      }

      const created = await at([
        'gh', 'pr', 'create', '--head', branch,
        '--title', `Glossary and ADR edits from grooming #${run.idea}`,
        '--body', `The glossary and ADR edits accepted while grooming #${run.idea}, one by one, in the dev-skills UI.`,
      ])
      const url = created.stdout.trim().split(/\s+/).find(word => /\/pull\/\d+$/.test(word)) ?? null

      if (created.code !== 0 || url === null) {
        return told(`the pull request couldn't be opened (${created.said})`)
      }

      pr = { number: Number(url.split('/').at(-1)), url }
    }

    const viewed = await at(['gh', 'pr', 'view', String(pr.number), '--json', 'state,mergeable,statusCheckRollup'])
    let state: { state?: unknown; mergeable?: unknown; statusCheckRollup?: unknown }

    try {
      state = viewed.code === 0 ? (JSON.parse(viewed.stdout) as typeof state) : {}
    } catch {
      state = {}
    }

    if (viewed.code !== 0) {
      return told(`the pull request couldn't be read (${viewed.said})`)
    }

    if (state.state === 'MERGED') {
      return { files, pr, isMerged: true, error: null }
    }

    const checks = Array.isArray(state.statusCheckRollup) ? (state.statusCheckRollup as Record<string, unknown>[]) : []
    const isFailing = checks.some(check => ['FAILURE', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'ERROR'].includes(String(check.conclusion ?? check.state ?? '')))
    const isRunning = checks.some(check => (check.status !== undefined && check.status !== 'COMPLETED') || check.state === 'PENDING' || check.state === 'EXPECTED')

    if (isFailing) {
      return told('its checks failed')
    }

    if (state.mergeable === 'CONFLICTING') {
      return told(`it has a conflict with the base branch`)
    }

    if (isRunning) {
      return told('its checks are still running')
    }

    const merged = await at(['gh', 'pr', 'merge', String(pr.number), '--merge'])

    return merged.code === 0 ? { files, pr, isMerged: true, error: null } : told(merged.said)
  }

  // Retry merge: the pull request of a published spec's glossary and ADR
  // edits, tried again. No agent turn: the spec stays published once.
  // `stale` when there is none that failed to merge, or the run is working.
  const mergeDocs = (entry: Entry, idea: number, { id, round }: { id: string; round: number }): Promise<SkillRun | null | 'stale'> => {
    const path = pathOf(deps.dataDir, entry, idea)

    return inOrder(path, async () => {
      const run = await find(entry, idea, id)

      if (run === null) {
        return null
      }

      const turn = run.turns.findLast(one => (one.step === 'create-spec' || one.step === 'create-tickets') && one.docs != null)

      if (run.state === 'working' || round !== run.turns.length || turn?.docs == null || turn.docs.isMerged) {
        return 'stale'
      }

      turn.docs = await landDocs(entry, run, turn.docs)
      await save(path, run)

      return run
    })
  }

  // Ends an unfinished run, and its program with everything it started. When
  // that turn could write, the Idea is read to tell what was written.
  const end = async (path: string, entry: Entry, run: SkillRun, state: RunState): Promise<void> => {
    const working = live.get(path)
    const turn = run.turns.at(-1)

    if (working !== undefined) {
      working.isStopping = true
      await working.turn?.stop()
    }

    await stopLookups(path, run)

    if (turn !== undefined && turn.change !== null && turn.written === null) {
      turn.written = writtenOf(turn.change, await look(entry, run.idea))
    }

    // Setup writes stopped partway: what the turn ran so far, and the repo
    // worked out again.
    if (turn !== undefined && turn.setupWrites !== undefined && turn.endedAt === null) {
      turn.setupWrites = afterTurn(turn.setupWrites, turn.steps)
      await reidentify(deps, entry)
    }

    run.state = state
    run.endedAt = now()

    if (turn !== undefined) {
      turn.endedAt ??= run.endedAt
    }

    if (live.get(path) === working) {
      live.delete(path)
    }
  }

  // A run that goes on from the Idea's latest joins its chain, and ends it
  // first when it is unfinished. Any other start gets the unfinished run
  // back, or else starts a new chain.
  // A project-level run has no chain: a start while the project's run of the
  // entry is unfinished is refused, and one after it has ended replaces it.
  const begin = async (path: string, entry: Entry, { skill, idea, isBillingAccepted }: StartRequest): Promise<SkillRun | StartProblem> => {
    const about: RunAbout = idea ?? { project: skill }
    const known = await load(entry, about)
    const latest = known.run
    const isGoingOn = idea !== null && latest !== null && (skills[skill]?.follows.includes(latest.skill) ?? false)

    if (idea === null && latest !== null && !isEnded(latest)) {
      return { reason: 'unfinished', error: `The project's ${skill} run is already going on, and there is one at a time. Go on with it, or stop it before starting another.` }
    }

    if (latest !== null && !isEnded(latest) && !isGoingOn) {
      return latest
    }

    const { effective } = await readSettings(deps, entry.path)

    if (!effective.enabled) {
      return { reason: 'off', error: 'Skill runs are off. Turn them on in Settings.' }
    }

    const harness = await chosenHarness(effective.harness)

    if ('reason' in harness) {
      return harness
    }

    const wanted = skills[skill]

    if (wanted?.harnesses !== undefined && !wanted.harnesses.includes(harness.id)) {
      return {
        reason: 'not-ready',
        error: `Build can't run on ${harness.id === 'codex' ? 'Codex' : harness.id} yet: its shell can't run there under the same guard. Choose Claude for Skill runs in Settings.`,
      }
    }

    const unready = await readiness(harness, isBillingAccepted)

    if (unready !== null) {
      return unready
    }

    const found = idea === null ? null : await loadIdea(deps, entry, idea)

    if (idea !== null && found === null) {
      return { reason: 'idea', error: `#${idea} isn't an Idea.` }
    }

    if (found?.isMergedAway === true) {
      return { reason: 'idea', error: `#${idea} was merged into another Idea, so it has no status to check.` }
    }

    const run: SkillRun = {
      id: randomUUID(),
      skill,
      idea,
      harness: harness.id,
      model: effective.models[harness.id],
      isBillingAccepted,
      conversation: null,
      state: 'working',
      startedAt: now(),
      endedAt: null,
      turns: [],
    }

    const place = await worktree(entry, run)

    if (typeof place === 'string') {
      return { reason: 'not-ready', error: `Nothing was started: ${place}.` }
    }

    // A Build keeps where it works and what its lines count against.
    if (wanted?.tools === 'own' && place !== null) {
      run.worktree = await buildWorktree(deps, entry, place.path, branchOf(run) ?? '')
      run.pr = null
    }

    if (latest !== null && isGoingOn && !isEnded(latest)) {
      await end(path, entry, latest, 'finished')
    }

    const target = await targetOf(entry, about)

    chains.set(path, latest !== null && isGoingOn ? [...known.earlier, latest] : [])
    await startTurn(path, run, entry, target, await startPlan(entry, run, target, found === null ? NO_IDEA : stateOf(found)))

    return run
  }

  // The Idea's unfinished run, or a new one. Two starts at once get the same.
  // For a project-level entry, a new one or `unfinished`.
  const start = (entry: Entry, request: StartRequest): Promise<SkillRun | StartProblem> => {
    const path = pathOf(deps.dataDir, entry, request.idea ?? { project: request.skill })

    return inOrder(path, () => begin(path, entry, request))
  }

  // The run, when `id` is still the Idea's latest.
  const find = async (entry: Entry, about: RunAbout, id: string): Promise<SkillRun | null> => {
    const run = await read(entry, about)

    return run?.id === id ? run : null
  }

  // The turn whose Round `id` and `round` name, when it is the one waiting
  // and `answers` fit its questions. `stale` when that Round is no longer the
  // one waiting, and `incomplete` when an answer is not one it can take.
  const findRound = async (entry: Entry, about: RunAbout, { id, round, answers }: DraftRequest, extra: readonly Attachment[] = []): Promise<{ run: SkillRun; asked: RunTurn } | null | 'stale' | 'incomplete'> => {
    const run = await find(entry, about, id)
    const asked = run?.turns.at(-1)

    if (run === null || asked === undefined) {
      return null
    }

    if (run.state !== 'waiting' || round !== run.turns.length) {
      return 'stale'
    }

    return isFor(asked.reply?.questions ?? [], answers) && (await areStored(entry, run, [...answers.flatMap(one => (one !== null && 'attachments' in one ? (one.attachments ?? []) : [])), ...extra]))
      ? { run, asked }
      : 'incomplete'
  }

  // Whether every file named was attached to this run.
  const areStored = async (entry: Entry, run: SkillRun, files: readonly Attachment[]): Promise<boolean> => {
    const folder = filesOf(deps.dataDir, entry, aboutOf(run), run.id)
    const found = await Promise.all(files.map(file => deps.files.exists(join(folder, file.id))))

    return found.every(Boolean)
  }

  // Keeps a file the user attached to the Idea's run that is going on, in
  // that run's folder. Why not, when it can't be: a type a run can't read, or
  // too big (`problem`), or the run is gone (null) or has ended ('stale').
  const attach = (entry: Entry, about: RunAbout, id: string, name: string, bytes: Buffer): Promise<Attachment | { problem: string; isTooBig: boolean } | null | 'stale'> => {
    const path = pathOf(deps.dataDir, entry, about)

    return inOrder(path, async () => {
      const run = RUN_ID.test(id) ? await find(entry, about, id) : null
      const problem = attachmentProblem(name, bytes.length)
      const type = attachmentType(name)

      if (run === null) {
        return null
      }

      if (isEnded(run)) {
        return 'stale'
      }

      if (problem !== null || type === null) {
        return { problem: problem ?? '', isTooBig: type !== null }
      }

      const extension = /\.([A-Za-z0-9]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
      const file: Attachment = { id: `${randomBytes(8).toString('hex')}.${extension}`, name, type, size: bytes.length }

      await deps.files.writeBytes(join(filesOf(deps.dataDir, entry, about, run.id), file.id), bytes)

      return file
    })
  }

  // A file attached to the Idea's latest run, or to a run it went on from.
  const attachment = async (entry: Entry, about: RunAbout, id: string, file: string): Promise<{ body: Buffer; type: string } | null> => {
    const found = await load(entry, about)
    const runs = found.run === null ? [] : [found.run, ...found.earlier]
    const type = ATTACHMENT_ID.test(file) ? attachmentType(file) : null

    if (type === null || !RUN_ID.test(id) || !runs.some(one => one.id === id)) {
      return null
    }

    try {
      return { body: await deps.files.readBytes(join(filesOf(deps.dataDir, entry, about, id), file)), type }
    } catch {
      return null
    }
  }

  // Starts the next turn with the user's answers. An accepted change is
  // unlocked for that turn alone, and only when the Idea is still as it was
  // when the change was proposed; otherwise the turn reads and proposes anew.
  const answer = (entry: Entry, about: RunAbout, request: AnswerRequest): Promise<SkillRun | StartProblem | null | 'stale' | 'incomplete'> => {
    const path = pathOf(deps.dataDir, entry, about)

    return inOrder(path, async () => {
      const found = await findRound(entry, about, request)

      if (found === null || typeof found === 'string') {
        return found
      }

      const { run, asked } = found
      const { answers } = request
      const questions = asked.reply?.questions ?? []
      const running = (asked.lookups ?? []).filter(one => one.endedAt === null).length

      // The Round may still change, so nothing is sent yet.
      if (running > 0) {
        return {
          reason: 'lookups',
          error: `${running} Lookup${running === 1 ? ' is' : 's are'} still running, so the Round may change. Submit once ${running === 1 ? 'it ends' : 'they end'}.`,
        }
      }

      if (!(await readSettings(deps, entry.path)).effective.enabled) {
        return { reason: 'off', error: 'Skill runs are off. Turn them on in Settings.' }
      }

      const before = await look(entry, ideaOf(about))

      if (typeof before === 'string') {
        return { reason: 'idea', error: `Nothing was sent: ${before}.` }
      }

      const accepted = questions.map(question => question.change).find((change, index): change is StatusChange => isStatusChange(change) && answers[index]?.kind === 'accepted') ?? null
      const isOutdated = accepted !== null && !isSameIdea(asked.before, before)
      const change = isOutdated ? null : accepted
      const writeCommands = change === null ? [] : entryOf(run).writeCommands(change, before, await ideaLabels(deps, entry))
      const unready = await isReadyFor(run, request.isBillingAccepted)

      if (unready !== null) {
        return unready
      }

      // The turn will start, so what the user accepted is written now.
      const edits = await writeEdits(entry, run, questions, answers)

      await startTurn(path, run, entry, await targetOf(entry, about), { answers, aside: null, before, isOutdated, change, edits, writeCommands })

      return run
    })
  }

  // Keeps the answers given so far with their Round. It starts nothing.
  const draft = (entry: Entry, about: RunAbout, request: DraftRequest): Promise<SkillRun | null | 'stale' | 'incomplete'> => {
    const path = pathOf(deps.dataDir, entry, about)

    return inOrder(path, async () => {
      const found = await findRound(entry, about, request)

      if (found === null || typeof found === 'string') {
        return found
      }

      found.asked.drafts = request.answers
      await save(path, found.run)

      return found.run
    })
  }

  // Sends the oldest of what the user said while the last turn worked, now
  // that it has ended with a Round open. When it can't be sent yet, it waits
  // for the user's next message, which sends it first.
  const sendQueued = (path: string, entry: Entry, about: RunAbout): Promise<void> =>
    inOrder(path, async () => {
      const run = await read(entry, about)
      const [first, ...rest] = run?.queued ?? []

      if (run === null || first === undefined || run.state !== 'waiting' || !(await readSettings(deps, entry.path)).effective.enabled) {
        return
      }

      const before = await look(entry, ideaOf(about))

      if (typeof before === 'string' || (await isReadyFor(run, false)) !== null) {
        return
      }

      run.queued = rest
      await startTurn(path, run, entry, await targetOf(entry, about), { answers: null, aside: withFiles({ text: first.text, round: run.turns.length }, first.attachments ?? []), before, isOutdated: false, change: null, writeCommands: [] })
    })

  // Starts a turn that can only read, with what the user says instead of
  // finishing the Round, which stays open with the answers given so far.
  // Said while a turn works, it waits in the run's queue until the turn
  // ends; what waits there is sent before it.
  const reply = (entry: Entry, about: RunAbout, request: AsideRequest): Promise<SkillRun | StartProblem | null | 'stale' | 'incomplete'> => {
    const path = pathOf(deps.dataDir, entry, about)

    return inOrder(path, async () => {
      const working = await find(entry, about, request.id)

      if (working?.state === 'working' && request.round === working.turns.length) {
        // No Round is open, so there are no drafts to keep.
        if (request.answers.length > 0) {
          return 'incomplete'
        }

        if (!(await areStored(entry, working, request.attachments))) {
          return 'incomplete'
        }

        working.queued = [...(working.queued ?? []), withFiles({ text: request.text, round: request.round }, request.attachments)]
        await save(path, working)

        return working
      }

      const found = await findRound(entry, about, request, request.attachments)

      if (found === null || typeof found === 'string') {
        return found
      }

      const { run, asked } = found

      if (!(await readSettings(deps, entry.path)).effective.enabled) {
        return { reason: 'off', error: 'Skill runs are off. Turn them on in Settings.' }
      }

      const before = await look(entry, ideaOf(about))

      if (typeof before === 'string') {
        return { reason: 'idea', error: `Nothing was sent: ${before}.` }
      }

      const target = await targetOf(entry, about)
      const unready = await isReadyFor(run, request.isBillingAccepted)

      if (unready !== null) {
        return unready
      }

      const [first = request, ...rest] = [...(run.queued ?? []), withFiles({ text: request.text, round: request.round }, request.attachments)]

      asked.drafts = request.answers
      run.queued = rest
      await startTurn(path, run, entry, target, { answers: null, aside: withFiles({ text: first.text, round: request.round }, first.attachments ?? []), before, isOutdated: false, change: null, edits: [], writeCommands: [] })

      return run
    })
  }

  // Goes on with a run whose last turn was cut off or failed, in the same
  // conversation. A turn that could only read runs again. One that could write
  // never does: when its change isn't there, its proposal is asked again and
  // needs a new click, or, when the Idea has changed since, a new proposal.
  // `stale` when that turn is no longer the last, or didn't end that way.
  const retry = (entry: Entry, about: RunAbout, { id, round, isBillingAccepted }: RetryRequest): Promise<SkillRun | StartProblem | null | 'stale'> => {
    const path = pathOf(deps.dataDir, entry, about)

    return inOrder(path, async () => {
      const run = await find(entry, about, id)
      const turn = run?.turns.at(-1)

      if (run === null || turn === undefined) {
        return null
      }

      if ((run.state !== 'interrupted' && run.state !== 'failed') || round !== run.turns.length) {
        return 'stale'
      }

      if (!(await readSettings(deps, entry.path)).effective.enabled) {
        return { reason: 'off', error: 'Skill runs are off. Turn them on in Settings.' }
      }

      const before = await look(entry, ideaOf(about))

      if (typeof before === 'string') {
        return { reason: 'idea', error: `Nothing was started: ${before}.` }
      }

      const { answers, change } = turn
      const isSame = isSameIdea(turn.before, before)

      if (change !== null) {
        turn.written = writtenOf(change, before)
      }

      turn.endedAt ??= now()

      // A first turn starts again as a first turn: the click on Retry is the
      // same yes as the one that started the run, to the Idea as it is now.
      if (answers === null && turn.aside === null && turn.step === undefined) {
        const unready = await isReadyFor(run, isBillingAccepted)

        if (unready !== null) {
          return unready
        }

        const target = await targetOf(entry, about)

        await startTurn(path, run, entry, target, await startPlan(entry, run, target, before))

        return run
      }

      const isDone = turn.written?.isAsAccepted === true

      // An approved board or spec is never published twice: it is shown again.
      const isPublishing = turn.step === 'create-tickets' || turn.step === 'create-spec'

      if (change !== null && (isDone || isSame || isPublishing)) {
        const asked = isDone ? turn.reply : (run.turns.at(-2)?.reply ?? null)

        turn.error = null
        turn.reply = asked
        // The answers given before, but for the yes to the change, which
        // needs a new click.
        turn.drafts = (asked?.questions ?? []).map((question, at) => {
          const given = turn.answers?.[at] ?? null

          return question.change !== null && given?.kind === 'accepted' ? null : given
        })
        // A published spec leaves the grooming to go on.
        const isFinished = isDone && turn.step !== 'create-spec'

        run.state = isFinished ? 'finished' : 'waiting'
        run.endedAt = isFinished ? now() : null
        await save(path, run)

        return run
      }

      const unready = await isReadyFor(run, isBillingAccepted)

      if (unready !== null) {
        return unready
      }

      // Edits written before the turn stay written: the retry only tells of them.
      await startTurn(path, run, entry, await targetOf(entry, about), {
        answers,
        aside: change === null ? turn.aside : null,
        before,
        isOutdated: change !== null || turn.isOutdated,
        change: null,
        edits: turn.edits ?? [],
        writeCommands: [],
        ...(change === null && turn.step !== undefined ? { step: turn.step } : {}),
        ...(change === null && turn.revise !== undefined ? { revise: turn.revise } : {}),
        ...(change === null && turn.isVisual === true ? { isVisual: true } : {}),
        ...(change === null && turn.mapsFor !== undefined ? { mapsFor: turn.mapsFor } : {}),
        ...(change === null && turn.fixes !== undefined ? { fixes: turn.fixes } : {}),
      })

      return run
    })
  }

  // The groom run waiting at the Round `id` and `round` name, with no
  // question open: at its shared understanding, or at a board. `stale` when
  // it is not.
  const findStage = async (entry: Entry, idea: number, { id, round }: StepRequest): Promise<SkillRun | null | 'stale'> => {
    const found = await findRound(entry, idea, { id, round, answers: [] })

    return found === null || typeof found === 'string' ? (found === 'incomplete' ? 'stale' : found) : found.run.skill === 'groom' ? found.run : 'stale'
  }

  // Starts a turn that runs one stage step, once the harness is ready.
  const stepTurn = async (
    entry: Entry,
    idea: number,
    request: StepRequest,
    plan: (run: SkillRun, before: FoundIdea) => Promise<Omit<Plan, 'before'> | StartProblem | 'stale'>,
    findRun = findStage,
  ) => {
    const path = pathOf(deps.dataDir, entry, idea)

    return inOrder(path, async (): Promise<SkillRun | StartProblem | null | 'stale'> => {
      const run = await findRun(entry, idea, request)

      if (run === null || run === 'stale') {
        return run
      }

      if (!(await readSettings(deps, entry.path)).effective.enabled) {
        return { reason: 'off', error: 'Skill runs are off. Turn them on in Settings.' }
      }

      let found: FoundIdea | null

      try {
        found = await loadIdea(deps, entry, idea)
      } catch (error) {
        return { reason: 'idea', error: `Nothing was sent: #${idea} couldn't be read (${error instanceof Error ? error.message : String(error)}).` }
      }

      if (found === null || found.isMergedAway) {
        return { reason: 'idea', error: `Nothing was sent: #${idea} isn't an Idea any more.` }
      }

      const planned = await plan(run, found)

      if (planned === 'stale' || 'reason' in planned) {
        return planned
      }

      const unready = await isReadyFor(run, request.isBillingAccepted)

      if (unready !== null) {
        return unready
      }

      await startTurn(path, run, entry, await targetOf(entry, idea), { ...planned, before: stateOf(found) })

      return run
    })
  }

  // Break into tickets: the next turn of the grooming conversation runs
  // /to-tickets-idea, which proposes a board and writes nothing. After a
  // spec it runs the visual variant when the spec did; with no spec, when
  // Include architecture visuals was on. A visual one maps the architecture
  // first when there is no current Architecture Model.
  const tickets = (entry: Entry, idea: number, request: StepRequest) =>
    stepTurn(entry, idea, request, async run => {
      const specTurn = run.turns.findLast(turn => turn.step === 'spec')
      const isVisual = specTurn === undefined ? request.isVisual === true : specTurn.isVisual === true

      return !isVisual ? { ...NO_PLAN, step: 'tickets' as TurnStep } : (await needsMapping(entry, run)) ? mappingPlan('tickets') : visualPlan(entry, run, 'tickets')
    })

  // Approve on a board: one turn may publish exactly the tickets the user
  // saw, each body from a file the server writes, move the Idea to
  // has-tickets and link them. `stale` when there is no board to approve.
  const createTickets = (entry: Entry, idea: number, request: StepRequest) =>
    stepTurn(entry, idea, request, async (run, found) => {
      const board = boardOf(run)

      if (board === null) {
        return 'stale'
      }

      const folder = join(folderOf(deps.dataDir, entry), `idea-${idea}-tickets`)
      const fileOf = (ticket: { key: string }) => join(folder, `${ticket.key}.md`).replaceAll('\\', '/')

      for (const ticket of board.tickets) {
        await deps.files.write(fileOf(ticket), ticket.body)
      }

      const change: StatusChange = { kind: 'idea-status', idea, from: singleStatus(found), to: 'has-tickets' }

      return {
        answers: null,
        aside: null,
        isOutdated: false,
        change,
        writeCommands: ticketCommands(board.tickets, fileOf, change, found, await ideaLabels(deps, entry)),
        step: 'create-tickets' as TurnStep,
      }
    })

  // Approve on a setup draft (#97): the server writes exactly the drafted
  // files in the project's own folder, uncommitted, and one turn may run
  // exactly the drafted commands and no other that writes. `stale` when the
  // Round named has no draft that waits, or it was approved already.
  const approveSetup = (entry: Entry, about: RunAbout, request: StepRequest): Promise<SkillRun | StartProblem | null | 'stale'> => {
    const path = pathOf(deps.dataDir, entry, about)

    return inOrder(path, async () => {
      const found = await findRound(entry, about, { id: request.id, round: request.round, answers: [] })

      if (found === null || typeof found === 'string') {
        return found === 'incomplete' ? 'stale' : found
      }

      const { run } = found
      const shown = setupDraftOf(run)

      if (run.idea !== null || shown === null || shown.isApproved || setupDraftProblem(shown.draft) !== null) {
        return 'stale'
      }

      if (!(await readSettings(deps, entry.path)).effective.enabled) {
        return { reason: 'off', error: 'Skill runs are off. Turn them on in Settings.' }
      }

      const unready = await isReadyFor(run, request.isBillingAccepted)

      if (unready !== null) {
        return unready
      }

      const changed = await changedSinceDraft(deps, entry, shown.draft)

      if (changed !== null) {
        return { reason: 'changed', error: `${changed} has changed since the draft was shown, so nothing was written. Ask in the Side chat for a revised draft.` }
      }

      const setupWrites = await writeDraft(deps, entry, shown.draft)

      await startTurn(path, run, entry, await targetOf(entry, about), {
        answers: null,
        aside: null,
        before: NO_IDEA,
        isOutdated: false,
        change: null,
        edits: [],
        writeCommands: shown.draft.commands.map(argv => argv.map(literal)),
        step: SETUP_WRITES,
        setupWrites,
      })

      return run
    })
  }

  // Ends an unfinished run, and its program with everything it started. When
  // that turn could write, the Idea is read to tell what was written. An
  // ended run stays as it is.
  const stop = (entry: Entry, about: RunAbout, id: string): Promise<SkillRun | null> => {
    const path = pathOf(deps.dataDir, entry, about)

    return inOrder(path, async () => {
      const run = await find(entry, about, id)

      if (run === null || isEnded(run)) {
        return run
      }

      await end(path, entry, run, 'stopped')
      await save(path, run)

      return run
    })
  }

  // Ends a run at the Round the user is looking at, with no further turn.
  // `stale` when that Round is no longer the one waiting.
  const decline = (entry: Entry, about: RunAbout, id: string, round: number): Promise<SkillRun | null | 'stale'> => {
    const path = pathOf(deps.dataDir, entry, about)

    return inOrder(path, async () => {
      const run = await find(entry, about, id)

      if (run === null) {
        return null
      }

      if (run.state !== 'waiting' || round !== run.turns.length) {
        return 'stale'
      }

      await stopLookups(path, run)
      run.state = 'declined'
      run.endedAt = now()
      await save(path, run)

      return run
    })
  }

  const overview = async (entry: Entry): Promise<RunsOverview> => {
    const files = await deps.files.list(folderOf(deps.dataDir, entry))
    const ideas = files.flatMap(file => file.match(/idea-(\d+)\.json$/)?.[1] ?? []).map(Number)
    const found = await Promise.all(ideas.map(async idea => ({ idea, ...(await load(entry, idea)) })))
    const runs = found.flatMap(({ run }) => run ?? [])
    const writes = found
      .flatMap(read => (read.run === null ? [] : [...read.earlier, read.run]))
      .flatMap(run => run.turns).flatMap(turn => (turn.written === null || turn.endedAt === null ? [] : [turn.endedAt]))

    return {
      unfinished: runs.flatMap(run => (isEnded(run) || run.idea === null ? [] : [{ idea: run.idea, state: run.state, skill: run.skill, ...whereAt(run) }])),
      damaged: found.filter(({ problem }) => problem !== null).map(({ idea }) => idea),
      lastWriteAt: writes.sort().at(-1) ?? null,
    }
  }

  // The user's answer to a permission prompt of the turn at work. `stale`
  // when that turn has no such prompt still asked.
  const permit = (entry: Entry, idea: number, { id, prompt, isAllowed }: PermitRequest): Promise<SkillRun | null | 'stale'> => {
    const path = pathOf(deps.dataDir, entry, idea)

    return inOrder(path, async () => {
      const run = await find(entry, idea, id)
      const working = live.get(path)
      const asked = run?.turns.at(-1)?.prompts?.find(one => one.id === prompt)

      if (run === null) {
        return null
      }

      if (working === undefined || working.run !== run || working.turn?.permit === undefined || asked === undefined || asked.answer !== null) {
        return 'stale'
      }

      working.turn.permit(prompt, isAllowed)
      asked.answer = isAllowed ? 'allowed' : 'denied'
      asked.answeredAt = now()
      await save(path, run)

      return run
    })
  }

  // A Permission mode saved for the project: each of its turns at work with
  // the harness's own tools takes its harness's mode from its next tool call.
  const setPermissionModes = (entry: Entry, modes: Partial<Record<HarnessId, PermissionModeId>>): void => {
    const folder = folderOf(deps.dataDir, entry)

    for (const [path, working] of live) {
      const mode = modes[working.run.harness]

      if (dirname(path) === folder && mode !== undefined) {
        working.turn?.setPermissionMode?.(mode)
      }
    }
  }

  // Ends every program at work, for a server that is stopping. Their runs
  // stay saved as they are, so the next server finds them interrupted.
  const close = async (): Promise<void> => {
    isClosing = true
    await Promise.allSettled([
      ...[...live.values()].map(working => {
        working.isStopping = true

        return working.turn?.stop()
      }),
      ...[...looking.values()].flatMap(mine => [...mine.values()].map(running => running.stop())),
    ])
    await Promise.all([perIdea.allIdle(), saves.allIdle()])
  }

  // A Build's lines, counted now. One count at a time per run; a count git
  // can't make leaves the last one standing.
  const counting = new Map<string, Promise<void>>()
  const countInto = (run: SkillRun): Promise<void> => {
    const worktree = run.worktree

    if (worktree === undefined) {
      return Promise.resolve()
    }

    const going = counting.get(run.id)

    if (going !== undefined) {
      return going
    }

    const mine = countLines(deps, worktree)
      .then(lines => {
        if (lines !== null) {
          run.lines = { ...lines, at: now() }
        }
      })
      .catch(() => undefined)
      .finally(() => counting.delete(run.id))

    counting.set(run.id, mine)

    return mine
  }

  // The page's read: the chain, and its tokens per stage. A working Build's
  // lines are counted again when the last count is a few seconds old.
  const view = async (entry: Entry, idea: number): Promise<RunView> => {
    const path = pathOf(deps.dataDir, entry, idea)
    const working = live.get(path)?.run

    if (working?.worktree !== undefined && working.state === 'working' && (working.lines === undefined || deps.now().getTime() - Date.parse(working.lines.at) >= LINES_EVERY_MS)) {
      await countInto(working)
      await save(path, working).catch(() => undefined)
    }

    const found = await open(entry, idea)

    return found.run === null ? found : { ...found, tokens: stageTokens([...found.earlier, found.run], skill => skills[skill]?.stage) }
  }

  // The page's read of the project's run of the project-level entry `about`
  // names, and the tokens its turns used, all counted together.
  const viewProject = async (entry: Entry, about: RunAbout): Promise<ProjectRunView> => {
    const found = await open(entry, about)

    return found.run === null ? found : { ...found, tokens: found.run.turns.reduce((sum, turn) => addTokens(sum, turn.tokens ?? NO_TOKENS), NO_TOKENS) }
  }

  // The UAT stage's steps, over the run engine above.
  const { uatPlan, uatFailures, merge, sendChecks } = createUatStage({ deps, inOrder, find, save, look, isReadyFor, startTurn, targetOf, entryOf, now, stepTurn })

  return { read: view, readProject: viewProject, approveSetup, overview, start, answer, draft, reply, retry, stop, decline, tickets, createTickets, spec, createSpec, mergeDocs, prototype, prototypePage, diagramPage, uatPlan, uatFailures, permit, setPermissionModes, merge, sendChecks, attach, attachment, close, isWorking: () => live.size > 0 }
}
