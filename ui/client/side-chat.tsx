// The flyout's Side chat: everything the run says that is no question,
// grouped by Round, each earlier group collapsed (Interaction spec: Side
// chat, on Idea #8). The field to talk to the run comes with ticket #71.
import * as React from 'react'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'

import { Markdown } from './components.tsx'
import type { ChatGroup } from './grooming.ts'

function Group({ group, isLatest }: { group: ChatGroup; isLatest: boolean }) {
  // Open while it is the latest, closed once the next Round starts, until the user picks.
  const [picked, setPicked] = React.useState<boolean | null>(null)

  React.useEffect(() => {
    setPicked(null)
  }, [isLatest])

  const isOpen = picked ?? isLatest

  return (
    <Collapsible className="chat-group" open={isOpen} onOpenChange={setPicked}>
      <CollapsibleTrigger className="btn btn-ghost btn-small chat-group-head">{group.label}</CollapsibleTrigger>
      <CollapsiblePanel className="chat-entries">
        {group.entries.map(entry => (
          <Markdown key={entry.key} className="chat-entry" text={entry.markdown} />
        ))}
      </CollapsiblePanel>
    </Collapsible>
  )
}

export function SideChat({ groups }: { groups: ChatGroup[] }) {
  const end = React.useRef<HTMLDivElement>(null)
  const count = groups.reduce((sum, group) => sum + group.entries.length, 0)

  // The newest entry stays in view.
  React.useEffect(() => {
    void end.current?.scrollIntoView?.({ block: 'nearest' })
  }, [count])

  return (
    <div className="chat" aria-live="polite">
      {groups.length === 0 ? <p className="muted small">Nothing yet. What the run says besides its questions shows here.</p> : groups.map((group, at) => <Group key={group.key} group={group} isLatest={at === groups.length - 1} />)}
      <div ref={end} />
    </div>
  )
}
