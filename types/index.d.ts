// The dev-skills pane's state contract: each value the hooks module keeps in
// `$.state`, under the plugin's name.

// The Idea statuses the pane lists.
export type ListedStatus = 'new' | 'planning'

// Every Idea status.
export type IdeaStatus = ListedStatus | 'development' | 'done' | 'rejected'

export type IdeaRow = {
  id: number
  name: string
  status: IdeaStatus
  score: number
  added: string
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

declare module 'claude-code' {
  interface PluginState {
    'dev-skills': {
      tab: PaneTab
      ideas: Shaped<IdeasView>
      selected: number[]
      skills: Shaped<SkillRow[]>
      glossary: string
      isOpen: boolean
    }
  }
}
