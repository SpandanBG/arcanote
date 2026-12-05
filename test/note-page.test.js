import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { openBrowser } from './browser.js'
import { run } from './formatted.js'
import { lock } from '../js/locked-note.js'


let browser

before(async () => {
  browser = await openBrowser()
})

after(() => browser.close())

async function unlockNote(note, passcode, guess = passcode) {
  const page = await browser.open(`/note.html#${await lock(note, passcode)}`)
  await page.type('[name=passcode]', guess)
  await page.click('button[type=submit]')
  await page.waitFor(`!document.querySelector('pre').textContent.match(/^[A-Za-z0-9_-]+$/)`)
  return page
}

test('an unlocked Note shows the formatting the sender used', async () => {
  const page = await unlockNote('a *bold* _quiet_ ~old~ *_mix_*\nline two', 'swordfish')
  assert.deepEqual(await page.formatting('pre'), [
    [run('a '), run('bold', 'bold'), run(' '), run('quiet', 'italic'), run(' '), run('old', 'strike'), run(' '), run('mix', 'bold', 'italic')],
    [run('line two')],
  ])
})

const onlyFormattingElements = `[...document.querySelector('pre').querySelectorAll('*')].every((element) => ['STRONG', 'EM', 'S'].includes(element.tagName))`

test('markup in a Note is shown as text, never run', async () => {
  const note = '<img src=x onerror="document.title=1"> *<b>hi</b>*'
  const page = await unlockNote(note, 'swordfish')
  assert.equal(await page.evaluate(onlyFormattingElements), true)
  assert.deepEqual(await page.formatting('pre'), [[run('<img src=x onerror="document.title=1"> '), run('<b>hi</b>', 'bold')]])
})

test('escaped markers reach the receiver as plain characters', async () => {
  const page = await unlockNote('\\*not bold\\* and snake_case', 'swordfish')
  assert.deepEqual(await page.formatting('pre'), [[run('*not bold* and snake_case')]])
})

test('a wrong Passcode shows gibberish through the same formatting, without markup', async () => {
  const page = await unlockNote('a *bold* _quiet_ Note that is long enough to compress compress compress', 'swordfish', 'tuna')
  assert.notEqual(await page.evaluate(`document.querySelector('pre').textContent`), '')
  assert.equal(await page.evaluate(onlyFormattingElements), true)
})

test('a Secret link to a Note longer than 60 characters still unlocks in full', async () => {
  const note = 'This Note was written before Notes were limited to sixty characters, so it is long.'
  const page = await unlockNote(note, 'swordfish')
  assert.deepEqual(await page.formatting('pre'), [[run(note)]])
})

test('a Secret link without a Locked Note disables Unlock, but the Passcode can still be shown', async () => {
  const page = await browser.open('/note.html#')
  await page.waitFor(`document.querySelector('pre').textContent === 'This Secret link has no Locked Note'`)
  await page.waitFor(`document.querySelector('button[type=submit]').disabled`)
  assert.equal(await page.evaluate(`document.querySelector('button[aria-label="Show Passcode"]').disabled`), false)
})
