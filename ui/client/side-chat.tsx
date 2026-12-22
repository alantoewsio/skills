// The flyout's Side chat: everything the run says that is no question, and
// what the user says to it, grouped by Round, each earlier group collapsed,
// with a field at the foot to talk to the run (Interaction spec: Side chat,
// on Idea #8).
import * as React from 'react'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { Textarea } from '@ui-sdk/react/textarea'

import { Markdown } from './components.tsx'
import type { ChatEntry, ChatGroup } from './grooming.ts'
import { ANSWER_LENGTH } from '../server/shared.ts'

function Entry({ entry, isEnded }: { entry: ChatEntry; isEnded: boolean }) {
  if (entry.who === 'agent') {
    return <Markdown className="chat-entry" text={entry.markdown} />
  }

  return (
    <div className="chat-entry chat-you">
      <span className="muted small">You{entry.isQueued && <span className="badge chat-queued">{isEnded ? 'not sent' : 'queued'}</span>}</span>
      <Markdown text={entry.markdown} />
    </div>
  )
}

function Group({ group, isLatest, isEnded }: { group: ChatGroup; isLatest: boolean; isEnded: boolean }) {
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
          <Entry key={entry.key} entry={entry} isEnded={isEnded} />
        ))}
      </CollapsiblePanel>
    </Collapsible>
  )
}

export function SideChat({ groups, isEnded = false }: { groups: ChatGroup[]; isEnded?: boolean }) {
  const end = React.useRef<HTMLDivElement>(null)
  const count = groups.reduce((sum, group) => sum + group.entries.length, 0)

  // The newest entry stays in view.
  React.useEffect(() => {
    void end.current?.scrollIntoView?.({ block: 'nearest' })
  }, [count])

  return (
    <div className="chat" aria-live="polite">
      {groups.length === 0 ? (
        <p className="muted small">Nothing yet. What the run says besides its questions shows here.</p>
      ) : (
        groups.map((group, at) => <Group key={group.key} group={group} isLatest={at === groups.length - 1} isEnded={isEnded} />)
      )}
      <div ref={end} />
    </div>
  )
}

// The field at the Side chat's foot. Enter sends, Shift+Enter starts a new
// line; focus stays in it. `onSend` says whether the message was taken: the
// text stays when it wasn't.
export function ChatField({ isWorking, isDisabled, onSend }: { isWorking: boolean; isDisabled: boolean; onSend: (text: string) => Promise<boolean> }) {
  const [text, setText] = React.useState('')
  const isSending = React.useRef(false)

  const send = async () => {
    const said = text.trim()

    if (said === '' || isSending.current) {
      return
    }

    isSending.current = true

    if (await onSend(said)) {
      setText(current => (current.trim() === said ? '' : current))
    }

    isSending.current = false
  }

  return (
    <div className="chat-field">
      <Textarea
        className="textarea"
        aria-label="Message the run"
        placeholder={isDisabled ? 'The run is not taking messages now.' : isWorking ? 'Ask or steer. Sent when the run ends its turn.' : 'Ask about the project or steer the grill. Enter sends.'}
        rows={2}
        maxLength={ANSWER_LENGTH}
        value={text}
        disabled={isDisabled}
        onChange={event => setText(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            void send()
          }
        }}
      />
    </div>
  )
}
