// The Markdown composer: a field that formats Markdown as the user types
// while its value stays plain Markdown, and grows from one line to ten.
// ui-sdk ships no rich-text editor, so it is a contenteditable with
// role="textbox", following its Interaction spec on Idea #8 (Markdown
// composer). The DOM is the field's state; its value is that DOM read back
// as Markdown (toMarkdown), so what is sent is what the field shows.
import * as React from 'react'
import { Marked } from 'marked'

import { attachmentProblem, isImageType } from '../server/shared.ts'
import type { Attachment } from '../server/types.ts'

// ---------------------------------------------------------------- Markdown to the field's DOM
// Raw HTML stays text. Links keep their address in data-href, never in href,
// so nothing in the field navigates; images show as their alt text.
const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const parser = new Marked({
  renderer: {
    html: ({ text }) => escapeHtml(text),
    link({ href, tokens }) {
      return `<a data-href="${escapeHtml(href)}">${this.parser.parseInline(tokens)}</a>`
    },
    image: ({ href, text }) => `<span class="composer-image" contenteditable="false" data-src="${escapeHtml(href)}" data-alt="${escapeHtml(text)}">${escapeHtml(text || href)}</span>`,
  },
})

// Markdown as nodes for the field. Whitespace between blocks is dropped,
// since the field keeps white space as typed.
const fragmentOf = (markdown: string, isInline: boolean): DocumentFragment => {
  const template = document.createElement('template')

  template.innerHTML = isInline ? (parser.parseInline(markdown, { async: false }) as string) : (parser.parse(markdown, { async: false }) as string)
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE && (child.textContent ?? '').trim() === '' && child.parentNode !== null && isBlockParent(child.parentNode)) {
        child.remove()
      } else if (child.nodeName === 'PRE') {
        continue
      } else {
        walk(child)
      }
    }
  }

  walk(template.content)
  // marked ends a paragraph's text without the newline it read; trim the last.
  template.content.querySelectorAll('p, li, td, th, h1, h2, h3, h4, h5, h6').forEach(block => {
    const last = block.lastChild

    if (last?.nodeType === Node.TEXT_NODE) {
      last.textContent = (last.textContent ?? '').replace(/\n+$/, '')
    }
  })

  return template.content
}

const BLOCKS = new Set(['P', 'DIV', 'UL', 'OL', 'LI', 'PRE', 'BLOCKQUOTE', 'TABLE', 'THEAD', 'TBODY', 'TR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR'])
const isBlockParent = (node: Node): boolean => node.nodeType === Node.DOCUMENT_FRAGMENT_NODE || ['UL', 'OL', 'BLOCKQUOTE', 'TABLE', 'THEAD', 'TBODY', 'TR'].includes(node.nodeName)

// ---------------------------------------------------------------- The field's DOM back to Markdown
// U+200B holds the caret where an empty text node would not; it is never sent.
const CARET = '\u200b'

const inlineOf = (node: Node): string => {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').replaceAll(CARET, '').replace(/\u00a0/g, ' ')
  }

  if (!(node instanceof HTMLElement)) {
    return ''
  }

  const inner = Array.from(node.childNodes).map(inlineOf).join('')
  const wrap = (mark: string) => (inner.trim() === '' ? inner : `${mark}${inner}${mark}`)

  switch (node.tagName) {
    case 'STRONG':
    case 'B':
      return wrap('**')
    case 'EM':
    case 'I':
      return wrap('*')
    case 'DEL':
    case 'S':
      return wrap('~~')
    case 'CODE':
      return inner === '' ? '' : `\`${inner}\``
    case 'A':
      return `[${inner}](${node.dataset.href ?? node.getAttribute('href') ?? ''})`
    case 'SPAN':
      return node.dataset.src === undefined ? inner : `![${node.dataset.alt ?? ''}](${node.dataset.src})`
    case 'BR':
      return '\n'
    default:
      return BLOCKS.has(node.tagName) ? blocksOf(node) : inner
  }
}

const indent = (text: string, by: string): string => text.replace(/\n(?=.)/g, `\n${by}`)

