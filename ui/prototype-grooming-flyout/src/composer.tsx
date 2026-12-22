// PROTOTYPE, throwaway. The Markdown composer: a contenteditable that formats
// Markdown as you type, keeps Markdown as its value, and takes pasted files as
// removable attachments. ui-sdk ships no rich-text editor, so it is hand-built.
import * as React from 'react'
import { marked } from 'marked'

import type { Attachment } from './data'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
// Raw HTML stays text, as in the real client.
marked.use({ renderer: { html: ({ text }) => escapeHtml(text) } })

const toHtml = (md: string) => (md.trim() === '' ? '' : (marked.parse(md, { async: false }) as string))

// DOM back to Markdown: the composer's value.
const toMd = (node: Node): string => {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/\u00a0/g, ' ')
  if (!(node instanceof HTMLElement)) return ''
  const inner = () => Array.from(node.childNodes).map(toMd).join('')
  switch (node.tagName) {
    case 'STRONG': case 'B': return `**${inner()}**`
    case 'EM': case 'I': return `*${inner()}*`
    case 'CODE': return node.parentElement?.tagName === 'PRE' ? inner() : `\`${inner()}\``
    case 'PRE': return `\n\`\`\`\n${inner()}\n\`\`\`\n`
    case 'A': return `[${inner()}](${node.getAttribute('href') ?? ''})`
    case 'BR': return '\n'
    case 'UL': return Array.from(node.children).map(li => `- ${toMd(li).trim()}`).join('\n') + '\n'
    case 'OL': return Array.from(node.children).map((li, i) => `${i + 1}. ${toMd(li).trim()}`).join('\n') + '\n'
    case 'P': case 'DIV': return `${inner()}\n`
    default: return inner()
  }
}

// Inline shortcuts, checked against the text just before the caret.
const INLINE: { re: RegExp; tag: string; attr?: (m: RegExpMatchArray) => [string, string] }[] = [
  { re: /\*\*([^*]+)\*\*$/, tag: 'strong' },
  { re: /(?:^|[^*])\*([^*]+)\*$/, tag: 'em' },
  { re: /`([^`]+)`$/, tag: 'code' },
  { re: /\[([^\]]+)\]\(([^)\s]+)\)$/, tag: 'a', attr: m => ['href', m[2]] },
]

const placeCaretAfter = (node: Node) => {
  const range = document.createRange()
  range.setStartAfter(node)
  range.collapse(true)
  const sel = window.getSelection()!
  sel.removeAllRanges()
  sel.addRange(range)
}

const applyInline = (root: HTMLElement) => {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return false
  const { startContainer, startOffset } = sel.getRangeAt(0)
  if (startContainer.nodeType !== Node.TEXT_NODE || !root.contains(startContainer)) return false
  const text = (startContainer.textContent ?? '').slice(0, startOffset)
  for (const rule of INLINE) {
    const m = text.match(rule.re)
    if (!m) continue
    const whole = m[0].replace(/^[^*`[]/, '')
    const start = startOffset - whole.length
    const textNode = startContainer as Text
    const after = textNode.splitText(startOffset)
    const mid = textNode.splitText(start)
    const el = document.createElement(rule.tag)
    el.textContent = m[1]
    if (rule.attr) el.setAttribute(...rule.attr(m))
    mid.replaceWith(el)
    // A space after the element so typing goes on unformatted.
    const space = document.createTextNode('\u00a0')
    after.before(space)
    placeCaretAfter(space)
    return true
  }
  // `- ` or `1. ` at the start of a line starts a list.
  const line = text.split('\n').pop() ?? ''
  const isFirst = startContainer.previousSibling === null || startContainer.previousSibling.nodeName === 'BR'
  if (isFirst && /^(- |\* |1\. )$/.test(line) && startContainer.parentElement?.tagName !== 'LI') {
    const ordered = line.startsWith('1')
    document.execCommand('delete', false)
    for (let i = 1; i < line.length; i++) document.execCommand('delete', false)
    document.execCommand(ordered ? 'insertOrderedList' : 'insertUnorderedList')
    return true
  }
  return false
}

export type ComposerHandle = { setMarkdown: (md: string) => void; focus: () => void; clear: () => void }

