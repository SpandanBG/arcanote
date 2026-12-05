// Reads Note formatting from chat-style markers, as described in
// docs/adr/0003-formatting-as-markers-in-the-note.md.
// A formatted Note is a list of lines; each line is a list of runs { text, bold, italic, strike }.

export const MARKERS = { '*': 'bold', '_': 'italic', '~': 'strike' }
export const FORMATS = Object.values(MARKERS)
export const PLAIN = Object.fromEntries(FORMATS.map((format) => [format, false]))
const MARKER_OF = Object.fromEntries(Object.entries(MARKERS).map(([marker, format]) => [format, marker]))
const ESCAPABLE = [...Object.keys(MARKERS), '\\']

export const NOTE_LIMIT = 60

const graphemes = new Intl.Segmenter()

// Characters as the receiver sees them: an emoji is one, a line break is one, markers and escapes are free
export function countCharacters(note) {
  const text = parse(note).map((line) => line.map((run) => run.text).join('')).join('\n')
  return [...graphemes.segment(text)].length
}

export function parse(note) {
  return note.split('\n').map((line) => mergeRuns(parseLine(tokenize(line))))
}

export function serialize(lines) {
  return lines.map(serializeLine).join('\n')
}

function serializeLine(runs) {
  const cells = trimSpaces(runs.flatMap((run) => [...run.text].map((char) => ({ ...run, char }))))
  const breaks = cells.map(() => new Set()).concat(new Set())
  let tokens = markUp(cells, breaks)
  // A marker beside a word char wouldn't be read back as a marker. Separate it from the word by
  // closing and reopening an outer format there, or failing that widen its format over the word.
  let misread
  while ((misread = tokens.find((token, i) => isMisread(tokens, i)))) {
    const { format, at, opening } = misread
    const outer = FORMATS.find((other) => other !== format && cells[at - 1]?.[other] && cells[at]?.[other] && !breaks[at].has(other))
    if (outer) breaks[at].add(outer)
    else cells[opening ? at - 1 : at][format] = true
    tokens = markUp(cells, breaks)
  }
  return tokens.map((token, i) => (needsEscape(tokens, i) ? '\\' : '') + token.char).join('')
}

// The line's characters with markers added around formatted text. Pairs always nest: formats
// starting together open longest first, and when an outer format ends first (or must break),
// the formats inside it are closed and reopened at the next non-space.
function markUp(cells, breaks) {
  const open = []
  const tokens = []
  const marker = (format, at, opening) => tokens.push({ char: MARKER_OF[format], marker: true, format, at, opening })
  const spanEnd = (format, from) => {
    let end = from
    while (end < cells.length && cells[end][format]) end++
    return end
  }
  for (let i = 0; i <= cells.length; i++) {
    const wanted = i < cells.length ? FORMATS.filter((format) => cells[i][format]) : []
    // A format starting here that outlasts an open one goes outside it, so the open one closes and reopens inside
    const starting = i < cells.length && !isSpace(cells[i].char) && i > 0 && !isSpace(cells[i - 1].char)
    const outlast = starting ? Math.max(i, ...wanted.filter((format) => !open.includes(format)).map((format) => spanEnd(format, i))) : i
    let keep = 0
    while (
      keep < open.length && wanted.includes(open[keep]) && !breaks[i].has(open[keep]) && spanEnd(open[keep], i) >= outlast
    ) keep++
    while (open.length > keep) marker(open.pop(), i, false)
    if (i === cells.length) break
    if (!isSpace(cells[i].char)) {
      const opening = wanted.filter((format) => !open.includes(format)).sort((a, b) => spanEnd(b, i) - spanEnd(a, i))
      for (const format of opening) {
        marker(format, i, true)
        open.push(format)
      }
    }
    tokens.push({ char: cells[i].char, marker: false })
  }
  return tokens
}

function isMisread(tokens, i) {
  const token = tokens[i]
  if (!token.marker) return false
  return token.opening ? isWordChar(tokens[i - 1]?.char) : isWordChar(tokens[i + 1]?.char)
}

