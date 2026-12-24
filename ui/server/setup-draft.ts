// What a Setup run's draft may hold (#97): the files and commands that
// /setup-dev-skills and its release-workflow notes write, and nothing else.
// A draft holding anything more is refused before it is shown, and checked
// again when it is approved. A change to that skill's writes needs the same
// change here.

import { shown } from './commands.ts'
import type { SetupDraft } from './types.ts'

// The files, from the project root. The skill picks the root CLAUDE.md, else
// AGENTS.md, else asks which to create: a draft writes one of them.
const DOCS = ['docs/agents/issue-tracker.md', 'docs/agents/domain.md', 'docs/agents/triage-labels.md']
const AGENT_FILES = ['CLAUDE.md', 'AGENTS.md']
const SCRIPTS = ['.github/scripts/sync-shipped.mjs']
const FILES = new Set([...DOCS, ...AGENT_FILES, ...SCRIPTS])

// A release workflow, directly in .github/workflows/: a plain file name.
const WORKFLOWS = '.github/workflows/'
const WORKFLOW = /^\.github\/workflows\/[A-Za-z0-9_][A-Za-z0-9._-]*$/

export const isSetupPath = (path: string): boolean => FILES.has(path) || WORKFLOW.test(path)

// A label's name: never an option, and on one line.
const LABEL = /^[^-\s][^\r\n]{0,99}$/
// A remote's URL: https, ssh or scp-like git@, never an option.
const URL = /^(?:https:\/\/|ssh:\/\/|git@)[^\s]+$/

// One command a draft may run: its fixed words, then, for some, one last
// word that fits a pattern (shown as `<name>` in the instructions). A label
// command's last word is the label it makes.
type Shape = { words: readonly string[]; last?: { shown: string; fits: RegExp }; isLabel?: true }

const label = { shown: '<name>', fits: LABEL }

// The commands, in the order the instructions name them: `git mv` of a
// legacy CONTEXT.md or CONTEXT-MAP.md to its GLOSSARY name, a missing label
// made with `gh label create <name>` or `glab label create --name <name>`
// (as the tracker docs write them), `git init`, and `git remote add origin
// <url>`.
const COMMANDS: readonly Shape[] = [
  { words: ['git', 'mv', 'CONTEXT.md', 'GLOSSARY.md'] },
  { words: ['git', 'mv', 'CONTEXT-MAP.md', 'GLOSSARY-MAP.md'] },
  { words: ['gh', 'label', 'create'], last: label, isLabel: true },
  { words: ['glab', 'label', 'create', '--name'], last: label, isLabel: true },
  { words: ['git', 'init'] },
  { words: ['git', 'remote', 'add', 'origin'], last: { shown: '<url>', fits: URL } },
]

const fits = (argv: readonly string[], { words, last }: Shape): boolean =>
  argv.length === words.length + (last === undefined ? 0 : 1) && words.every((word, at) => argv[at] === word) && (last === undefined || last.fits.test(argv[words.length] ?? ''))

export const isSetupCommand = (argv: readonly string[]): boolean => COMMANDS.some(shape => fits(argv, shape))

// The label a drafted command creates, or null when it creates none. The
// server and the page both use it, so this file imports nothing from node.
export const labelOf = (argv: readonly string[]): string | null => (COMMANDS.some(shape => shape.isLabel === true && fits(argv, shape)) ? (argv.at(-1) ?? null) : null)

const listed = (items: readonly string[]): string => `${items.slice(0, -1).join(', ')}, and ${items.at(-1) ?? ''}`

// What a draft may hold, for the agent's instructions, from the same lists.
export const SETUP_DRAFT_RULE = `A draft may only write ${listed([...DOCS, `the root ${AGENT_FILES.join(' or ')} (one of them)`, `files directly in ${WORKFLOWS}`, ...SCRIPTS])}. Its commands may only be ${listed(COMMANDS.map(({ words, last }) => [...words, ...(last === undefined ? [] : [last.shown])].join(' ')))}. A draft holding anything else is refused.`

// The most a drafted file may hold.
const CONTENTS_MOST = 200_000

// Why a draft can't be shown, in words that follow "The agent's reply can't
// be used: "; null when everything in it is allowed.
export const setupDraftProblem = ({ files, commands }: Pick<SetupDraft, 'commands'> & { files: readonly { path: string; contents: string }[] }): string | null => {
  const paths = new Set<string>()

  for (const { path, contents } of files) {
    if (!isSetupPath(path)) {
      return `its draft may not write ${path}`
    }

    if (paths.has(path)) {
      return `its draft writes ${path} twice`
    }

    if (contents.length > CONTENTS_MOST) {
      return `its draft for ${path} is too long`
    }

    paths.add(path)
  }

  if (AGENT_FILES.every(path => paths.has(path))) {
    return `its draft writes both ${AGENT_FILES.join(' and ')}`
  }

  const outside = commands.find(argv => !isSetupCommand(argv))

  return outside === undefined ? null : `its draft may not run ${shown(outside)}`
}
