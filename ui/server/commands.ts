// The commands a turn of a Skill run may use. A command is a list of words,
// matched whole against the words asked for: the same number, in the same
// order, each one equal. A word may hold <slots>, which take only the
// characters named here, so no option, second command or path fits in one.
// There is no shell anywhere, so there is nothing to quote or escape.

export type Command = readonly string[]

// What a tool the server answers itself gives back to the agent.
export type ToolResult = { text: string; isError: boolean }

const SLOTS: Record<string, string> = {
  // An Issue's or pull request's number.
  n: '[1-9][0-9]{0,8}',
  fields: '[A-Za-z]+(?:,[A-Za-z]+)*',
  branch: '[A-Za-z0-9_](?:[A-Za-z0-9_/+#@-]|\\.(?!\\.))*',
  commit: '[0-9a-f]{7,40}',
  // A literal "<", which `literal` writes for one: never shown as a slot.
  lt: '<',
}

// Text that goes into a word as it is, whatever it holds: a "<" in it never
// starts a slot.
export const literal = (text: string): string => text.replaceAll('<', '<lt>')

// One listed command as the agent is shown it, to type back word for word:
// each literal "<" as itself, and the slots as they are.
export const asListed = (command: Command): string => JSON.stringify(command.map(word => word.replaceAll('<lt>', '<')))

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const matches = (word: string, asked: string): boolean => {
  const pattern = word.split(/<(\w+)>/).map((part, index) => (index % 2 === 0 ? escaped(part) : (SLOTS[part] ?? '(?!)')))

  // `$` alone would let a newline follow.
  return new RegExp(`^(?:${pattern.join('')})(?![\\s\\S])`).test(asked)
}

export const isAllowed = (commands: readonly Command[], argv: readonly unknown[]): boolean =>
  commands.some(command => command.length === argv.length && command.every((word, index) => typeof argv[index] === 'string' && matches(word, argv[index] as string)))

// One command as a person reads it. Only for showing, never for running.
export const shown = (argv: readonly unknown[]): string =>
  argv.map(word => (typeof word === 'string' && /^[^\s"']+$/.test(word) ? word : JSON.stringify(word))).join(' ')

export const TOOL_NAME = 'run'

// What every harness's agent is told about the one tool that runs commands.
const TOOL_BASE =
  'Runs one command in the project and returns what it printed. It is the only way to run a command here, and there is no shell: pass the command as `argv`, one array item per word, without quotes, pipes, redirects or variables.'
const NO_OTHER = 'Anything else is refused, and trying other forms of it will not help.'

// What the slots in a listed command take.
export const SLOTS_SAID = 'In them <n> is a number, <fields> is a comma-separated list of field names, <branch> a branch name and <commit> a commit hash.'

// The tool's description with the turn's list in it, for a harness that
// describes the tool afresh each turn (Claude, command-tool.ts).
export const toolDescription = (commands: readonly Command[]): string =>
  [TOOL_BASE, `Only these commands run, exactly as written, with the words in this order. ${SLOTS_SAID} ${NO_OTHER}`, ...commands.map(asListed)].join('\n')

// For a harness whose tools are fixed when the conversation begins (Codex):
// the list comes in each turn's message instead.
export const toolDescriptionForMessages = `${TOOL_BASE} Only the commands the latest message lists run, exactly as written there. ${NO_OTHER}`

export const TOOL_INPUT = {
  type: 'object',
  properties: { argv: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'The command, one word per item.' } },
  required: ['argv'],
  additionalProperties: false,
} as const

export const REFUSED = 'Refused: this Skill run may not use that command. Only the commands in this tool\'s description run, exactly as written there.'
