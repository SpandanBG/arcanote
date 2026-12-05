import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { openBrowser } from './browser.js'
import { lock } from '../js/locked-note.js'

const privacy = [
  'Your Note and Passcode never leave your device: everything happens in your browser, and nothing you write is sent to a server.',
  'Arcanote scrambles Notes, it doesn\'t encrypt them. Anyone with the link can guess the Passcode, so keep it to casual Notes.',
]
const footerSteps = `[...document.querySelectorAll('footer ol li')].map((step) => step.textContent.replace(/\\s+/g, ' ').trim())`
const footerText = `document.querySelector('footer').textContent.replace(/\\s+/g, ' ')`

let browser

before(async () => {
  browser = await openBrowser()
})

after(() => browser.close())

// A page once its footer's help and privacy note have both loaded
async function openWithFooter(path) {
  const page = await browser.open(path)
  await page.waitFor(`document.querySelectorAll('footer ol li').length > 0 && document.querySelector('footer').textContent.includes('casual Notes')`)
  return page
}

test('the Home page footer explains how to send a Note', async () => {
  const page = await openWithFooter('/')
  assert.deepEqual(await page.evaluate(footerSteps), [
    'Write your Note (up to 60 characters).',
    'Choose a Passcode.',
    'Tap or click “Generate Secret link”.',
    'Tap or click the link to copy it.',
    'Send it, with a hint to the Passcode: “Hey! Here\'s the tea. The passcode is your favourite colour.”',
  ])
  assert.ok((await page.evaluate(footerText)).includes('Tip: never send the Passcode itself with the link.'))
})

test('the Note page footer explains how to unlock a Note and invites a reply', async () => {
  const page = await openWithFooter(`/note.html#${await lock('hi', 'swordfish')}`)
  assert.deepEqual(await page.evaluate(footerSteps), [
    'Enter the Passcode the sender gave you (or worked out from their hint).',
    'Tap or click “Unlock”.',
    'Gibberish? That Passcode isn\'t right, so try again.',
  ])
  assert.ok((await page.evaluate(footerText)).includes('Want to reply? Write your own Note on the Home page.'))
  await page.click('footer a')
  await page.waitFor(`location.pathname === '/' || location.pathname === '/index.html'`)
})

test('both pages show the same privacy note, each with only its own steps', async () => {
  const homePage = await openWithFooter('/')
  const notePage = await openWithFooter('/note.html')
  for (const page of [homePage, notePage]) {
    const text = await page.evaluate(footerText)
    for (const sentence of privacy) assert.ok(text.includes(sentence), sentence)
  }
  assert.doesNotMatch(await homePage.evaluate(footerText), /Unlock/)
  assert.doesNotMatch(await notePage.evaluate(footerText), /Generate Secret link/)
})
