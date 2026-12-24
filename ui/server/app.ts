// The dev-skills UI's HTTP API and pages. Every request but /_/health needs
// the access token: once in the URL the command opens (traded for an
// HTTP-only cookie), or as a Bearer header from the command itself.

import type { IncomingMessage, ServerResponse } from 'node:http'

import { runAction } from './actions.ts'
import type { Deps } from './deps.ts'
import { HARNESS_IDS, harnessStatuses } from './harness-list.ts'
import { createLaunches, launchConfig, launchRefusal, parseCommand, saveCommand } from './launch.ts'
import { projectFile, TEXT_TYPE } from './project-file.ts'
import { identify, loadIdeaTickets, loadPrDetail, loadProject, loadWaiting, NotFound, summarize } from './project.ts'
import { forget, readRegistry, register, touch, writeRegistry } from './registry.ts'
import { SKILLS } from './skills.ts'
import type { SkillRegistry } from './skills.ts'
import { DIAGRAM_VIEWS } from './diagram.ts'
import { PAGE_NAME } from './reply.ts'
import { ATTACHMENT_MOST, attachmentProblem, SETUP_WRITES } from './shared.ts'
import { parseAnswers, parseAside, parseDrafts, parsePermit, parseRetry, parseStart, parseStep } from './run-requests.ts'
import { ideaOf, projectOf } from './run-files.ts'
import type { RunAbout } from './run-files.ts'
import { createRuns, projectAbout } from './runs.ts'
import { parseServerChange, readServerSettings, writeServerSettings } from './server-settings.ts'
import { createSettingsWriter, parseChange, readSettings } from './settings.ts'
import { parseUatStep, readPlan, writeStep } from './uat.ts'
import type { SkillRun, UatRead } from './types.ts'

export const COOKIE = 'dev_skills_ui'

