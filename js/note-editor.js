// The Home page's Note editor: formatting shows in place and the Note is kept as marker text
// (docs/adr/0003-formatting-as-markers-in-the-note.md) in the form's note field.
//
// The editor owns its content as a model, text plus the formats of each UTF-16 unit, and redraws
// the DOM from it. Typing, line breaks, paste and formatting go through the model; deletes and IME
// composition are left to the browser and read back. After every change the model is normalised
// through the Note format, so the editor always shows exactly what the receiver will see.

import { parse, serialize, countCharacters, pairClosedAt, sameFormats, MARKERS, FORMATS, PLAIN, NOTE_LIMIT } from './note-format.js'
import { noteNodes, FORMAT_OF_TAG } from './note-view.js'

const graphemes = new Intl.Segmenter()

export function attachNoteEditor(form) {
  const editor = form.querySelector('.note-editor')
  const field = form.elements.note
  const counter = form.querySelector('.note-count')
  const buttons = form.querySelectorAll('[data-format]')
  let model = { text: '', formats: [] }
  const history = { undo: [], redo: [] }
  // Formats for the next typed text, set by a button or shortcut with nothing selected, at offset `at`
  let pending = null

  // Typing, line breaks and paste go through the model; the browser's own formatting is refused
  editor.addEventListener('beforeinput', (event) => {
    const { inputType } = event
    if (inputType === 'insertText' || inputType === 'insertReplacementText') {
      event.preventDefault()
      insert(event.data ?? event.dataTransfer?.getData('text/plain') ?? '')
    } else if (inputType === 'insertParagraph' || inputType === 'insertLineBreak') {
      event.preventDefault()
      insert('\n')
    } else if (inputType.startsWith('insertFrom')) {
      // Paste and drop bring only their plain text
      event.preventDefault()
      insert(event.dataTransfer?.getData('text/plain') ?? '', PLAIN)
    } else if (inputType === 'historyUndo' || inputType === 'historyRedo') {
      event.preventDefault()
      step(inputType === 'historyUndo' ? history.undo : history.redo, inputType === 'historyUndo' ? history.redo : history.undo)
    } else if (inputType.startsWith('format')) {
      event.preventDefault()
    }
  })

  // The editor keeps its own history, since redrawing from the model clears the browser's
  editor.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return
    const key = event.key.toLowerCase()
    if (key === 'b' && !event.shiftKey) toggle('bold')
    else if (key === 'i' && !event.shiftKey) toggle('italic')
    else if (key === 'x' && event.shiftKey) toggle('strike')
    else if (key === 'z' && !event.shiftKey) step(history.undo, history.redo)
    else if ((key === 'z' && event.shiftKey) || key === 'y') step(history.redo, history.undo)
    else return
    event.preventDefault()
  })

  // Deletes, composition and drag-moves are done by the browser; read the result back,
  // undoing it instead if it would take the Note over the limit
  editor.addEventListener('input', (event) => {
    if (!event.isComposing) readBack()
  })
  editor.addEventListener('compositionend', readBack)

  field.addEventListener('focus', () => editor.focus())

  for (const button of buttons) {
    // Keep focus, and so the selection, in the editor
    button.addEventListener('mousedown', (event) => event.preventDefault())
    button.addEventListener('click', () => toggle(button.dataset.format))
  }
  document.addEventListener('selectionchange', () => {
    if (editor.contains(getSelection().anchorNode)) showPressed()
  })

  // Editable only once everything above is listening
  commit(model, [0, 0], { record: false })
  editor.contentEditable = 'true'

  function readBack() {
    const read = readEditor()
    if (countCharacters(serialize(toLines(read))) > NOTE_LIMIT) commit(model, caretAtEnd(), { record: false })
    else commit(read, selectionOrEnd())
  }

  function insert(text, formats) {
    const [start, end] = selectionOrEnd()
    const inserted = fitting(text.replace(/\r\n?/g, '\n'), start, end)
    if (!inserted) return
    const next = splice(model, start, end, inserted, formats ?? (inserted === '\n' ? PLAIN : activeFormats(start, start)))
    const caret = start + inserted.length
    pending = null
    commit(next, [caret, caret])
    // The conversion is its own step, so undoing it straight away brings the literal markers back
    const converted = MARKERS[inserted] && convertPair(next, caret)
    if (converted) {
      // Like chat apps, what's typed after a converted pair is no longer in its format
      pending = { at: caret - 2, formats: { ...formatsBefore(converted, caret - 2), [MARKERS[inserted]]: false } }
      commit(converted, [caret - 2, caret - 2])
    }
  }

  // As much of the text as fits in the Note in place of [start, end), cut at a character boundary
  function fitting(text, start, end) {
    const kept = splice(model, start, end, '', PLAIN)
    const room = NOTE_LIMIT - countCharacters(serialize(toLines(kept)))
    return [...graphemes.segment(text)].slice(0, Math.max(room, 0)).map(({ segment }) => segment).join('')
  }

  // With a selection, flips the format across it; with none, flips it for the next typed text
  function toggle(format) {
    const [start, end] = selectionOrEnd()
    const on = !activeFormats(start, end)[format]
    if (start === end) {
      pending = { at: start, formats: { ...activeFormats(start, end), [format]: on } }
      showPressed()
      return
    }
    const formats = model.formats.map((own, i) => (i >= start && i < end && model.text[i] !== '\n' ? { ...own, [format]: on } : own))
    commit({ text: model.text, formats }, [start, end])
  }

  // The formats in force at the caret, or shared by every character selected
  function activeFormats(start, end) {
    if (start === end) return pending?.at === start ? pending.formats : formatsBefore(model, start)
    const chosen = model.formats.slice(start, end).filter((own, i) => model.text[start + i] !== '\n')
    return Object.fromEntries(FORMATS.map((format) => [format, chosen.length > 0 && chosen.every((own) => own[format])]))
  }

  function showPressed() {
    const active = activeFormats(...selectionOrEnd())
    for (const button of buttons) button.setAttribute('aria-pressed', String(active[button.dataset.format]))
  }

  // Moves one step from one history stack to the other
  function step(from, to) {
    const previous = from.pop()
    if (!previous) return
    to.push(snapshot())
    commit(previous.model, previous.range, { record: false })
  }

  function snapshot() {
    return { model, range: selectionOrEnd() }
  }

  function commit(next, [start, end], { record = true } = {}) {
    if (record) {
      history.undo.push(snapshot())
      history.redo = []
    }
    model = normalise(next)
    render()
    if (document.activeElement === editor) select(start, end)
    const note = serialize(toLines(model))
    field.value = note.trim() ? note : ''
    const count = countCharacters(note)
    counter.textContent = `${count}/${NOTE_LIMIT}`
    counter.toggleAttribute('data-full', count >= NOTE_LIMIT)
    field.dispatchEvent(new Event('input', { bubbles: true }))
    showPressed()
  }

  function render() {
    const nodes = noteNodes(toLines(model))
    // A trailing line break only shows (and takes the caret) with something after it
    if (model.text.endsWith('\n')) nodes.push(document.createElement('br'))
    editor.replaceChildren(...nodes)
  }

  function readEditor() {
    let text = ''
    const formats = []
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeName === 'BR' && walker.nextNode()) {
        walker.previousNode()
        text += '\n'
        formats.push(PLAIN)
      } else if (node.nodeType === Node.TEXT_NODE) {
        const own = formatsOf(node)
        text += node.data
        for (let i = 0; i < node.data.length; i++) formats.push(own)
      }
    }
    return { text, formats }
  }

  function formatsOf(node) {
    const formats = { ...PLAIN }
    for (let element = node.parentElement; element !== editor; element = element.parentElement) {
      if (FORMAT_OF_TAG[element.nodeName]) formats[FORMAT_OF_TAG[element.nodeName]] = true
    }
    return formats
  }

  function selectionOrEnd() {
    return selection() ?? caretAtEnd()
  }

  function caretAtEnd() {
    return [model.text.length, model.text.length]
  }

  // The selection as text offsets into the editor, or null when it's elsewhere
  function selection() {
    const current = getSelection()
    if (!current.rangeCount || !editor.contains(current.anchorNode)) return null
    const range = current.getRangeAt(0)
    return [offsetOf(range.startContainer, range.startOffset), offsetOf(range.endContainer, range.endOffset)]
  }

  function offsetOf(node, offset) {
    const before = document.createRange()
    before.setStart(editor, 0)
    before.setEnd(node, offset)
    return before.toString().length
  }

  function select(start, end) {
    const range = document.createRange()
    range.setStart(...pointAt(start))
    range.setEnd(...pointAt(end))
    getSelection().removeAllRanges()
    getSelection().addRange(range)
  }

  function pointAt(offset) {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
    let last = null
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (offset <= node.data.length) return [node, offset]
      offset -= node.data.length
      last = node
    }
    return last ? [last, last.data.length] : [editor, 0]
  }
}