const listOf = (list: HTMLElement): string =>
  Array.from(list.children)
    .map((item, at) => {
      const mark = list.tagName === 'OL' ? `${at + 1}. ` : '- '

      return `${mark}${indent(blocksOf(item).replace(/^\n+|\n+$/g, ''), ' '.repeat(mark.length))}`
    })
    .join('\n')

const tableOf = (table: HTMLElement): string => {
  const rows = Array.from(table.querySelectorAll('tr')).map(row => `| ${Array.from(row.children).map(cell => inlineOf(cell).replace(/\|/g, '\\|')).join(' | ')} |`)
  const width = table.querySelector('tr')?.children.length ?? 0

  return [rows[0], `|${' --- |'.repeat(width)}`, ...rows.slice(1)].join('\n')
}

// A block element's Markdown, with newlines around it: one for a line, two
// for a paragraph or any other block Markdown needs a blank line around.
const blockOf = (node: HTMLElement): string => {
  switch (node.tagName) {
    case 'DIV':
      return `\n${blocksOf(node)}\n`
    case 'P':
      return `\n\n${blocksOf(node)}\n\n`
    case 'UL':
    case 'OL':
      return `\n\n${listOf(node)}\n\n`
    case 'PRE':
      return `\n\n\`\`\`\n${(node.textContent ?? '').replace(/\n$/, '')}\n\`\`\`\n\n`
    case 'BLOCKQUOTE':
      return `\n\n${blocksOf(node).replace(/^\n+|\n+$/g, '').replace(/^/gm, '> ')}\n\n`
    case 'TABLE':
      return `\n\n${tableOf(node)}\n\n`
    case 'HR':
      return '\n\n---\n\n'
    default:
      return /^H[1-6]$/.test(node.tagName) ? `\n\n${'#'.repeat(Number(node.tagName[1]))} ${blocksOf(node)}\n\n` : blocksOf(node)
  }
}

const blocksOf = (node: Node): string => Array.from(node.childNodes).map(child => (child instanceof HTMLElement && BLOCKS.has(child.tagName) && child.tagName !== 'LI' ? blockOf(child) : inlineOf(child))).join('')

// The field's value: its DOM as Markdown.
export const toMarkdown = (root: Node): string =>
  blocksOf(root)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '')

