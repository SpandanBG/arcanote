import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { openBrowser, PHONE } from './browser.js'
import { contrastHelpers } from './contrast.js'

const secretLink = 'a[href*="note.html#"]'
const noteEditor = '[role=textbox][aria-label=Note]'
const copied = 'Spellbound & copied'
const couldntCopy = "Couldn't copy — press and hold (or right-click) the link to copy it"
// Found by its accessible name, as a screen reader user would
const dismiss = '[role=status] button[aria-label=Dismiss]'
// What's in the notification stack, oldest first, as a screen reader's live region holds it
const notifications = `[...document.querySelectorAll('[role=status] > *')].map((notification) => notification.textContent.trim())`

let browser

before(async () => {
  browser = await openBrowser()
})

after(() => browser.close())

// The Home page once its Note editor and notification stack are ready, on a clock the test moves by hand
async function openOnFakeClock(viewport) {
  const page = await browser.open('/', { viewport })
  await page.waitFor(`document.querySelector('${noteEditor}').isContentEditable && document.querySelector('[role=status]')`)
  await page.fakeClock()
  return page
}

// Generates a Secret link, which copies it, and waits for the notification saying how that went
async function generateSecretLink(page) {
  await page.type(noteEditor, 'meet me at noon')
  await page.type('[name=passcode]', 'swordfish')
  await page.click('button[type=submit]')
  await page.waitFor(`document.querySelector('${secretLink}')?.checkVisibility() && ${notifications}.length`)
}

// The Home page just after Generate, showing "Spellbound & copied", or the failure if the clipboard is blocked
async function openWithSecretLink({ viewport, blocked = false } = {}) {
  await (blocked ? browser.denyClipboard() : browser.grantClipboard())
  const page = await openOnFakeClock(viewport)
  await generateSecretLink(page)
  return page
}

// The colour of the icon leading the newest notification, and the palette colour it should be drawn in
const iconColour = (token) => `(() => {
  const icon = document.querySelector('[role=status] > :last-child [aria-hidden=true]')
  const probe = document.createElement('span')
  probe.style.color = 'var(${token})'
  document.body.append(probe)
  const expected = getComputedStyle(probe).color
  probe.remove()
  return { icon: icon && getComputedStyle(icon).backgroundColor, expected }
})()`

test('a copy is confirmed with a success icon', async () => {
  const page = await openWithSecretLink()
  assert.deepEqual(await page.evaluate(notifications), [copied])
  const { icon, expected } = await page.evaluate(iconColour('--success'))
  assert.equal(icon, expected)
})

test('a blocked copy says how to copy by hand, with an error icon', async () => {
  const page = await openWithSecretLink({ blocked: true })
  assert.deepEqual(await page.evaluate(notifications), [couldntCopy])
  const { icon, expected } = await page.evaluate(iconColour('--error'))
  assert.equal(icon, expected)
})

// The fade out runs on real time, so give a notification that's going long enough to finish leaving
const afterFade = () => new Promise((resolve) => setTimeout(resolve, 400))

// The Home page with two notifications: a copy, then a failed copy of the Secret link
async function openWithCopiedThenFailed() {
  const page = await openWithSecretLink()
  await browser.denyClipboard()
  await page.click(secretLink)
  await page.waitFor(`${notifications}.length === 2`)
  return page
}

test('a notification stays for 10 seconds, then goes', async () => {
  const page = await openWithSecretLink()
  await page.tick(9999)
  await afterFade()
  assert.deepEqual(await page.evaluate(notifications), [copied])
  await page.tick(1)
  await page.waitFor(`!${notifications}.length`)
})

test('the Dismiss button closes a notification straight away', async () => {
  const page = await openWithSecretLink()
  await page.click(dismiss)
  await page.waitFor(`!${notifications}.length`)
})

// Ways a person holds a notification open while reading it, and lets it go again
const holds = [
  ['the pointer is over it', (page) => page.hover('[role=status] > *'), (page) => page.hover()],
  ['its Dismiss button has keyboard focus',
    (page) => page.evaluate(`document.querySelector('${dismiss}').focus()`),
    (page) => page.evaluate(`document.querySelector('${dismiss}').blur()`)],
]

for (const [while_, hold, letGo] of holds) {
  test(`a notification waits while ${while_}, then runs out the rest of its time`, async () => {
    const page = await openWithSecretLink()
    await page.tick(4000)
    await hold(page)
    await page.tick(60000)
    await afterFade()
    assert.deepEqual(await page.evaluate(notifications), [copied])
    await letGo(page)
    await page.tick(5999)
    await afterFade()
    assert.deepEqual(await page.evaluate(notifications), [copied])
    await page.tick(1)
    await page.waitFor(`!${notifications}.length`)
  })
}

// Each notification's text and where its top edge sits, in the order the stack holds them
const stackLayout = `[...document.querySelectorAll('[role=status] > *')].map((notification) => ({
  text: notification.textContent.trim(), top: notification.getBoundingClientRect().top,
}))`

test('notifications stack with the newest lowest', async () => {
  const page = await openWithCopiedThenFailed()
  const [older, newer] = await page.evaluate(stackLayout)
  assert.deepEqual([older.text, newer.text], [copied, couldntCopy])
  assert.ok(newer.top > older.top, `newest at ${newer.top}, older at ${older.top}`)
})

// The Home page with a failed copy of the Secret link followed by two copies
async function openWithThreeShown() {
  const page = await openWithSecretLink({ blocked: true })
  await browser.grantClipboard()
  for (const shown of [2, 3]) {
    await page.click(secretLink)
    await page.waitFor(`${notifications}.length === ${shown}`)
  }
  return page
}

