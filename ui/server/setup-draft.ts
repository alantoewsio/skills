// What a Setup run's draft may hold (#97): the files and commands that
// /setup-dev-skills and its release-workflow notes write, and nothing else.
// A draft holding anything more is refused before it is shown, and checked
// again when it is approved. A change to that skill's writes needs the same
// change here.

import { shown } from './commands.ts'
import type { SetupDraft } from './types.ts'

// The files, from the project root. The skill picks the root CLAUDE.md, else
// AGENTS.md, else asks which to create: a draft writes one of them.
const FILES = new Set(['docs/agents/issue-tracker.md', 'docs/agents/domain.md', 'docs/agents/triage-labels.md', 'CLAUDE.md', 'AGENTS.md', '.github/scripts/sync-shipped.mjs'])

// A release workflow, directly in .github/workflows/: a plain file name.
const WORKFLOW = /^\.github\/workflows\/[A-Za-z0-9_][A-Za-z0-9._-]*$/

export const isSetupPath = (path: string): boolean => FILES.has(path) || WORKFLOW.test(path)

// A label's name: never an option, and on one line.
const LABEL = /^[^-\s][^\r\n]{0,99}$/
// A remote's URL: https, ssh or scp-like git@, never an option.
const URL = /^(?:https:\/\/|ssh:\/\/|git@)[^\s]+$/

const isWords = (argv: readonly string[], words: readonly string[]): boolean => argv.length === words.length && words.every((word, at) => argv[at] === word)

// The commands: `git mv` of a legacy CONTEXT.md or CONTEXT-MAP.md to its
// GLOSSARY name, a missing label made with `gh label create <name>` or
// `glab label create --name <name>` (as the tracker docs write them),
// `git init`, and `git remote add origin <url>`.
export const isSetupCommand = (argv: readonly string[]): boolean =>
  isWords(argv, ['git', 'init']) ||
  isWords(argv, ['git', 'mv', 'CONTEXT.md', 'GLOSSARY.md']) ||
  isWords(argv, ['git', 'mv', 'CONTEXT-MAP.md', 'GLOSSARY-MAP.md']) ||
  (argv.length === 5 && isWords(argv.slice(0, 4), ['git', 'remote', 'add', 'origin']) && URL.test(argv[4] ?? '')) ||
  (argv.length === 4 && isWords(argv.slice(0, 3), ['gh', 'label', 'create']) && LABEL.test(argv[3] ?? '')) ||
  (argv.length === 5 && isWords(argv.slice(0, 4), ['glab', 'label', 'create', '--name']) && LABEL.test(argv[4] ?? ''))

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

  if (paths.has('CLAUDE.md') && paths.has('AGENTS.md')) {
    return 'its draft writes both CLAUDE.md and AGENTS.md'
  }

  const outside = commands.find(argv => !isSetupCommand(argv))

  return outside === undefined ? null : `its draft may not run ${shown(outside)}`
}
