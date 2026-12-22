// The flyout's Side chat: everything the run says that is no question, its
// prototype pages, and what the user says to it, grouped by Round, each
// earlier group collapsed, with a field at the foot to talk to the run
// (Interaction spec: Side chat, on Idea #8).
import * as React from 'react'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'

import { Markdown } from './components.tsx'
import { Composer } from './composer.tsx'
import { PrototypeLink } from './prototype.tsx'
import type { ChatEntry, ChatGroup } from './grooming.ts'
import { ANSWER_LENGTH } from '../server/shared.ts'
import type { Attachment } from '../server/types.ts'

function Entry({ entry, isEnded }: { entry: ChatEntry; isEnded: boolean }) {
  const page = entry.prototype

  // A prototype page: its link, and a live thumbnail of its newest version.
  if (page !== undefined) {
    return page.isRejected ? (
      <p className="chat-entry muted small">{entry.markdown}</p>
    ) : (
      <div className="chat-entry chat-prototype">
        <span className="muted small">Prototype{page.isLatest ? '' : ', revised since'}</span>
        <PrototypeLink name={page.name} title={page.title} version={page.version} hasThumbnail={page.isLatest} />
      </div>
    )
  }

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
// line; focus stays in it. Files pasted or dropped go with the message.
// `onSend` says whether the message was taken: the text and files stay when
// it wasn't.
export function ChatField({ isWorking, isDisabled, onSend }: { isWorking: boolean; isDisabled: boolean; onSend: (text: string, attachments: Attachment[]) => Promise<boolean> }) {
  const [text, setText] = React.useState('')
  const [attachments, setAttachments] = React.useState<Attachment[]>([])
  const isSending = React.useRef(false)

  const send = async () => {
    const said = text.trim()
    const files = attachments

    if ((said === '' && files.length === 0) || isSending.current) {
      return
    }

    isSending.current = true

    if (await onSend(said, files)) {
      setText(current => (current.trim() === said ? '' : current))
      setAttachments(current => current.filter(file => !files.includes(file)))
    }

    isSending.current = false
  }

  return (
    <div className="chat-field">
      <Composer
        label="Message the run"
        placeholder={isDisabled ? 'The run is not taking messages now.' : isWorking ? 'Ask or steer. Sent when the run ends its turn.' : 'Ask about the project or steer the grill. Enter sends.'}
        maxLength={ANSWER_LENGTH}
        value={text}
        isDisabled={isDisabled}
        onChange={setText}
        attachments={attachments}
        onAttachmentsChange={setAttachments}
        onSend={() => void send()}
      />
    </div>
  )
}
