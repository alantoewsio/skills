// The address carries the project, section and item: /<slug>/<section>/<id>,
// so a link or a reload comes back to the same place. / is the homepage.
import { useSyncExternalStore } from 'react'

export type Section = 'status' | 'branches' | 'prs' | 'issues' | 'ideas' | 'settings'
export type Route = { slug: string | null; section: Section; id: string | null }

const SECTIONS: readonly Section[] = ['status', 'branches', 'prs', 'issues', 'ideas', 'settings']

const parse = (): Route => {
  const [slug, section, id] = location.pathname.split('/').filter(Boolean).map(decodeURIComponent)

  return {
    slug: slug ?? null,
    section: SECTIONS.find(one => one === section) ?? 'status',
    id: id ?? null,
  }
}

let current = parse()
const subscribers = new Set<() => void>()
const emit = () => {
  current = parse()
  subscribers.forEach(one => one())
}

window.addEventListener('popstate', emit)

// Same-site links move without a page load.
document.addEventListener('click', event => {
  const link = (event.target as Element | null)?.closest?.('a')

  if (
    link === null ||
    link === undefined ||
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    link.target !== '' ||
    link.origin !== location.origin
  ) {
    return
  }

  event.preventDefault()

  if (link.pathname !== location.pathname) {
    history.pushState(null, '', link.pathname)
    emit()
  }
})

export const useRoute = () =>
  useSyncExternalStore(
    subscriber => (subscribers.add(subscriber), () => void subscribers.delete(subscriber)),
    () => current,
  )

// / for the homepage, /<slug>/ for a project's Status, else
// /<slug>/<section> and /<slug>/<section>/<id>.
export const href = (slug?: string | null, section?: Section, id?: string | number | null): string => {
  if (slug === undefined || slug === null || slug === '') {
    return '/'
  }

  if (section === undefined) {
    return `/${encodeURIComponent(slug)}/`
  }

  const item = id === undefined || id === null || id === '' ? '' : `/${encodeURIComponent(String(id))}`

  return `/${encodeURIComponent(slug)}/${section}${item}`
}

export const go = (slug?: string | null, section?: Section, id?: string | number | null) => {
  const to = href(slug, section, id)

  if (to !== location.pathname) {
    history.pushState(null, '', to)
    emit()
  }
}
