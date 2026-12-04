import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lock, unlock } from '../js/locked-note.js'

test('a Note locked with a Passcode unlocks with the same Passcode', async () => {
  const lockedNote = await lock('meet me at noon', 'hunter2')
  assert.equal(await unlock(lockedNote, 'hunter2'), 'meet me at noon')
})

for (const [name, note] of [
  ['emoji', 'secret 🗝️ café ✨'],
  ['multi-line', 'line one\nline two\r\n\tindented'],
  ['one character', 'x'],
]) {
  test(`a ${name} Note survives locking and unlocking`, async () => {
    assert.equal(await unlock(await lock(note, 'pass'), 'pass'), note)
  })
}

test('locking the same Note twice with the same Passcode gives different Locked Notes', async () => {
  const first = await lock('same note', 'same passcode')
  const second = await lock('same note', 'same passcode')
  assert.notEqual(first, second)
})

// Locked Note layout (ADR 0001): version | salt (8 bytes) | compression flag | scrambled bytes
const decode = (lockedNote) => Buffer.from(lockedNote, 'base64url')
const COMPRESSION_FLAG = 9

const longNote = 'All work and no play makes Jack a dull boy.\n'.repeat(50)

test('a repetitive long Note is compressed and still unlocks', async () => {
  const lockedNote = await lock(longNote, 'pass')
  assert.equal(decode(lockedNote)[COMPRESSION_FLAG], 1)
  assert.ok(decode(lockedNote).length < longNote.length / 4)
  assert.equal(await unlock(lockedNote, 'pass'), longNote)
})

test('a short Note is stored uncompressed', async () => {
  assert.equal(decode(await lock('hi', 'pass'))[COMPRESSION_FLAG], 0)
})

for (const [name, note] of [['short', 'meet me at noon'], ['long', longNote]]) {
  test(`a wrong Passcode unlocks a ${name} Note to gibberish without throwing`, async () => {
    const lockedNote = await lock(note, 'right passcode')
    const result = await unlock(lockedNote, 'wrong passcode')
    assert.equal(typeof result, 'string')
    assert.notEqual(result, note)
  })
}

test('a Locked Note is URL-safe, starts with version 1 and never contains the Passcode', async () => {
  for (const note of ['hi', longNote, 'secret 🗝️']) {
    const lockedNote = await lock(note, 'Passcode123')
    assert.match(lockedNote, /^[A-Za-z0-9_-]+$/)
    assert.equal(decode(lockedNote)[0], 1)
    assert.ok(!lockedNote.includes('Passcode123'))
  }
})

for (const [name, text] of [
  ['empty', ''],
  ['not base64url', 'abc+/def=='],
  ['too short', Buffer.from([1, 2, 3]).toString('base64url')],
  ['of an unknown version', Buffer.from([2, ...new Array(12).fill(7)]).toString('base64url')],
]) {
  test(`unlocking throws for a Locked Note that is ${name}`, async () => {
    await assert.rejects(unlock(text, 'pass'))
  })
}

test('a long Note that does not compress survives locking and unlocking', async () => {
  const note = Array.from({ length: 2000 }, (_, i) => String.fromCharCode(33 + ((i * 7919) % 94))).join('')
  assert.equal(await unlock(await lock(note, 'pass'), 'pass'), note)
})

test('unlocking throws for a Locked Note with an unknown compression flag', async () => {
  const bytes = decode(await lock('hi', 'pass'))
  bytes[COMPRESSION_FLAG] = 2
  await assert.rejects(unlock(bytes.toString('base64url'), 'pass'))
})
