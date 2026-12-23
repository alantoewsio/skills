// The project registry: every project /dev-skills-ui was launched from, kept
// in the plugin's data folder so it outlives the server. Each project gets
// its own path: /<repo>/, then /<owner>-<repo>/ on a clash, then -2 onwards.

import { join } from 'node:path'

import type { Files } from './deps.ts'

export type Entry = {
  slug: string
  path: string
  owner: string
  repo: string
  url: string
  defaultBranch: string
  lastUsedAt: string
}

// The project's GitHub repo as gh names it: owner/name.
export const repoOf = (entry: Pick<Entry, 'owner' | 'repo'>): string => `${entry.owner}/${entry.repo}`

export type Registry = { projects: Entry[] }

export const registryPath = (dataDir: string): string => join(dataDir, 'ui-registry.json')

export const samePath = (a: string, b: string): boolean => {
  const normal = (path: string) => path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()

  return normal(a) === normal(b)
}

export const readRegistry = async (files: Files, dataDir: string): Promise<Registry> => {
  try {
    const parsed = JSON.parse(await files.read(registryPath(dataDir))) as Partial<Registry>

    return { projects: Array.isArray(parsed.projects) ? parsed.projects : [] }
  } catch {
    return { projects: [] }
  }
}

export const writeRegistry = (files: Files, dataDir: string, registry: Registry): Promise<void> =>
  files.write(registryPath(dataDir), `${JSON.stringify(registry, null, 2)}\n`)

const slugFor = (taken: ReadonlySet<string>, owner: string, repo: string): string => {
  const clean = (text: string) => text.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|-+$/g, '') || 'project'
  const first = clean(repo)

  if (!taken.has(first)) {
    return first
  }

  const second = owner === '' ? first : clean(`${owner}-${repo}`)

  if (!taken.has(second)) {
    return second
  }

  for (let n = 2; ; n += 1) {
    if (!taken.has(`${second}-${n}`)) {
      return `${second}-${n}`
    }
  }
}

// Adds the project at `path`, or marks it used again; either way its slug.
export const register = (
  registry: Registry,
  found: Omit<Entry, 'slug' | 'lastUsedAt'>,
  now: string,
): { registry: Registry; slug: string } => {
  const known = registry.projects.find(entry => samePath(entry.path, found.path))

  if (known !== undefined) {
    const entry = { ...known, ...found, slug: known.slug, lastUsedAt: now }

    return { registry: { projects: registry.projects.map(one => (one === known ? entry : one)) }, slug: known.slug }
  }

  const slug = slugFor(new Set(registry.projects.map(entry => entry.slug)), found.owner, found.repo)

  return { registry: { projects: [...registry.projects, { ...found, slug, lastUsedAt: now }] }, slug }
}

export const forget = (registry: Registry, path: string): { registry: Registry; forgotten: Entry | null } => {
  const gone = registry.projects.find(entry => samePath(entry.path, path)) ?? null

  return { registry: { projects: registry.projects.filter(entry => entry !== gone) }, forgotten: gone }
}

export const touch = (registry: Registry, slug: string, now: string): Registry => ({
  projects: registry.projects.map(entry => (entry.slug === slug ? { ...entry, lastUsedAt: now } : entry)),
})

// owner and repo from a GitHub remote URL (https or ssh), else null.
export const parseRemote = (url: string): { owner: string; repo: string } | null => {
  const match = url.trim().match(/github\.com[:/]+([^/]+)\/([^/]+?)(?:\.git)?\/?$/)

  return match?.[1] === undefined || match[2] === undefined ? null : { owner: match[1], repo: match[2] }
}