// What a prototype page may do, opened in a tab or framed by the flyout:
// run its inline scripts and styles in a sandbox, and nothing else.
const PAGE_POLICY = [
  'sandbox allow-scripts',
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  "connect-src 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join('; ')
export const APP_NAME = 'dev-skills-ui'

type Reply = { status: number; headers?: Record<string, string>; body?: string | Buffer; type?: string }

const reply = (status: number, value: unknown): Reply => ({
  status,
  body: JSON.stringify(value),
  type: 'application/json; charset=utf-8',
})

const cookieOf = (header: string | undefined): string | null => {
  for (const part of (header ?? '').split(';')) {
    const [name, ...value] = part.trim().split('=')

    if (name === COOKIE) {
      return decodeURIComponent(value.join('='))
    }
  }

  return null
}

const readBody = async (request: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = []

  for await (const chunk of request) {
    chunks.push(chunk as Buffer)
  }

  const text = Buffer.concat(chunks).toString('utf8')

  return text === '' ? {} : JSON.parse(text)
}

// A file's bytes, up to `most`; null when there are more.
const readBytes = async (request: IncomingMessage, most: number): Promise<Buffer | null> => {
  const chunks: Buffer[] = []
  let size = 0

  for await (const chunk of request) {
    size += (chunk as Buffer).length
    if (size > most) {
      // The rest is read and dropped, so the answer reaches the browser.
      continue
    }

    chunks.push(chunk as Buffer)
  }

  return size > most ? null : Buffer.concat(chunks)
}

// The name a file was given in the browser, as the user sees it: no folder,
// no control characters, and not too long to show.
const fileName = (raw: string | string[] | undefined): string => {
  let name = ''

  try {
    name = decodeURIComponent(String(raw ?? ''))
  } catch {
    name = String(raw ?? '')
  }

  return (name.split(/[\\/]/).at(-1) ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(-120) || 'file'
}

// A Skill run that was replaced (null), or a Round that was answered or ended
// already, or a turn that was tried again already. A project-level run is
// told as the project's, never as an Idea's.
const noLonger = (run: null | 'stale', about: RunAbout): Reply => {
  const project = projectOf(about)
  const name = project === 'setup' ? 'Setup run' : 'Skill run'

  return run === null
    ? reply(404, { error: `That ${name} is gone: the ${project === null ? 'Idea' : 'project'} has a newer one, or none.` })
    : reply(409, { error: project === null ? 'This check has moved on, perhaps in another tab.' : `This ${name} has moved on, perhaps in another tab.` })
}

// What a run verb answers: the run, why it can't go on (409), or that it is
// no longer there.
const runReply = (run: SkillRun | { reason: string; error: string } | null | 'stale', about: RunAbout): Reply =>
  run === null || run === 'stale' ? noLonger(run, about) : 'reason' in run ? reply(409, run) : reply(200, { run })

// Writes come only from the UI's own pages (or the command): JSON, and no
// cross-site Origin.
const isSameOrigin = (request: IncomingMessage): boolean => {
  const origin = request.headers.origin

  return origin === undefined || origin === `http://${request.headers.host ?? ''}`
}

// `skills` is the registry of runnable skills; tests hand in their own.
export const createApp = (deps: Deps, skills: SkillRegistry = SKILLS) => {
  const saveSettings = createSettingsWriter(deps)
  const runs = createRuns(deps, skills)
  const launches = createLaunches(deps)
  let lastActive = deps.now().getTime()

  const route = async (request: IncomingMessage): Promise<Reply> => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const method = request.method ?? 'GET'
    const path = url.pathname

    if (path === '/_/health') {
      return reply(200, { app: APP_NAME, version: deps.version, host: deps.host, port: deps.port })
    }

    // The token from the opened URL: set the cookie once, then drop it from
    // the address.
    const offered = url.searchParams.get('token')

    if (method === 'GET' && offered !== null) {
      if (offered !== deps.token) {
        return reply(401, { error: 'That link has an old or wrong token. Run /dev-skills-ui again.' })
      }

      url.searchParams.delete('token')

      return {
        status: 302,
        headers: {
          location: `${path}${url.search}`,
          'set-cookie': `${COOKIE}=${encodeURIComponent(deps.token)}; HttpOnly; SameSite=Strict; Path=/`,
        },
      }
    }

    const bearer = request.headers.authorization?.replace(/^Bearer\s+/i, '')

    if (cookieOf(request.headers.cookie) !== deps.token && bearer !== deps.token) {
      return reply(401, { error: 'Not signed in. Run /dev-skills-ui in a Claude Code session to open the UI.' })
    }

    if (method === 'POST' && !isSameOrigin(request)) {
      return reply(403, { error: 'Cross-site request refused.' })
    }

    if (path.startsWith('/_/api/')) {
      return api(request, method, path.slice('/_/api/'.length).split('/').map(decodeURIComponent), url)
    }

    if (path.startsWith('/_/assets/')) {
      const asset = await deps.asset(path.slice('/_/'.length))

      return asset === null ? reply(404, { error: 'No such file.' }) : { status: 200, body: asset.body, type: asset.type }
    }

    // Any other path is a page of the app: /, /<slug>/, /<slug>/<section>/<id>.
    const page = method === 'GET' ? await deps.asset('index.html') : null

    return page === null ? reply(404, { error: 'Not found.' }) : { status: 200, body: page.body, type: page.type }
  }

  const entryFor = async (slug: string) => (await readRegistry(deps.files, deps.dataDir)).projects.find(one => one.slug === slug)

  const api = async (request: IncomingMessage, method: string, parts: string[], url: URL): Promise<Reply> => {
    const [head, slug, sub, id, more, verb] = parts
    const now = deps.now().toISOString()

    if (method === 'POST' && head === 'register') {
      const input = (await readBody(request)) as { path?: unknown }

      if (typeof input.path !== 'string' || !(await deps.files.exists(input.path))) {
        return reply(400, { error: 'No such folder.' })
      }

      const found = await identify(deps, input.path)
      const next = register(await readRegistry(deps.files, deps.dataDir), found, now)

      await writeRegistry(deps.files, deps.dataDir, next.registry)

      return reply(200, { slug: next.slug })
    }

    if (method === 'POST' && head === 'forget') {
      const input = (await readBody(request)) as { path?: unknown }
      const next = forget(await readRegistry(deps.files, deps.dataDir), String(input.path ?? ''))

      await writeRegistry(deps.files, deps.dataDir, next.registry)

      return reply(200, { forgotten: next.forgotten?.slug ?? null })
    }

    if (method === 'POST' && head === 'stop') {
      setTimeout(deps.stop, 10)

      return reply(200, { stopping: true })
    }

    if (method === 'GET' && head === 'harnesses' && slug === undefined) {
      return reply(200, await harnessStatuses(deps))
    }

    if (head === 'server-settings' && slug === undefined) {
      if (method === 'GET') {
        return reply(200, await readServerSettings(deps))
      }

      if (method === 'POST') {
        const change = parseServerChange(await readBody(request))

        return change === null ? reply(400, { error: 'The idle time is a whole number of hours, from 1 to 720.' }) : reply(200, await writeServerSettings(deps, change))
      }
    }

    if (head !== 'projects') {
      return reply(404, { error: 'Not found.' })
    }

    if (method === 'GET' && slug === undefined) {
      const { projects } = await readRegistry(deps.files, deps.dataDir)
      const summaries = await Promise.all(projects.map(entry => summarize(deps, entry)))

      return reply(200, summaries.sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt)))
    }

    const entry = slug === undefined ? undefined : await entryFor(slug)

    if (entry === undefined) {
      return reply(404, { error: `No project at /${slug ?? ''}/.` })
    }

    if (method === 'GET' && sub === undefined) {
      await writeRegistry(deps.files, deps.dataDir, touch(await readRegistry(deps.files, deps.dataDir), entry.slug, now))

      return reply(200, await loadProject(deps, entry, { fetch: url.searchParams.get('fetch') === '1' }))
    }

    // An image a reply shows from the project, or a file it links to,
    // read-only. Text is plain text in a sandbox: nothing in it runs.
    if (method === 'GET' && sub === 'files' && id !== undefined) {
      const file = await projectFile(entry.path, parts.slice(3).join('/'))

      if (file === null) {
        return reply(404, { error: 'No such file in the project.' })
      }

      return {
        status: 200,
        body: file.body,
        type: file.type,
        ...(file.type === TEXT_TYPE ? { headers: { 'content-disposition': 'inline', 'content-security-policy': "default-src 'none'; sandbox; frame-ancestors 'none'" } } : {}),
      }
    }

    if (method === 'GET' && sub === 'waiting' && id === undefined) {
      return reply(200, await loadWaiting(deps, entry))
    }

    if (sub === 'settings' && id === undefined) {
      if (method === 'GET') {
        return reply(200, await readSettings(deps, entry.path))
      }

      if (method === 'POST') {
        const change = parseChange(await readBody(request))

        if (change === null) {
          return reply(400, {
            error: "Not a setting that can be saved. A model name has no spaces and can't start with a dash. A Permission mode must be one its harness lists, and is saved for a project, not the machine.",
          })
        }

        const { before, after } = await saveSettings(entry.path, change)
        // A Build turn at work takes a changed mode from its next tool call;
        // a save that leaves a harness's mode as it was tells its turns nothing.
        const changed = HARNESS_IDS.filter(id => after.effective.permissionModes[id] !== before.effective.permissionModes[id])

        runs.setPermissionModes(entry, Object.fromEntries(changed.map(id => [id, after.effective.permissionModes[id]])))

        return reply(200, after)
      }
    }

    // Build and launch's command for a project without a launch.json.
    if (method === 'POST' && sub === 'launch-command' && id === undefined) {
      const given = parseCommand(await readBody(request))

      if (given === undefined) {
        return reply(400, { error: 'A launch command is one line of words, its quotes closed, or null to clear it.' })
      }

      await saveCommand(deps, entry, given.command)

      return reply(200, given)
    }

    // Build and launch: the Idea's Build's worktree, and what it runs there.
    if (sub === 'ideas' && id !== undefined && /^\d+$/.test(id) && more === 'launch') {
      const idea = Number(id)
      const found = await runs.read(entry, idea)
      const chain: SkillRun[] = found.run === null ? [] : [...found.earlier, found.run]
      // Once merged, its worktree is gone: there is nothing left to launch.
      const build = chain.findLast(one => one.worktree !== undefined && one.pr?.mergedAt === undefined) ?? null
      const config = build?.worktree === undefined ? null : await launchConfig(deps, entry, build.worktree.path)

      if (method === 'GET' && verb === undefined) {
        return reply(200, { config, launch: launches.read(entry, idea) })
      }

      if (method === 'POST' && verb === undefined) {
        const input = ((await readBody(request)) ?? {}) as { id?: unknown; argv?: unknown; isConfirmed?: unknown }

        if (build?.worktree === undefined || build.id !== input.id) {
          return reply(409, { reason: 'no-build', error: 'There is no Build worktree to launch from.' })
        }

        if (config === null) {
          return reply(409, { reason: 'no-config', error: 'The project declares no launch config: add .claude/launch.json, or save a launch command.' })
        }

        const refusal = launchRefusal(config, input.argv, input.isConfirmed)

        if (refusal === 'changed') {
          return reply(409, { reason: 'changed', error: 'The launch config changed since it was shown: look at it again before launching.', config })
        }

        if (refusal === 'confirm') {
          return reply(409, { reason: 'confirm', error: "The Build's worktree declared this launch config: confirm its words before launching.", config })
        }

        return reply(200, { config, launch: launches.start(entry, idea, config, build.worktree.path) })
      }

      if (method === 'POST' && verb === 'stop') {
        return reply(200, { config, launch: await launches.stop(entry, idea) })
      }
    }

    if (method === 'GET' && sub === 'runs' && id === undefined) {
      return reply(200, await runs.overview(entry))
    }

    // Skill runs. The browser names a skill and an Idea, and nothing else; a
    // project-level skill, about the project, it names with no Idea.
    if (method === 'POST' && sub === 'runs' && id === undefined) {
      const wanted = parseStart(await readBody(request), skills)

      if (wanted === null) {
        return reply(400, { error: 'A Skill run is started by the name of its skill and an Idea (none for a skill about the project), and nothing else.' })
      }

      const started = await runs.start(entry, wanted)

      return 'reason' in started ? reply(409, started) : reply(200, { run: started })
    }

    // An Idea's run is at `ideas/<n>/run`, and the project's run of a
    // project-level skill at `project/<skill>/run`. Both take the verbs that
    // aren't about an Idea; the rest are an Idea's alone.
    const about = sub === 'ideas' && id !== undefined && /^\d+$/.test(id) ? Number(id) : sub === 'project' && id !== undefined ? projectAbout(skills, id) : null

    if (sub === 'project' && more === 'run' && about === null) {
      return reply(404, { error: 'No skill about the project has that name.' })
    }

    if (about !== null && more === 'run') {
      const idea = ideaOf(about)

      if (method === 'GET' && verb === undefined) {
        return reply(200, idea === null ? await runs.readProject(entry, about) : await runs.read(entry, idea))
      }

      // A diagram page of the groom run, by its view, read-only, served as a
      // prototype page is.
      if (verb === 'diagrams' && parts.length === 7) {
        if (method !== 'GET') {
          return { ...reply(405, { error: 'A diagram page is read-only.' }), headers: { allow: 'GET' } }
        }

        const view = DIAGRAM_VIEWS.find(one => one === parts[6])
        const page = view !== undefined && idea !== null ? await runs.diagramPage(entry, idea, view) : null

        return page === null
          ? reply(404, { error: 'No such diagram page.' })
          : {
              status: 200,
              body: page,
              type: 'text/html; charset=utf-8',
              headers: { 'content-security-policy': PAGE_POLICY },
            }
      }

      // A prototype page of the groom run, read-only. It runs its own scripts
      // in a sandbox with an opaque origin, so it can't reach this server, the
      // cookie or the page around it, and it loads nothing from anywhere.
      if (verb === 'prototypes' && parts.length === 7) {
        if (method !== 'GET') {
          return { ...reply(405, { error: 'A prototype page is read-only.' }), headers: { allow: 'GET' } }
        }

        const name = parts[6] ?? ''
        const page = PAGE_NAME.test(name) && idea !== null ? await runs.prototypePage(entry, idea, name) : null

        return page === null
          ? reply(404, { error: 'No such prototype page.' })
          : {
              status: 200,
              body: page,
              type: 'text/html; charset=utf-8',
              headers: { 'content-security-policy': PAGE_POLICY },
            }
      }

      // A file the user pastes or drops, for the run named next.
      if (method === 'POST' && verb === 'attachments' && parts.length === 7) {
        const name = fileName(request.headers['x-file-name'])
        const bytes = await readBytes(request, ATTACHMENT_MOST)
        const kept = bytes === null ? { problem: attachmentProblem(name, ATTACHMENT_MOST + 1) ?? '', isTooBig: true } : await runs.attach(entry, about, parts[6] ?? '', name, bytes)

        if (kept === null || kept === 'stale') {
          return noLonger(kept, about)
        }

        return 'problem' in kept ? reply(kept.isTooBig ? 413 : 415, { error: kept.problem }) : reply(200, { attachment: kept })
      }

      // One the user opens from its thumbnail. Text is shown as text, never run.
      if (method === 'GET' && verb === 'attachments' && parts.length === 8) {
        const file = await runs.attachment(entry, about, parts[6] ?? '', parts[7] ?? '')

        return file === null
          ? reply(404, { error: 'No such attachment.' })
          : {
              status: 200,
              body: file.body,
              type: file.type.startsWith('image/') || file.type === 'application/pdf' ? file.type : 'text/plain; charset=utf-8',
              headers: { 'content-disposition': 'inline', 'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; object-src 'self'; frame-ancestors 'self'" },
            }
      }

      if (method === 'POST' && verb === 'answer') {
        const given = parseAnswers(await readBody(request))
        const run = given === null ? 'incomplete' : await runs.answer(entry, about, given)

        if (run === 'incomplete') {
          return reply(400, { error: 'Answer every question of the Round, each by accepting it, by another of its choices, or in your own words (up to 10,000 characters).' })
        }

        return runReply(run, about)
      }

      if (method === 'POST' && verb === 'draft') {
        const given = parseDrafts(await readBody(request))
        const run = given === null ? 'incomplete' : await runs.draft(entry, about, given)

        if (run === 'incomplete') {
          return reply(400, { error: 'Those are not answers to the questions of this Round.' })
        }

        return runReply(run, about)
      }

      if (method === 'POST' && verb === 'reply') {
        const given = parseAside(await readBody(request))
        const run = given === null ? 'incomplete' : await runs.reply(entry, about, given)

        if (run === 'incomplete') {
          return reply(400, { error: 'Say something (up to 10,000 characters), with the answers given so far.' })
        }

        return runReply(run, about)
      }

      if (method === 'POST' && verb === 'retry') {
        const given = parseRetry(await readBody(request))

        if (given === null) {
          return reply(400, { error: 'A retry names the run and its Round, and whether you agree to a run billed to an API key.' })
        }

        const run = await runs.retry(entry, about, given)

        return runReply(run, about)
      }

      // Approve on a Setup run's draft: the server writes its files, and one turn runs its commands.
      if (method === 'POST' && verb === SETUP_WRITES && idea === null) {
        const given = parseStep(await readBody(request))

        if (given === null) {
          return reply(400, { error: 'Approve names the run and its Round, and whether you agree to a run billed to an API key.' })
        }

        const run = await runs.approveSetup(entry, about, given)

        return runReply(run, about)
      }

      if (method === 'POST' && verb === 'permit' && idea !== null) {
        const given = parsePermit(await readBody(request))

        if (given === null) {
          return reply(400, { error: 'A permission answer names the run, its prompt, and whether you allow it.' })
        }

        const run = await runs.permit(entry, idea, given)

        return runReply(run, about)
      }

      // The UAT stage: Merge PR, and Send checks to Build.
      if (method === 'POST' && verb === 'merge' && idea !== null) {
        const input = ((await readBody(request)) ?? {}) as { id?: unknown; argv?: unknown; isConfirmed?: unknown }
        const run = await runs.merge(entry, idea, String(input.id))

        return runReply(run, about)
      }

      if (method === 'POST' && verb === 'send-checks' && idea !== null) {
        const input = ((await readBody(request)) ?? {}) as { id?: unknown; isBillingAccepted?: unknown }
        const run = await runs.sendChecks(entry, idea, { id: String(input.id), isBillingAccepted: input.isBillingAccepted === true })

        return runReply(run, about)
      }

      // A groom run's later stages: Prototype, Write the spec and Break into tickets, and Approve on each.
      if (method === 'POST' && idea !== null && (verb === 'tickets' || verb === 'create-tickets' || verb === 'spec' || verb === 'create-spec' || verb === 'prototype')) {
        const given = parseStep(await readBody(request))

        if (given === null) {
          return reply(400, { error: 'This step names the run and its Round, and whether you agree to a run billed to an API key.' })
        }

        const steps = { tickets: runs.tickets, 'create-tickets': runs.createTickets, spec: runs.spec, 'create-spec': runs.createSpec, prototype: runs.prototype }
        const run = await steps[verb](entry, idea, given)

        return runReply(run, about)
      }

      // Retry merge on a published spec's glossary and ADR pull request.
      if (method === 'POST' && verb === 'merge-docs' && idea !== null) {
        const input = ((await readBody(request)) ?? {}) as { id?: unknown; round?: unknown }

        if (typeof input.id !== 'string' || !Number.isSafeInteger(input.round)) {
          return reply(400, { error: 'Retry merge names the run and its Round.' })
        }

        const run = await runs.mergeDocs(entry, idea, { id: input.id, round: input.round as number })

        return runReply(run, about)
      }

      // A Build's UAT: Generate test plan, and Send failures to Build.
      if (method === 'POST' && idea !== null && (verb === 'uat-plan' || verb === 'uat-failures')) {
        const given = parseStep(await readBody(request))

        if (given === null) {
          return reply(400, { error: 'This step names the run and its turn, and whether you agree to a run billed to an API key.' })
        }

        const run = verb === 'uat-plan' ? await runs.uatPlan(entry, idea, given) : await runs.uatFailures(entry, idea, given)

        return runReply(run, about)
      }

      // The Build's UAT plan, as its pull request comment has it, and a step
      // of it marked Pass or Fail, which edits that comment.
      if (idea !== null && (verb === 'uat' || verb === 'uat-step')) {
        const read = await runs.read(entry, idea)
        const build = read.run?.skill === 'build' ? read.run : null

        if (method === 'GET' && verb === 'uat') {
          return reply(200, build?.pr == null ? ({ plan: null, error: null } satisfies UatRead) : await readPlan(deps, entry, build.pr.number))
        }

        if (method === 'POST' && verb === 'uat-step') {
          const given = parseUatStep(await readBody(request))

          if (given === null) {
            return reply(400, { error: 'A step is marked by the run, its number, pass, fail or null, and a note.' })
          }

          if (build === null || build.id !== given.id) {
            return noLonger(null, about)
          }

          const found = build.pr == null ? null : await readPlan(deps, entry, build.pr.number)

          if (found?.plan == null) {
            return reply(409, { error: found?.error ?? 'The Build has no UAT plan yet.' })
          }

          const written = await writeStep(deps, entry, found.plan.comment, given.step, given.result, given.note)

          return written === 'missing' ? reply(409, { error: `The UAT plan has no step ${given.step}.` }) : reply(written.error === null ? 200 : 502, written)
        }
      }

      if (method === 'POST' && (verb === 'stop' || verb === 'decline')) {
        const input = ((await readBody(request)) ?? {}) as { id?: unknown; round?: unknown }
        const run =
          verb === 'stop' ? await runs.stop(entry, about, String(input.id)) : await runs.decline(entry, about, String(input.id), Number(input.round))

        return runReply(run, about)
      }
    }

    if (method === 'GET' && sub === 'prs' && id !== undefined && /^\d+$/.test(id) && more === undefined) {
      return reply(200, await loadPrDetail(deps, entry, Number(id)))
    }

    if (method === 'GET' && sub === 'ideas' && id !== undefined && /^\d+$/.test(id) && more === 'tickets') {
      try {
        return reply(200, await loadIdeaTickets(deps, entry, Number(id)))
      } catch (error) {
        if (error instanceof NotFound) {
          return reply(404, { error: error.message })
        }

        throw error
      }
    }

    if (method === 'POST' && sub === 'actions' && id !== undefined) {
      const result = await runAction({ deps, entry }, id, await readBody(request))

      return result === null ? reply(404, { error: `No action ${id}.` }) : reply(200, result)
    }

    return reply(404, { error: 'Not found.' })
  }

  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    lastActive = deps.now().getTime()
    let result: Reply

    try {
      result = await route(request)
    } catch (error) {
      result = reply(500, { error: error instanceof Error ? error.message : String(error) })
    }

    response.writeHead(result.status, {
      ...(result.type === undefined ? {} : { 'content-type': result.type }),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      // Issue and PR text is written by anyone on GitHub: no script but our own runs.
      'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      ...result.headers,
    })
    response.end(result.body)
  }

  // How long nothing has happened. A Skill run at work counts as something;
  // one that waits for an answer doesn't, because it is saved.
  const idleMs = (): number => {
    const now = deps.now().getTime()

    if (runs.isWorking() || launches.isRunning()) {
      lastActive = now
    }

    return now - lastActive
  }

  const close = async (): Promise<void> => {
    await Promise.allSettled([runs.close(), launches.close()])
  }

  // Whether the server has been idle for longer than its settings allow.
  // Read each time, so a change in Settings counts from the next check.
  const isIdleTooLong = async (): Promise<boolean> => idleMs() > (await readServerSettings(deps)).idleHours * 60 * 60 * 1000

  return { handle, idleMs, isIdleTooLong, close }
}
