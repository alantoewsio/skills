// The dev-skills pane's state contract: each value the hooks module keeps in
// `$.state`, under the plugin's name.

// The grooming statuses, `planning` the legacy one the other three replace.
// The contract must be self-contained, so backlog.ts's GROOMING_STATUSES, the
// one runtime list, is checked against this union rather than derived from it.
export type GroomingStatus = 'planning' | 'grooming' | 'has-spec' | 'has-tickets'

// The Idea statuses the pane lists: `new`, every grooming status, and `uat`
// (built, its pull request open, waiting on the person).
export type ListedStatus = 'new' | GroomingStatus | 'uat'

// Every Idea status.
export type IdeaStatus = ListedStatus | 'development' | 'done' | 'shipped' | 'rejected'

export type IdeaRow = {
  id: number
  name: string
  status: IdeaStatus
  score: number
  added: string
  // Whether the `Linked:` line names a spec (one link) rather than tickets.
  hasSpec: boolean
}

export type SkillRow = {
  name: string
  description: string
}

export type PaneTab = 'ideas' | 'skills' | 'glossary'

// `ready`: read with the tracker doc's own List command. `manual`: the doc
// has no single runnable command, or it failed; the pane offers /view-ideas.
export type IdeasView =
  | { kind: 'loading' }
  | { kind: 'ready'; items: IdeaRow[] }
  | { kind: 'manual'; reason: string }

// The open edit form: the Idea, the person's text, and the title and body
// as read when it opened, to refuse a save over a change made since.
export type EditForm = {
  id: number
  draft: { name: string; description: string; score: string }
  base: { title: string; body: string }
  notice: string | null
}

declare module 'claude-code' {
  interface PluginState {
    'dev-skills': {
      tab: PaneTab
      ideas: Shaped<IdeasView>
      selected: number[]
      editing: Shaped<EditForm | null>
      skills: Shaped<SkillRow[]>
      glossary: string
      isOpen: boolean
    }
  }
}
