// The project's own files, for a reply's Markdown to show (an image) or link
// to (any text file): read-only, from inside the project folder only. The
// path is checked by its spelling first, then links and junctions are
// followed before the containment check, as the harness's file reader does
// (read-file.ts). Hidden files and folders are never served. A file that is
// no image is served as plain text, never as what its name says, and only
// when it is text: one with a NUL byte in it is not.

import { readFile, realpath, stat } from 'node:fs/promises'
import { extname, isAbsolute, resolve } from 'node:path'

import { isWithin, spellingProblem } from './read-file.ts'

// A file this big is no screenshot or doc a reply points at.
const MOST = 10 * 1024 * 1024

export const TEXT_TYPE = 'text/plain; charset=utf-8'

// No SVG: opened on its own, it is a page that can carry script.
const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
}

export const projectFile = async (project: string, path: string): Promise<{ body: Buffer; type: string } | null> => {
  const type = IMAGE_TYPES[extname(path).toLowerCase()] ?? TEXT_TYPE
  const names = path.split(/[\\/]/)

  if (path === '' || path.includes('\0') || isAbsolute(path) || /^[A-Za-z]:/.test(path) || spellingProblem(path) !== null) {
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

    const body = await readFile(real)

    return type === TEXT_TYPE && body.includes(0) ? null : { body, type }
  } catch {
    return null
  }
}