export const Composer = React.forwardRef<ComposerHandle, {
  label: string
  placeholder?: string
  value: string
  attachments: Attachment[]
  onChange: (md: string, attachments: Attachment[]) => void
  isHidden?: boolean
  hiddenNote?: string
  onSend?: () => void
}>(function Composer({ label, placeholder, value, attachments, onChange, isHidden, hiddenNote, onSend }, ref) {
  const box = React.useRef<HTMLDivElement>(null)
  const [isEmpty, setEmpty] = React.useState(value.trim() === '')
  const latest = React.useRef({ attachments, onChange })
  latest.current = { attachments, onChange }

  // Seeded once; after that the DOM owns the text, so the caret never jumps.
  React.useEffect(() => {
    if (box.current) box.current.innerHTML = toHtml(value)
  }, [])

  const emit = () => {
    const md = box.current ? toMd(box.current).replace(/\n{3,}/g, '\n\n').trim() : ''
    setEmpty(md === '')
    latest.current.onChange(md, latest.current.attachments)
  }

  React.useImperativeHandle(ref, () => ({
    setMarkdown(md: string) {
      if (!box.current) return
      box.current.innerHTML = toHtml(md)
      emit()
      box.current.focus()
    },
    focus: () => box.current?.focus(),
    clear() {
      if (box.current) box.current.innerHTML = ''
      setEmpty(true)
    },
  }))

  const addFiles = (files: File[]) => {
    const added: Attachment[] = files.map(file => ({
      id: Math.random().toString(36).slice(2),
      name: file.name || 'pasted image.png',
      kind: file.type.startsWith('image/') ? 'image' : 'doc',
      url: URL.createObjectURL(file),
    }))
    const next = [...latest.current.attachments, ...added]
    latest.current.onChange(box.current ? toMd(box.current).trim() : '', next)
  }

  const remove = (id: string) => latest.current.onChange(box.current ? toMd(box.current).trim() : '', latest.current.attachments.filter(a => a.id !== id))

  return (
    <div className={`composer ${isHidden ? 'is-hidden' : ''}`}>
      {isHidden && <div className="composer-hidden-note">{hiddenNote ?? 'Recommendation accepted. Untick to bring your answer back.'}</div>}
      <div className="composer-box" hidden={isHidden}>
        {attachments.length > 0 && (
          <div className="thumbs" aria-label="Attachments">
            {attachments.map(a => (
              <span key={a.id} className="thumb">
                <a
                  href={a.url}
                  target="_blank"
                  rel="noreferrer"
                  className="thumb-open"
                  title={`Open ${a.name}`}
                  onKeyDown={event => {
                    if (event.key === 'Delete' || event.key === 'Backspace') {
                      event.preventDefault()
                      remove(a.id)
                    }
                  }}
                >
                  {a.kind === 'image' ? <img src={a.url} alt={a.name} /> : <span className="thumb-doc">{a.name.split('.').pop()?.toUpperCase() ?? 'DOC'}</span>}
                </a>
                <button type="button" className="thumb-x" aria-label={`Remove ${a.name}`} onClick={() => remove(a.id)}>×</button>
              </span>
            ))}
          </div>
        )}
        <div
          ref={box}
          className="composer-text md"
          role="textbox"
          aria-multiline="true"
          aria-label={label}
          contentEditable={!isHidden}
          suppressContentEditableWarning
          data-empty={isEmpty || undefined}
          data-placeholder={placeholder ?? 'Answer in your own words. Markdown, paste images or files.'}
          onInput={() => {
            if (box.current) applyInline(box.current)
            emit()
          }}
          onKeyDown={event => {
            const mod = event.ctrlKey || event.metaKey
            if (mod && (event.key === 'b' || event.key === 'i')) {
              event.preventDefault()
              document.execCommand(event.key === 'b' ? 'bold' : 'italic')
              emit()
            }
            if (onSend && event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              onSend()
            }
          }}
          onPaste={event => {
            const files = Array.from(event.clipboardData.files)
            if (files.length > 0) {
              event.preventDefault()
              addFiles(files)
              return
            }
            const text = event.clipboardData.getData('text/plain')
            if (/(\*\*|^- |^\d+\. |`|\[.+\]\(.+\)|^#|\|)/m.test(text)) {
              event.preventDefault()
              document.execCommand('insertHTML', false, toHtml(text))
              emit()
            }
          }}
          onDrop={event => {
            const files = Array.from(event.dataTransfer.files)
            if (files.length > 0) {
              event.preventDefault()
              addFiles(files)
            }
          }}
        />
      </div>
    </div>
  )
})
