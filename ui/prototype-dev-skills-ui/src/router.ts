// PROTOTYPE, throwaway. Hash routes stand in for the real server's paths:
// #/ is the homepage (every project), #/<project>/<section>/<id> a view in one.
// The real server uses /<project>/... paths on one fixed port (grooming Q24-Q26).
import { useSyncExternalStore } from 'react'

export type Section = 'status' | 'branches' | 'prs' | 'issues' | 'ideas'
export type Route = { slug: string | null; section: Section; id: string | null }

const parse = (): Route => {
  const [slug, section, id] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent)
  return { slug: slug || null, section: (section as Section) || 'status', id: id || null }
}
let current = parse()
const subs = new Set<() => void>()
window.addEventListener('hashchange', () => { current = parse(); subs.forEach((s) => s()) })
export const useRoute = () => useSyncExternalStore((s) => (subs.add(s), () => subs.delete(s)), () => current)
export const href = (slug?: string | null, section?: Section, id?: string | number | null) =>
  '#/' + [slug, section, id].filter((x) => x !== undefined && x !== null && x !== '').join('/')
export const go = (slug?: string | null, section?: Section, id?: string | number | null) => { location.hash = href(slug, section, id).slice(1) }
