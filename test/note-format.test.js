import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parse, serialize, countCharacters, pairClosedAt, NOTE_LIMIT } from '../js/note-format.js'
import { run } from './formatted.js'


test('a plain Note is one line of unformatted text', () => {
  assert.deepEqual(parse('meet me at noon'), [[run('meet me at noon')]])
})

test('*, _ and ~ pairs make text bold, italic and struck through', () => {
  assert.deepEqual(parse('a *bold* move'), [[run('a '), run('bold', 'bold'), run(' move')]])
  assert.deepEqual(parse('_quietly_ now'), [[run('quietly', 'italic'), run(' now')]])
  assert.deepEqual(parse('not ~today~'), [[run('not '), run('today', 'strike')]])
})

test('markers that do not wrap a word stay as they are', () => {
  for (const note of ['2 * 3 * 4', 'snake_case_name', '* not bold*', '*not bold *', 'a ~~ b', '*', '**']) {
    assert.deepEqual(parse(note), [[run(note)]], note)
  }
})

test('a pair never spans lines', () => {
  assert.deepEqual(parse('*one\ntwo*'), [[run('*one')], [run('two*')]])
})

test('formats combine when their pairs nest', () => {
  assert.deepEqual(parse('*_both_* and ~*all ~ three*~'), [[
    run('both', 'bold', 'italic'),
    run(' and '),
    run('all ~ three', 'bold', 'strike'),
  ]])
})

test('a multi-line Note keeps its lines, including empty ones', () => {
  assert.deepEqual(parse('*hi*\n\nbye'), [[run('hi', 'bold')], [], [run('bye')]])
})

test('a backslash makes the next marker or backslash literal', () => {
  assert.deepEqual(parse('\\*not bold\\*'), [[run('*not bold*')]])
  assert.deepEqual(parse('*\\*starred\\**'), [[run('*starred*', 'bold')]])
  assert.deepEqual(parse('C:\\\\temp and a\\b'), [[run('C:\\temp and a\\b')]])
})

test('formatted lines are written back as markers', () => {
  assert.equal(serialize([[run('a '), run('bold', 'bold'), run(' move')]]), 'a *bold* move')
  assert.equal(serialize([[run('both', 'bold', 'italic'), run(' and '), run('gone', 'strike')]]), '*_both_* and ~gone~')
  assert.equal(serialize([[run('hi', 'bold')], [], [run('bye')]]), '*hi*\n\nbye')
})

test('a formatted Note survives writing and reading back', () => {
  const lines = [[run('see '), run('you', 'italic'), run(' at '), run('noon', 'bold', 'italic', 'strike')], [run('🌙 ok')]]
  assert.deepEqual(parse(serialize(lines)), lines)
})

test('literal markers are escaped only where they could pair up', () => {
  assert.equal(serialize([[run('*not bold*')]]), '\\*not bold\\*')
  assert.equal(serialize([[run('*starred*', 'bold')]]), '*\\*starred\\**')
  assert.equal(serialize([[run('2 * 3 * 4 and snake_case_name')]]), '2 * 3 * 4 and snake_case_name')
  assert.equal(serialize([[run('x\\'), run('y', 'bold')]]), 'x\\\\*y*')
})

test('any literal text survives writing and reading back', () => {
  for (const text of ['*not bold*', '_a_ ~b~ *c*', '\\*', '\\\\', 'a\\', '**', '*_*_', 'C:\\temp\\*x*']) {
    assert.deepEqual(parse(serialize([[run(text)]])), [[run(text)]], text)
  }
})

test('formatting that markers cannot express is widened to whole words and trimmed of spaces', () => {
  assert.equal(serialize([[run('h'), run('ell', 'bold'), run('o there')]]), '*hello* there')
  assert.equal(serialize([[run('say'), run(' hi ', 'italic'), run('now')]]), 'say _hi_ now')
  assert.equal(serialize([[run('a'), run(' ', 'strike'), run('b')]]), 'a b')
  assert.equal(serialize([[run('no'), run('!', 'bold')]]), '*no!*')
})

test('crossing formats are written as nested pairs', () => {
  const lines = [[run('one ', 'bold'), run('two', 'bold', 'italic'), run(' three', 'italic')]]
  assert.equal(serialize(lines), '*one _two_* _three_')
})

test('a format that starts inside another and outlasts it keeps its spaces', () => {
  assert.equal(serialize(parse('*one.*_*two* three_')), '*one.*_*two* three_')
})

test('writing back is stable once formatting has been normalised', () => {
  const awkward = [
    [run('h'), run('ell', 'bold'), run('o '), run('wor', 'italic', 'strike'), run('ld', 'strike')],
    [run('one ', 'bold'), run('two', 'bold', 'italic'), run(' three', 'italic'), run(' *x* ', 'strike')],
  ]
  const note = serialize(awkward)
  assert.equal(serialize(parse(note)), note)
})

// Seeded so a failure can be reproduced
function randomText(seed, length) {
  const alphabet = [...'ab1 *_~\\\n.!🌙👋🏽']
  let state = seed
  const next = () => (state = (Math.imul(state, 1103515245) + 12345) >>> 0) % alphabet.length
  return Array.from({ length }, () => alphabet[next()]).join('')
}

test('any text parses, and its formatting survives writing and reading back', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const note = randomText(seed, 30)
    const lines = parse(note)
    assert.deepEqual(parse(serialize(lines)), lines, JSON.stringify(note))
  }
})

test('any formatting keeps its text when written back', () => {
  const textOf = (lines) => lines.map((line) => line.map((r) => r.text).join('')).join('\n')
  for (let seed = 1; seed <= 500; seed++) {
    const words = randomText(seed, 30).split('\n').map((line) => [...line])
    const lines = words.map((chars, l) => chars.map((char, i) => run(char, ...['bold', 'italic', 'strike'].filter((_, f) => (seed * 7 + l * 5 + i * 3 + f) % 4 === 0))))
    const note = serialize(lines)
    assert.equal(textOf(parse(note)), textOf(lines), JSON.stringify(note))
    assert.equal(serialize(parse(note)), note, JSON.stringify(note))
  }
})

test('a Note is counted in characters as the receiver sees them', () => {
  assert.equal(countCharacters('meet me'), 7)
  assert.equal(countCharacters('*hi* _there_'), 8)
  assert.equal(countCharacters('\\*not bold\\*'), 10)
  assert.equal(countCharacters('🌙👋🏽👨‍👩‍👧'), 3)
  assert.equal(countCharacters('a\n\nb'), 4)
  assert.equal(countCharacters(''), 0)
})

test('a Note holds at most 60 characters', () => {
  assert.equal(NOTE_LIMIT, 60)
})

test('a marker that closes a pair is found with the same rules parse uses', () => {
  assert.equal(pairClosedAt('say *hi*', 7), 4)
  assert.equal(pairClosedAt('*a *b*', 5), 0)
  assert.equal(pairClosedAt('🌙 _x_', 5), 3)
  assert.equal(pairClosedAt('2 * 3 *', 6), -1)
  assert.equal(pairClosedAt('\\*a*', 4), -1)
})