// ---------------------------------------------------------------- Live shortcuts
// Each closing mark, checked against the text just before the caret.
const INLINE: { pattern: RegExp; tag: string; href?: (match: RegExpMatchArray) => string }[] = [
  { pattern: /\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, tag: 'strong' },
  { pattern: /(?<!\*)\*([^*\s](?:[^*]*[^*\s])?)\*$/, tag: 'em' },
  { pattern: /`([^`]+)`$/, tag: 'code' },
  { pattern: /\[([^\]]+)\]\(([^)\s]+)\)$/, tag: 'a', href: match => match[2] ?? '' },
]

const selectionIn = (root: HTMLElement): Range | null => {
  const selection = root.ownerDocument.getSelection()

  if (selection === null || selection.rangeCount === 0) {
    return null
  }

  const range = selection.getRangeAt(0)

  return root.contains(range.startContainer) ? range : null
}

const putCaret = (node: Node, offset: number) => {
  const selection = node.ownerDocument?.getSelection()
  const range = node.ownerDocument!.createRange()

  range.setStart(node, offset)
  range.collapse(true)
  selection?.removeAllRanges()
  selection?.addRange(range)
}

// A text node to type into after `node`, so typing goes on unformatted.
const caretAfter = (node: Node) => {
  const next = node.ownerDocument!.createTextNode(CARET)

  node.parentNode?.insertBefore(next, node.nextSibling)
  putCaret(next, 1)
}

const formatInline = (text: Text, offset: number): boolean => {
  const before = (text.textContent ?? '').slice(0, offset)

  for (const rule of INLINE) {
    const match = before.match(rule.pattern)

    if (match === null || match.index === undefined) {
      continue
    }

    const after = text.splitText(offset)
    const marked = text.splitText(match.index)
    const element = text.ownerDocument.createElement(rule.tag)

    element.textContent = match[1] ?? ''
    if (rule.href !== undefined) {
      element.dataset.href = rule.href(match)
    }
    marked.replaceWith(element)
    if ((after.textContent ?? '') === '') {
      after.remove()
    }
    caretAfter(element)

    return true
  }

  return false
}

// Whether `node` is in an element matching `selector` inside the field (the
// field itself may sit in a list item of the page).
const within = (root: HTMLElement, node: Node, selector: string): boolean => {
  const found = (node instanceof HTMLElement ? node : node.parentElement)?.closest(selector)

  return found != null && found !== root && root.contains(found)
}

// The block a node's line belongs to: its list item, line or paragraph, or the field.
const blockAround = (root: HTMLElement, node: Node): HTMLElement => {
  let at: Node | null = node.parentNode

  while (at !== null && at !== root && !(at instanceof HTMLElement && BLOCKS.has(at.tagName))) {
    at = at.parentNode
  }

  return at instanceof HTMLElement ? at : root
}

const isBlank = (node: Node): boolean => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').replaceAll(CARET, '') === ''
const endsLine = (node: Node): boolean => node.nodeName === 'BR' || (node instanceof HTMLElement && BLOCKS.has(node.tagName)) || (node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').endsWith('\n'))

// The nodes of the line `text` starts, or null when it does not start one.
const lineFrom = (root: HTMLElement, text: Text): Node[] | null => {
  const block = blockAround(root, text)

  if (within(root, block, 'li, pre, blockquote, table')) {
    return null
  }

  for (let at: Node = text; at !== block; at = at.parentNode!) {
    let previous = at.previousSibling

    while (previous !== null && isBlank(previous)) {
      previous = previous.previousSibling
    }
    if (previous !== null && !endsLine(previous)) {
      return null
    }
  }

  if (block !== root) {
    return [block]
  }

  const nodes: Node[] = []

  for (let at: Node | null = text; at !== null && at.nodeName !== 'BR' && !(at instanceof HTMLElement && BLOCKS.has(at.tagName)); at = at.nextSibling) {
    const breakAt = at.nodeType === Node.TEXT_NODE ? (at.textContent ?? '').indexOf('\n') : -1

    if (breakAt !== -1) {
      // The line ends inside this text: the newline goes, the list item ends it.
      const rest = (at as Text).splitText(breakAt)

      rest.textContent = (rest.textContent ?? '').slice(1)
      nodes.push(at)
      break
    }
    nodes.push(at)
  }

  return nodes
}

// `- ` or `1. ` at the start of a line starts a list.
const startList = (root: HTMLElement, typed: Text, offset: number): boolean => {
  const match = (typed.textContent ?? '').slice(0, offset).match(/(?:^|\n)\u200b*([-*] |1\. )$/)

  if (match === null || match.index === undefined) {
    return false
  }

  // A line that starts inside the text node gets a node of its own.
  const lineAt = match[0].startsWith('\n') ? match.index + 1 : 0
  const text = lineAt === 0 ? typed : typed.splitText(lineAt)
  const line = lineFrom(root, text)

  if (line === null) {
    return false
  }

  const kind = match[1]!.startsWith('1') ? 'OL' : 'UL'

  text.textContent = (text.textContent ?? '').slice(offset - lineAt) || CARET
  const document = root.ownerDocument
  const item = document.createElement('li')
  const first = line[0]!
  let previous = first.previousSibling

  while (previous !== null && isBlank(previous)) {
    previous = previous.previousSibling
  }
  const list = previous?.nodeName === kind ? (previous as HTMLElement) : document.createElement(kind)

  if (list !== previous) {
    first.parentNode!.insertBefore(list, first)
  }

  if (line.length === 1 && line[0] instanceof HTMLElement) {
    item.append(...Array.from(line[0].childNodes))
    line[0].remove()
  } else {
    item.append(...line)
  }

  // The line break that ended the line now ends the list item.
  if (list.nextSibling?.nodeName === 'BR') {
    list.nextSibling.remove()
  }
  list.append(item)
  putCaret(text, text.textContent === CARET ? 1 : 0)

  return true
}

// Enter: a new list item in a list (leaving it from an empty one), else a new line.
const newLine = (root: HTMLElement) => {
  const range = selectionIn(root)

  if (range === null) {
    return
  }

  range.deleteContents()
  const document = root.ownerDocument
  const at = range.startContainer
  const item = within(root, at, 'li') ? (at instanceof HTMLElement ? at : at.parentElement)!.closest('li') : null

  if (item !== null) {
    if ((item.textContent ?? '').replaceAll(CARET, '').trim() === '') {
      const list = item.parentElement!
      const line = document.createTextNode(CARET)

      item.remove()
      list.after(line)
      if (list.children.length === 0) {
        list.remove()
      }
      putCaret(line, 1)

      return
    }

    const rest = document.createRange()

    rest.setStart(range.startContainer, range.startOffset)
    rest.setEndAfter(item.lastChild ?? item)
    const next = document.createElement('li')

    next.append(rest.extractContents())
    if ((next.textContent ?? '') === '') {
      next.append(document.createTextNode(CARET))
    }
    item.after(next)
    putCaret(next.firstChild!, next.firstChild!.textContent === CARET ? 1 : 0)

    return
  }

  const lineBreak = document.createTextNode('\n')

  range.insertNode(lineBreak)
  // A newline that ends the field shows no line until something follows it.
  const holder = document.createTextNode(CARET)

  lineBreak.after(holder)
  putCaret(holder, 1)
}

// Ctrl/Cmd+B and Ctrl/Cmd+I: wrap the selection, unwrap it when already
// formatted, or with nothing selected, type formatted from here (or stop).
const toggle = (root: HTMLElement, tag: 'strong' | 'em') => {
  const range = selectionIn(root)

  if (range === null) {
    return
  }

  const start = range.startContainer
  const marks = tag === 'strong' ? 'strong, b' : 'em, i'
  const inside = within(root, start, marks) ? (start instanceof HTMLElement ? start : start.parentElement)!.closest(marks) : null
  const isFormatted = inside != null && inside.contains(range.endContainer)

  if (isFormatted && !range.collapsed) {
    const parent = inside.parentNode!
    const first = inside.firstChild
    const last = inside.lastChild

    inside.replaceWith(...Array.from(inside.childNodes))
    if (first !== null && last !== null) {
      range.setStartBefore(first)
      range.setEndAfter(last)
    }
    parent.normalize?.()

    return
  }

  if (isFormatted) {
    caretAfter(inside)

    return
  }

  const element = root.ownerDocument.createElement(tag)

  if (range.collapsed) {
    element.textContent = CARET
    range.insertNode(element)
    putCaret(element.firstChild!, 1)

    return
  }

  element.append(range.extractContents())
  range.insertNode(element)
  range.selectNodeContents(element)
}

// ---------------------------------------------------------------- Attachments
// Where a composer keeps the files pasted or dropped into it, and where each
// opens: the run the field belongs to gives it. Without one, a composer takes
// no files.
export type ComposerFiles = {
  attach: (file: File) => Promise<Attachment | { error: string }>
  hrefOf: (attachment: Attachment) => string
}

export const ComposerFilesContext = React.createContext<ComposerFiles | null>(null)

// The thumbnails above the text: each opens its file on a click or Enter,
// and its x, shown on hover or focus, or Delete or Backspace, removes it.
function Thumbnails({ label, attachments, files, isDisabled, onRemove }: {
  label: string
  attachments: Attachment[]
  files: ComposerFiles
  isDisabled: boolean
  onRemove: (at: number, isByKey: boolean) => void
}) {
  return (
    <ul className="composer-files" aria-label={`Attachments to ${label}`}>
      {attachments.map((file, at) => {
        const href = files.hrefOf(file)

        return (
          <li key={file.id} className="composer-file">
            <a
              className="composer-thumb"
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              title={file.name}
              aria-keyshortcuts="Delete Backspace"
              onKeyDown={event => {
                if (!isDisabled && (event.key === 'Delete' || event.key === 'Backspace')) {
                  event.preventDefault()
                  onRemove(at, true)
                }
              }}
            >
              {isImageType(file.type) ? (
                <img src={href} alt="" />
              ) : (
                <span className="composer-doc" aria-hidden="true">
                  {file.id.split('.').at(-1)?.toUpperCase()}
                </span>
              )}
              <span className="composer-file-name">{file.name}</span>
            </a>
            {/* Shown on hover or focus; the keyboard removes with Delete. */}
            <button type="button" className="composer-remove" tabIndex={-1} disabled={isDisabled} aria-label={`Remove ${file.name}`} onClick={() => onRemove(at, false)}>
              ×
            </button>
          </li>
        )
      })}
    </ul>
  )
}

// ---------------------------------------------------------------- The component
const LINES = { min: 1, max: 10 }

export type ComposerProps = {
  // The field's accessible name.
  label: string
  placeholder?: string
  // The Markdown shown. A change from outside (a choice chip, a draft)
  // replaces what the field holds; the user's typing comes back through onChange.
  value: string
  onChange: (markdown: string) => void
  // Enter sends (Shift+Enter starts a new line); without it Enter is a new line.
  onSend?: () => void
  maxLength?: number
  isDisabled?: boolean
  isHidden?: boolean
  className?: string
  // The files pasted or dropped so far, shown as thumbnails above the text.
  // Given with `onAttachmentsChange`, inside a ComposerFilesContext, the
  // field takes files; otherwise only text.
  attachments?: Attachment[]
  onAttachmentsChange?: (attachments: Attachment[]) => void
}

export const Composer = React.forwardRef<HTMLDivElement, ComposerProps>(function Composer(
  { label, placeholder, value, onChange, onSend, maxLength, isDisabled = false, isHidden = false, className, attachments, onAttachmentsChange },
  ref,
) {
  const box = React.useRef<HTMLDivElement | null>(null)
  const thumbs = React.useRef<HTMLDivElement | null>(null)
  const shown = React.useRef<string | null>(null)
  const [isEmpty, setEmpty] = React.useState(value.trim() === '')
  const context = React.useContext(ComposerFilesContext)
  const files = attachments !== undefined && onAttachmentsChange !== undefined ? context : null
  // The files as last given or kept, for uploads that end after a render.
  const kept = React.useRef(attachments ?? [])
  const [pending, setPending] = React.useState(0)
  const [refused, setRefused] = React.useState<string | null>(null)

  kept.current = attachments ?? []

  // Each file is kept in turn; one that can't be is told, the rest still go.
  const take = async (list: readonly File[]) => {
    if (files === null || onAttachmentsChange === undefined || isDisabled) {
      return
    }

    setRefused(null)
    for (const file of list) {
      const problem = attachmentProblem(file.name, file.size)

      if (problem !== null) {
        setRefused(problem)
        continue
      }

      setPending(count => count + 1)
      const result = await files.attach(file)

      setPending(count => count - 1)
      if ('error' in result) {
        setRefused(result.error)
      } else {
        kept.current = [...kept.current, result]
        onAttachmentsChange(kept.current)
      }
    }
  }

  const remove = (at: number, isByKey: boolean) => {
    const next = kept.current.filter((_, index) => index !== at)

    kept.current = next
    onAttachmentsChange?.(next)
    // A thumbnail removed from the keyboard hands focus to the next, or the text.
    if (isByKey) {
      requestAnimationFrame(() => {
        const left = thumbs.current?.querySelectorAll<HTMLElement>('.composer-thumb') ?? []

        ;(left[Math.min(at, left.length - 1)] ?? box.current)?.focus()
      })
    }
  }

  React.useImperativeHandle(ref, () => box.current!, [])

  // The field shows `value` unless it already does: the caret never jumps
  // while the user types, and a value set from outside replaces the text.
  React.useLayoutEffect(() => {
    const root = box.current

    if (root !== null && value !== shown.current) {
      root.replaceChildren(fragmentOf(value, false))
      shown.current = value
      setEmpty(value.trim() === '')
    }
  }, [value])

  const emit = () => {
    const root = box.current

    if (root === null) {
      return
    }

    const markdown = toMarkdown(root)

    shown.current = markdown
    setEmpty(markdown === '')
    onChange(markdown)
  }

  const onInput = (event: React.FormEvent<HTMLDivElement>) => {
    const root = event.currentTarget
    const range = selectionIn(root)

    if (range?.collapsed && range.startContainer.nodeType === Node.TEXT_NODE && !within(root, range.startContainer, 'code, pre')) {
      const text = range.startContainer as Text
      const typed = text.textContent ?? ''
      let offset = range.startOffset

      // Once something is typed beside it, the caret holder goes.
      if (typed.includes(CARET) && typed !== CARET) {
        offset -= typed.slice(0, offset).split(CARET).length - 1
        text.textContent = typed.replaceAll(CARET, '')
        putCaret(text, offset)
      }

      formatInline(text, offset) || startList(root, text, offset)
    }

    emit()
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const root = event.currentTarget
    const isMod = event.ctrlKey || event.metaKey

    if (isMod && !event.altKey && (event.key === 'b' || event.key === 'i')) {
      event.preventDefault()
      toggle(root, event.key === 'b' ? 'strong' : 'em')
      emit()
    } else if (event.key === 'Enter' && !isMod) {
      event.preventDefault()
      if (onSend !== undefined && !event.shiftKey) {
        onSend()
      } else {
        newLine(root)
        emit()
      }
    }
  }

  // Pasted Markdown is formatted at once: one line inline, more as blocks.
  const onPaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    const root = event.currentTarget
    const pasted = Array.from(event.clipboardData.files ?? [])

    event.preventDefault()
    // Images and documents become attachments.
    if (pasted.length > 0) {
      void take(pasted)

      return
    }

    const text = event.clipboardData.getData('text/plain')
    const range = selectionIn(root)
    if (text === '' || range === null) {
      return
    }

    const isCode = within(root, range.startContainer, 'code, pre')
    const fragment = isCode ? root.ownerDocument.createDocumentFragment() : fragmentOf(text, !text.includes('\n'))

    if (isCode) {
      fragment.append(text)
    }
    const last = fragment.lastChild

    range.deleteContents()
    range.insertNode(fragment)
    if (last !== null) {
      caretAfter(last)
    }
    emit()
  }

  // Typing past the limit is refused, so the value never outgrows it.
  const onBeforeInput = (event: React.FormEvent<HTMLDivElement>) => {
    const inputType = (event.nativeEvent as InputEvent).inputType ?? ''

    if (maxLength !== undefined && inputType.startsWith('insert') && toMarkdown(event.currentTarget).length >= maxLength) {
      event.preventDefault()
    }
  }

  const field = (
    <div
      ref={box}
      className={`composer md ${className ?? ''}`}
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      aria-placeholder={placeholder}
      aria-disabled={isDisabled || undefined}
      contentEditable={!isDisabled}
      suppressContentEditableWarning
      tabIndex={isDisabled ? -1 : 0}
      hidden={isHidden}
      data-empty={isEmpty ? '' : undefined}
      data-placeholder={placeholder}
      style={{ minHeight: `calc(${LINES.min}lh + 14px)`, maxHeight: `calc(${LINES.max}lh + 14px)`, overflowY: 'auto' }}
      onInput={onInput}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onBeforeInput={onBeforeInput}
      onDrop={event => {
        event.preventDefault()
        void take(Array.from(event.dataTransfer.files ?? []))
      }}
    />
  )

  // One shape with or without files, so the field is never made anew when
  // the run that takes them arrives.
  return (
    <div className="composer-wrap" ref={thumbs} hidden={isHidden}>
      {files !== null && kept.current.length > 0 && <Thumbnails label={label} attachments={kept.current} files={files} isDisabled={isDisabled} onRemove={remove} />}
      {field}
      {pending > 0 && (
        <p className="muted small composer-note" role="status">
          Attaching…
        </p>
      )}
      {refused !== null && (
        <p className="composer-refused small" role="alert">
          {refused}
        </p>
      )}
    </div>
  )
})
