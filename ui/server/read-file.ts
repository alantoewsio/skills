// The file reading a harness without file tools gets: one file, or the names
// in one folder, inside the project or the plugin only. Codex has no shell
// and no file tools in a Skill run, so this is all it reads (codex.ts).
// Claude's own file tools are held to the same folders by `--restricted`.

import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'

import type { ListedResult } from './listed.ts'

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

const refused = (why: string): ListedResult => ({ text: `Refused: ${why}`, isError: true })

const isWithin = (root: string, path: string): boolean => {
  const way = relative(root, path)

  return way === '' || (!isAbsolute(way) && way.split(/[\\/]/)[0] !== '..')
}

// `roots[0]` is the project. Links and junctions are followed before the
// check, so one that leads out is refused like any other outside path.
export const readInside = async (roots: readonly string[], path: unknown): Promise<ListedResult> => {
  if (typeof path !== 'string' || path === '' || path.includes('\0')) {
    return refused('give the path of one file or folder.')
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
