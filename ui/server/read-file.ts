// The file reading a harness without file tools gets: one file, or the names
// in one folder, inside the project or the plugin only. Codex has no shell
// and no file tools in a Skill run, so this is all it reads (codex.ts).
// Claude's own file tools are held to the same folders by `--restricted`.

import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'

import type { ToolResult } from './commands.ts'

// Issue lists come through commands; a file this big is not a skill's.
const MOST = 1024 * 1024

export const READ_TOOL = 'read_file'

export const READ_INPUT = {
  type: 'object',
  properties: { path: { type: 'string', description: 'The file or folder: absolute, or from the project folder.' } },
  required: ['path'],
  additionalProperties: false,
} as const

export const readDescription = (roots: readonly string[]): string =>
  `Reads one text file, or lists the names in one folder. Only inside these folders, and anything that leads out of them is refused: ${roots.join(', ')}. A relative path starts at the first.`

const refused = (why: string): ToolResult => ({ text: `Refused: ${why}`, isError: true })

export const isWithin = (root: string, path: string): boolean => {
  const way = relative(root, path)

  return way === '' || (!isAbsolute(way) && way.split(/[\\/]/)[0] !== '..')
}

// Names Windows takes for a device in any folder, with or without an extension.
const DEVICE = /^(con|prn|aux|nul|clock\$|conin\$|conout\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])$/i

// What is wrong with how a path is written, before anything is looked up.
// Looking up a network path on Windows already connects to its host, which
// may be sent the user's credentials, so a path from an Issue's text that
// leads there is refused by its spelling alone. So are the other ways
// Windows reads more into a name than it says: devices, a file's hidden
// streams, short 8.3 names, and a dot or space at a name's end, which
// Windows drops. Checked on every system, so a run behaves the same anywhere.
export const spellingProblem = (path: string): string | null => {
  if (/^[\\/]{2}/.test(path)) {
    return 'is a network or device path, which this tool never reads'
  }

  // Only a drive's own colon, at the start.
  if (path.replace(/^[A-Za-z]:/, '').includes(':')) {
    return 'names a stream of a file, which this tool never reads'
  }

  for (const name of path.split(/[\\/]/)) {
    if (name === '' || name === '.' || name === '..') {
      continue
    }

    if (/[. ]$/.test(name)) {
      return 'has a name that ends in a dot or a space, which Windows drops'
    }

    if (DEVICE.test(name.split('.')[0]?.trimEnd() ?? '')) {
      return 'names a device, which this tool never reads'
    }

    if (/~\d/.test(name)) {
      return 'looks like a short name, which this tool never reads: give the full name'
    }
  }

  return null
}

// `roots[0]` is the project. The path's spelling is checked first, then links
// and junctions are followed before the containment check, so one that leads
// out is refused like any other outside path.
export const readInside = async (roots: readonly string[], path: unknown): Promise<ToolResult> => {
  if (typeof path !== 'string' || path === '' || path.includes('\0')) {
    return refused('give the path of one file or folder.')
  }

  const problem = spellingProblem(path)

  if (problem !== null) {
    return refused(`${path} ${problem}.`)
  }

  let real: string

  try {
    real = await realpath(resolve(roots[0] ?? '', path))
  } catch {
    return refused(`there is no ${path}.`)
  }

  const realRoots = await Promise.all(roots.map(root => realpath(root).catch(() => null)))

  if (!realRoots.some(root => root !== null && isWithin(root, real))) {
    return refused(`${path} is outside the folders this Skill run may read.`)
  }

  try {
    const about = await stat(real)

    if (about.isDirectory()) {
      const entries = await readdir(real, { withFileTypes: true })

      return { text: entries.map(entry => (entry.isDirectory() ? `${entry.name}/` : entry.name)).join('\n') || '(empty folder)', isError: false }
    }

    if (about.size > MOST) {
      return refused(`${path} is larger than this tool reads.`)
    }

    return { text: await readFile(real, 'utf8'), isError: false }
  } catch (error) {
    return refused(error instanceof Error ? error.message : String(error))
  }
}
