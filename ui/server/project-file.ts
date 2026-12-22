// The project's own images, for a reply's Markdown to show: read-only, from
// inside the project folder only. The path is checked by its spelling first,
// then links and junctions are followed before the containment check, as the
// harness's file reader does (read-file.ts). Hidden files and folders, and
// anything that is no image, are never served.

import { readFile, realpath, stat } from 'node:fs/promises'
import { extname, isAbsolute, resolve } from 'node:path'

import { isWithin, spellingProblem } from './read-file.ts'

// An image this big is no screenshot in a reply.
const MOST = 10 * 1024 * 1024

// No SVG: opened on its own, it is a page that can carry script.
const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
}

export const projectImage = async (project: string, path: string): Promise<{ body: Buffer; type: string } | null> => {
  const type = IMAGE_TYPES[extname(path).toLowerCase()]
  const names = path.split(/[\\/]/)

  if (type === undefined || path.includes('\0') || isAbsolute(path) || /^[A-Za-z]:/.test(path) || spellingProblem(path) !== null) {
    return null
  }

  if (names.some(name => name === '..' || name.startsWith('.'))) {
    return null
  }

  try {
    const [root, real] = await Promise.all([realpath(project), realpath(resolve(project, path))])
    const about = await stat(real)

    if (!isWithin(root, real) || !about.isFile() || about.size > MOST) {
      return null
    }

    return { body: await readFile(real), type }
  } catch {
    return null
  }
}