// When the marker just typed before the caret closes a pair, by the same rules the Note is read
// with, the pair's markers go and the text between them takes the format
function convertPair(model, caret) {
  const { text } = model
  const close = caret - 1
  const lineStart = text.lastIndexOf('\n', close - 1) + 1
  const lineEnd = text.indexOf('\n', caret)
  const found = pairClosedAt(text.slice(lineStart, lineEnd === -1 ? undefined : lineEnd), close - lineStart)
  if (found === -1) return null
  const open = lineStart + found
  const format = MARKERS[text[close]]
  const formats = model.formats.map((own, i) => (i > open && i < close ? { ...own, [format]: true } : own))
  return {
    text: text.slice(0, open) + text.slice(open + 1, close) + text.slice(caret),
    formats: [...formats.slice(0, open), ...formats.slice(open + 1, close), ...formats.slice(caret)],
  }
}

function splice(model, start, end, text, formats) {
  return {
    text: model.text.slice(0, start) + text + model.text.slice(end),
    formats: [...model.formats.slice(0, start), ...Array.from({ length: text.length }, () => formats), ...model.formats.slice(end)],
  }
}

// New text takes the formats of the character before it on the same line
function formatsBefore(model, offset) {
  return offset > 0 && model.text[offset - 1] !== '\n' ? model.formats[offset - 1] : PLAIN
}

function normalise(model) {
  return fromLines(parse(serialize(toLines(model))))
}

function toLines(model) {
  const lines = [[]]
  for (let i = 0; i < model.text.length; i++) {
    if (model.text[i] === '\n') {
      lines.push([])
      continue
    }
    const line = lines.at(-1)
    const last = line.at(-1)
    const formats = model.formats[i]
    if (last && sameFormats(last, formats)) last.text += model.text[i]
    else line.push({ text: model.text[i], ...PLAIN, ...formats })
  }
  return lines
}

function fromLines(lines) {
  const text = lines.map((line) => line.map((run) => run.text).join('')).join('\n')
  const formats = lines.flatMap((line, i) => [
    ...(i ? [PLAIN] : []),
    ...line.flatMap(({ text, ...formats }) => Array.from({ length: text.length }, () => formats)),
  ])
  return { text, formats }
}