// A marker can't sit next to a space on its inner side, so formats lose their edge spaces
function trimSpaces(cells) {
  for (const format of FORMATS) {
    for (let i = 0; i < cells.length; i++) {
      const starts = cells[i][format] && !cells[i - 1]?.[format]
      if (!starts) continue
      let end = i
      while (end < cells.length && cells[end][format]) end++
      for (let from = i; from < end && isSpace(cells[from].char); from++) cells[from][format] = false
      for (let to = end - 1; to >= i && isSpace(cells[to].char); to--) cells[to][format] = false
      i = end - 1
    }
  }
  return cells
}

// A literal marker needs escaping only where it could open or close a pair, and a
// literal backslash only where it would otherwise escape the character after it
function needsEscape(tokens, i) {
  const { char, marker } = tokens[i]
  if (marker) return false
  if (char === '\\') return ESCAPABLE.includes(tokens[i + 1]?.char)
  return char in MARKERS && (opens(tokens, i) || closes(tokens, i))
}

// Where the pair closed by the marker at `close` (a UTF-16 offset in the line) opens, or -1 when it
// closes none: the same rules parse reads a Note with, so typing can format exactly as reading will
export function pairClosedAt(line, close) {
  const tokens = tokenize(line)
  const closing = tokens.findIndex((token) => token.index === close)
  if (closing === -1 || !markerAt(tokens, closing)) return -1
  for (let i = 0; i < closing; i++) {
    if (!markerAt(tokens, i) || !opens(tokens, i)) continue
    const pairEnd = findCloser(tokens, i, closing + 1)
    if (pairEnd === closing) return tokens[i].index
    if (pairEnd !== -1) i = pairEnd
  }
  return -1
}

// Each character of a line and its UTF-16 offset, with escaped ones marked literal so they never act as markers
function tokenize(line) {
  const tokens = []
  let index = 0
  const chars = [...line]
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === '\\' && ESCAPABLE.includes(chars[i + 1])) {
      tokens.push({ char: chars[++i], literal: true, index: index + 1 })
      index += 2
    } else {
      tokens.push({ char: chars[i], literal: false, index })
      index += chars[i].length
    }
  }
  return tokens
}

function parseLine(tokens) {
  const runs = []
  parseRange(tokens, 0, tokens.length, PLAIN, runs)
  return runs
}

// Formats tokens[start, end) under the given formats, appending runs
function parseRange(tokens, start, end, formats, runs) {
  let text = ''
  let i = start
  while (i < end) {
    const format = markerAt(tokens, i)
    const close = format && !formats[format] && opens(tokens, i) ? findCloser(tokens, i, end) : -1
    if (close === -1) {
      text += tokens[i++].char
      continue
    }
    runs.push({ text, ...formats })
    text = ''
    parseRange(tokens, i + 1, close, { ...formats, [format]: true }, runs)
    i = close + 1
  }
  runs.push({ text, ...formats })
}

// The nearest marker that can close the pair opened at tokens[open], with something in between
function findCloser(tokens, open, end) {
  for (let i = open + 2; i < end; i++) {
    if (markerAt(tokens, i) === markerAt(tokens, open) && closes(tokens, i)) return i
  }
  return -1
}

const markerAt = (tokens, i) => !tokens[i].literal && MARKERS[tokens[i].char]

// An opening marker starts a word: nothing word-like before it, no space after it
function opens(tokens, i) {
  return !isWordChar(tokens[i - 1]?.char) && i + 1 < tokens.length && !isSpace(tokens[i + 1].char)
}

// A closing marker ends a word: no space before it, nothing word-like after it
function closes(tokens, i) {
  return i > 0 && !isSpace(tokens[i - 1].char) && !isWordChar(tokens[i + 1]?.char)
}

const isWordChar = (char) => char !== undefined && /[\p{L}\p{N}]/u.test(char)
const isSpace = (char) => /\s/u.test(char)

function mergeRuns(runs) {
  const merged = []
  for (const run of runs) {
    if (!run.text) continue
    const last = merged.at(-1)
    if (last && sameFormats(last, run)) last.text += run.text
    else merged.push(run)
  }
  return merged
}

export const sameFormats = (a, b) => FORMATS.every((format) => a[format] === b[format])
