import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { openBrowser } from './browser.js'

const secretLink = 'a[href*="note.html#"]'
// Chrome DevTools Protocol modifier bits
const CTRL = 2
const META = 4
const isShown = (selector) => `(() => {
  const element = document.querySelector(${JSON.stringify(selector)})
  return !!element && element.checkVisibility()
})()`
const popUp = `document.querySelector('[role=status]').textContent`

let browser

before(async () => {
  browser = await openBrowser()
})

after(() => browser.close())

async function generate(note, passcode) {
  const page = await browser.open('/')
  await page.type('[name=note]', note)
  await page.type('[name=passcode]', passcode)
  await page.click('button')
  await page.waitFor(isShown(secretLink))
  return page
}

test('no Secret link is shown before one is generated', async () => {
  const page = await browser.open('/')
  assert.equal(await page.evaluate(isShown(secretLink)), false)
  assert.equal(await page.evaluate(`document.querySelector('button').textContent`), 'Generate Secret link')
})

test('Generate shows the Secret link as a link that opens the Note page', async () => {
  const page = await generate('meet me at noon 🌙', 'swordfish')
  const href = await page.evaluate(`document.querySelector('${secretLink}').href`)
  assert.equal(await page.evaluate(`document.querySelector('${secretLink}').textContent`), href)

  await page.goto(href)
  await page.type('[name=passcode]', 'swordfish')
  await page.click('button')
  await page.waitFor(`document.querySelector('pre').textContent === 'meet me at noon 🌙'`)
})

test('clicking the Secret link copies it and confirms with a pop-up', async () => {
  await browser.grantClipboard()
  const page = await generate('meet me at noon', 'swordfish')
  const href = await page.evaluate(`document.querySelector('${secretLink}').href`)

  await page.click(secretLink)
  await page.waitFor(popUp)
  assert.equal(await page.evaluate(popUp), 'Spellbound & copied')
  assert.equal(await page.evaluate('navigator.clipboard.readText()'), href)
  assert.equal(await page.evaluate('location.pathname'), '/')
})

test('the pop-up hides after about two seconds and shows again on the next click', async () => {
  await browser.grantClipboard()
  const page = await generate('meet me at noon', 'swordfish')

  await page.click(secretLink)
  await page.waitFor(popUp)
  const shownAt = Date.now()
  await page.waitFor(`!${popUp}`, 4000)
  const shownFor = Date.now() - shownAt
  assert.ok(shownFor > 1500 && shownFor < 3000, `pop-up showed for ${shownFor}ms`)

  await page.click(secretLink)
  await page.waitFor(popUp)
  assert.equal(await page.evaluate(popUp), 'Spellbound & copied')
})

test('when the clipboard is blocked, the pop-up says how to copy the Secret link by hand', async () => {
  await browser.denyClipboard()
  const page = await generate('meet me at noon', 'swordfish')

  await page.click(secretLink)
  await page.waitFor(popUp)
  assert.equal(await page.evaluate(popUp), "Couldn't copy — right-click the link to copy it")
  assert.equal(await page.evaluate('location.pathname'), '/')
})

test('editing the Note or the Passcode hides the stale Secret link', async () => {
  for (const field of ['[name=note]', '[name=passcode]']) {
    const page = await generate('meet me at noon', 'swordfish')
    await page.type(field, '!')
    assert.equal(await page.evaluate(isShown(secretLink)), false, `${field} edit left the Secret link shown`)
  }
})

test('Cmd- and Ctrl-clicking the Secret link opens it like any link instead of copying', async () => {
  await browser.grantClipboard()
  const page = await generate('meet me at noon', 'swordfish')
  for (const modifiers of [CTRL, META]) {
    await page.evaluate(`navigator.clipboard.writeText('untouched')`)
    await page.click(secretLink, { modifiers })
    await new Promise((resolve) => setTimeout(resolve, 300))
    assert.equal(await page.evaluate(popUp), '')
    assert.equal(await page.evaluate('navigator.clipboard.readText()'), 'untouched')
  }
})

test('a long Secret link stays on one line, shows in full on hover and has the pop-up below it', async () => {
  await browser.grantClipboard()
  const page = await generate(randomBytes(300).toString('base64'), 'swordfish')
  await page.click(secretLink)
  await page.waitFor(popUp)

  const layout = await page.evaluate(`(() => {
    const link = document.querySelector('${secretLink}')
    const box = link.getBoundingClientRect()
    return {
      title: link.title,
      href: link.href,
      oneLine: box.height < 2 * parseFloat(getComputedStyle(link).fontSize),
      fitsPage: box.right <= document.documentElement.clientWidth,
      ellipsis: getComputedStyle(link).textOverflow,
      popUpBelow: document.querySelector('[role=status]').getBoundingClientRect().top >= box.bottom,
    }
  })()`)
  assert.equal(layout.title, layout.href)
  assert.deepEqual(
    { oneLine: layout.oneLine, fitsPage: layout.fitsPage, ellipsis: layout.ellipsis, popUpBelow: layout.popUpBelow },
    { oneLine: true, fitsPage: true, ellipsis: 'ellipsis', popUpBelow: true },
  )
})
