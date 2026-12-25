// A visual spec or tickets turn's diagram: the view's JSON, as the
// architecture-visuals skill's MODEL.md shapes it, made into that skill's
// own page. The server splices the JSON into the skill's template.html, as
// the skill says to, and finds the problems the page's red banner would
// list by running the template's own checks (its arch-core script, which
// touches no page) on the JSON. Pure but for that script, run in a context
// of its own.

import { runInNewContext } from 'node:vm'

import { isObject } from './json-shape.ts'
import type { DiagramView } from './types.ts'

// Where the template is, from the plugin's root.
export const TEMPLATE_PATH = 'skills/engineering/architecture-visuals/template.html'

export const DIAGRAM_VIEWS: readonly DiagramView[] = ['overlay', 'board']

const DATA = /(<script type="application\/json" id="architecture-data">)[\s\S]*?(<\/script>)/
const CORE = /<script id="arch-core">([\s\S]*?)<\/script>/

const isView = (value: unknown): value is DiagramView => DIAGRAM_VIEWS.some(view => view === value)

// The problems the template's checks find in `data`; none when the
// template carries no checks to run.
const checked = (template: string, data: unknown): string[] => {
  const core = CORE.exec(template)?.[1]

  if (core === undefined) {
    return []
  }

  try {
    const context: { ArchCore?: { validate: (data: unknown) => unknown } } = {}

    runInNewContext(core, context, { timeout: 1000 })
    const problems = context.ArchCore?.validate(data)

    return Array.isArray(problems) ? problems.map(String) : []
  } catch (error) {
    return [`The page's checks could not run on it: ${error instanceof Error ? error.message : String(error)}`]
  }
}

// The page for the JSON `text`, which view it is (`fallback` when the JSON
// names none it can be), and every problem the page would report on it,
// with one more when the template has no slot for the JSON.
// JSON that doesn't parse goes in as it is, as the page reports that too.
export const renderDiagram = (template: string, text: string, fallback: DiagramView): { view: DiagramView; html: string; problems: string[] } => {
  let data: unknown
  let problems: string[]

  try {
    data = JSON.parse(text)
    problems = isObject(data) ? checked(template, data) : ['The embedded JSON is not an object']
  } catch (error) {
    problems = [`The embedded JSON does not parse: ${error instanceof Error ? error.message : String(error)}`]
  }

  const named = isObject(data) ? data.view : undefined

  if (isObject(data) && !isView(named)) {
    problems = [`Its view is ${JSON.stringify(named ?? null)}, not overlay or board`, ...problems]
  }

  // A template with nowhere to put the JSON would show its own sample data.
  if (!DATA.test(template)) {
    problems = ['The architecture-visuals template has no architecture-data script to put the diagram in', ...problems]
  }

  const json = data === undefined ? text : JSON.stringify(data, null, 2)
  // `</` would close the script tag the JSON sits in.
  const html = template.replace(DATA, (_, open: string, close: string) => `${open}\n${json.replaceAll('</', '<\\/')}\n${close}`)

  return { view: isView(named) ? named : fallback, html, problems }
}
