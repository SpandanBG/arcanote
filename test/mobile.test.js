import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { openBrowser, PHONE, DESKTOP } from './browser.js'
import { lock } from '../js/locked-note.js'

const noteView = 'pre'
// The page's layout width, which grows past the screen when anything doesn't fit
const pageWidth = 'document.documentElement.scrollWidth'

let browser

before(async () => {
  browser = await openBrowser()
})

after(() => browser.close())

async function openNotePage(note, passcode) {
  const page = await browser.open(`/note.html#${await lock(note, passcode)}`, { viewport: PHONE })
  await page.waitFor(`document.querySelector('${noteView}').textContent.match(/^[A-Za-z0-9_-]{20,}$/)`)
  return page
}

test('on a phone, a long Locked Note wraps instead of widening the Note page', async () => {
  const page = await openNotePage('Meet me at *noon* by the old oak tree, bring snacks 🌙', 'blue')
  assert.equal(await page.evaluate(pageWidth), PHONE.width)
})

test('on a phone, unlocked Notes and gibberish wrap too', async () => {
  for (const guess of ['blue', 'red']) {
    const page = await openNotePage('Supercalifragilisticexpialidocious_and_more\nline two', 'blue')
    await page.type('[name=passcode]', guess)
    await page.click('button[type=submit]')
    await page.waitFor(`!document.querySelector('${noteView}').textContent.match(/^[A-Za-z0-9_-]+$/)`)
    assert.equal(await page.evaluate(pageWidth), PHONE.width, guess)
  }
})

// Text and height of every control a thumb has to hit, once the page's components have loaded
const controlSizes = `[...document.querySelectorAll('input:not([type=hidden]), button, [role=textbox]')].map((control) => ({
  control: control.getAttribute('aria-label') ?? control.name ?? control.textContent,
  fontSize: parseFloat(getComputedStyle(control).fontSize),
  height: control.getBoundingClientRect().height,
}))`

test('on a phone, fields and buttons are big enough to tap without zooming', async () => {
  for (const [path, ready] of [['/', '[role=textbox]'], [`/note.html#${await lock('hi', 'blue')}`, '[name=passcode]']]) {
    const page = await browser.open(path, { viewport: PHONE })
    await page.waitFor(`document.querySelector('${ready}')`)
    for (const { control, fontSize, height } of await page.evaluate(controlSizes)) {
      assert.ok(fontSize >= 16, `${path} ${control}: ${fontSize}px text`)
      assert.ok(height >= 44, `${path} ${control}: ${height}px tall`)
    }
  }
})

const boundsOf = (selector) => `(({ left, right, top, bottom, width }) => ({ left, right, top, bottom, width }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`

test('on a wide screen, the page is one centred column of comfortable width', async () => {
  const page = await browser.open('/', { viewport: DESKTOP })
  await page.waitFor(`document.querySelector('form')`)
  const form = await page.evaluate(boundsOf('form'))
  assert.ok(form.width <= 36 * 16, `${form.width}px wide`)
  // Measured against the visible width, which a vertical scrollbar narrows
  const visibleWidth = await page.evaluate('document.documentElement.clientWidth')
  assert.ok(Math.abs(form.left - (visibleWidth - form.right)) <= 1, `left ${form.left}, right ${form.right} of ${visibleWidth}`)
})

test('on a phone, each field sits below its label and fills the column', async () => {
  const page = await browser.open('/', { viewport: PHONE })
  await page.waitFor(`document.querySelector('form [name=passcode]')`)
  const form = await page.evaluate(boundsOf('form'))
  const passcode = await page.evaluate(boundsOf('form [name=passcode]'))
  const label = await page.evaluate(`(() => {
    const range = document.createRange()
    range.selectNodeContents(document.querySelector('form [name=passcode]').closest('label').firstChild)
    return range.getBoundingClientRect().bottom
  })()`)
  assert.ok(passcode.top >= label, `Passcode field at ${passcode.top}, label text ends at ${label}`)
  for (const selector of ['form [name=passcode]', 'form button[type=submit]']) {
    assert.equal(Math.round((await page.evaluate(boundsOf(selector))).width), Math.round(form.width), selector)
  }
})

test('on a phone, a generated Secret link fits the Home page on one line', async () => {
  const page = await browser.open('/', { viewport: PHONE })
  await page.waitFor(`document.querySelector('[role=textbox]').isContentEditable`)
  await page.type('[role=textbox]', 'Meet me at *noon* by the old oak tree, bring snacks 🌙')
  await page.type('[name=passcode]', 'blue')
  await page.click('button[type=submit]')
  await page.waitFor(`document.querySelector('a[href*="note.html#"]')?.checkVisibility()`)
  assert.equal(await page.evaluate(pageWidth), PHONE.width)
})

test('password managers are not offered the Passcode on either page', async () => {
  for (const path of ['/', `/note.html#${await lock('hi', 'blue')}`]) {
    const page = await browser.open(path, { viewport: PHONE })
    await page.waitFor(`document.querySelector('[name=passcode]')`)
    assert.equal(await page.evaluate(`document.querySelector('[name=passcode]').autocomplete`), 'off', path)
  }
})