test('at most 3 notifications show, and a fourth drops the oldest straight away', async () => {
  const page = await openWithThreeShown()
  await page.click(secretLink)
  await page.waitFor(`!${notifications}.includes(${JSON.stringify(couldntCopy)})`)
  assert.deepEqual(await page.evaluate(notifications), [copied, copied, copied])
})

test('a notification that is fading out does not count towards the 3', async () => {
  const page = await openWithThreeShown()
  await page.click(`[role=status] > :last-child button[aria-label=Dismiss]`)
  // Catch it mid-fade, however long the next copy takes
  await page.evaluate(`document.getAnimations().forEach((animation) => animation.pause())`)
  await page.click(secretLink)
  await page.waitFor(`${notifications}.length === 4`)
  assert.deepEqual(await page.evaluate(notifications), [couldntCopy, copied, copied, copied])
})

test('editing the Note or the Passcode dismisses the copy notifications along with the Secret link', async () => {
  for (const field of [noteEditor, '[name=passcode]']) {
    const page = await openWithSecretLink()
    await page.type(field, '!')
    await page.waitFor(`!${notifications}.length`)
  }
})

test('the live region is on the page before anything is copied, announces only what is added, and leaves focus where it was', async () => {
  await browser.grantClipboard()
  const page = await openOnFakeClock()
  assert.deepEqual(await page.evaluate(notifications), [])
  assert.equal(await page.evaluate(`document.querySelector('[role=status]').getAttribute('aria-atomic')`), 'false')
  await generateSecretLink(page)
  assert.equal(await page.evaluate(`document.activeElement === document.querySelector('button[type=submit]')`), true)
  await page.click(secretLink)
  await page.waitFor(`${notifications}.length === 2`)
  assert.equal(await page.evaluate(`document.activeElement === document.querySelector('${secretLink}')`), true)
})

test('dismissing a notification from the keyboard moves focus to the next Dismiss button', async () => {
  const page = await openWithCopiedThenFailed()
  await page.evaluate(`document.querySelector('[role=status] > :last-child button[aria-label=Dismiss]').focus()`)
  await page.press('Enter')
  await page.waitFor(`${notifications}.length === 1`)
  assert.equal(await page.evaluate(`document.activeElement === document.querySelector('${dismiss}')`), true)
})

// Where the newest notification and its Dismiss button sit on screen, once it has risen into place
const notificationLayout = `(async () => {
  const notification = document.querySelector('[role=status] > :last-child')
  await Promise.all(notification.getAnimations().map((animation) => animation.finished))
  const { clientWidth, clientHeight } = document.documentElement
  const box = notification.getBoundingClientRect()
  const dismissBox = notification.querySelector('button[aria-label=Dismiss]').getBoundingClientRect()
  return {
    left: box.left, right: clientWidth - box.right, bottom: clientHeight - box.bottom,
    dismissSize: { width: dismissBox.width, height: dismissBox.height },
  }
})()`

test('on a phone, a notification spans the width with even margins, near the bottom, with a 44px Dismiss button', async () => {
  const page = await openWithSecretLink({ viewport: PHONE, blocked: true })
  const { left, right, bottom, dismissSize } = await page.evaluate(notificationLayout)
  assert.deepEqual({ left, right }, { left: 16, right: 16 })
  assert.ok(bottom >= 16 && bottom < 100, `${bottom}px from the bottom`)
  assert.ok(dismissSize.width >= 44 && dismissSize.height >= 44, `Dismiss is ${dismissSize.width}x${dismissSize.height}`)
})

test('on a wide screen, notifications sit at the bottom right', async () => {
  const page = await openWithSecretLink()
  const { left, right, bottom } = await page.evaluate(notificationLayout)
  assert.ok(right === 16 && left > 16, `${left}px from the left, ${right}px from the right`)
  assert.ok(bottom >= 16 && bottom < 100, `${bottom}px from the bottom`)
})

// The worst contrast of each notification's text against its card, and of the Dismiss cross, which as a
// non-text control needs 3:1 under WCAG AA
const notificationContrast = `(() => {
  ${contrastHelpers}
  const worst = (element) => Math.min(...behind(element).map((bg) => ratio(over(parse(getComputedStyle(element).color), bg), bg)))
  return [...document.querySelectorAll('[role=status] > *')].map((notification) => ({
    text: worst(notification.querySelector('p')),
    dismiss: worst(notification.querySelector('button[aria-label=Dismiss]')),
  }))
})()`

test('notification text and the Dismiss cross are readable against the notification', async () => {
  const page = await openWithCopiedThenFailed()
  for (const { text, dismiss } of await page.evaluate(notificationContrast)) {
    assert.ok(text >= 4.5, `text contrast ${text}`)
    assert.ok(dismiss >= 3, `Dismiss contrast ${dismiss}`)
  }
})

test('with reduced motion, notifications appear and go without animating', async () => {
  await browser.grantClipboard()
  const page = await openOnFakeClock()
  await page.preferReducedMotion()
  await generateSecretLink(page)
  const animating = `document.querySelector('[role=status] > *').getAnimations().length`
  assert.equal(await page.evaluate(animating), 0, 'animates in')
  // With nothing to fade out, Dismiss removes it before the click has even returned
  await page.click(dismiss)
  assert.deepEqual(await page.evaluate(notifications), [], 'animates out')
})
