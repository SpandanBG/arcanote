import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { openBrowser, PHONE } from './browser.js'
import { contrastHelpers } from './contrast.js'
import { lock } from '../js/locked-note.js'

const passcode = '[name=passcode]'
// Found by its accessible name, as a screen reader user would
const eye = 'button[aria-label="Show Passcode"]'

let browser

before(async () => {
  browser = await openBrowser()
})

after(() => browser.close())

// A page once its Passcode field and eye button have arrived; the Note page's Locked Note is 'hi' under 'blue'
async function openWithEye(path, viewport) {
  const page = await browser.open(path, { viewport })
  await page.waitFor(`document.querySelector('${eye}')`)
  return page
}

const openHomePage = (viewport) => openWithEye('/', viewport)
const openNotePage = async (viewport) => openWithEye(`/note.html#${await lock('hi', 'blue')}`, viewport)

async function openBothPages(viewport) {
  return [['Home page', await openHomePage(viewport)], ['Note page', await openNotePage(viewport)]]
}

const passcodeState = `({
  masked: document.querySelector('${passcode}').type === 'password',
  pressed: document.querySelector('${eye}').getAttribute('aria-pressed'),
})`

test('on both pages the Passcode starts masked, and the eye button shows it and masks it again', async () => {
  for (const [path, page] of await openBothPages()) {
    await page.type(passcode, 'blue')
    assert.deepEqual(await page.evaluate(passcodeState), { masked: true, pressed: 'false' }, path)
    await page.click(eye)
    assert.deepEqual(await page.evaluate(passcodeState), { masked: false, pressed: 'true' }, path)
    await page.click(eye)
    assert.deepEqual(await page.evaluate(passcodeState), { masked: true, pressed: 'false' }, path)
    assert.equal(await page.evaluate(`document.querySelector('${passcode}').value`), 'blue', path)
  }
})

const caret = `(() => {
  const field = document.querySelector('${passcode}')
  return { focused: document.activeElement === field, start: field.selectionStart, end: field.selectionEnd }
})()`

test('clicking the eye button leaves focus and the caret in the Passcode field', async () => {
  for (const [path, page] of await openBothPages()) {
    await page.type(passcode, 'blue')
    await page.evaluate(`document.querySelector('${passcode}').setSelectionRange(2, 2)`)
    for (const step of ['show', 'hide']) {
      await page.click(eye)
      assert.deepEqual(await page.evaluate(caret), { focused: true, start: 2, end: 2 }, `${path} after ${step}`)
    }
  }
})

test('the eye button can be reached with Tab and pressed with Space or Enter', async () => {
  for (const [path, page] of await openBothPages()) {
    await page.type(passcode, 'blue')
    await page.press('Tab')
    assert.equal(await page.evaluate(`document.activeElement === document.querySelector('${eye}')`), true, path)
    await page.press(' ')
    assert.deepEqual(await page.evaluate(passcodeState), { masked: false, pressed: 'true' }, `${path} after Space`)
    await page.press('Enter')
    assert.deepEqual(await page.evaluate(passcodeState), { masked: true, pressed: 'false' }, `${path} after Enter`)
  }
})

test('Enter in a shown Passcode still generates a Secret link, and the Passcode stays shown', async () => {
  const page = await openHomePage()
  await page.type('[role=textbox]', 'meet me at noon')
  await page.type(passcode, 'blue')
  await page.click(eye)
  await page.press('Enter')
  await page.waitFor(`document.querySelector('a[href*="note.html#"]')?.checkVisibility()`)
  assert.deepEqual(await page.evaluate(passcodeState), { masked: false, pressed: 'true' })
})

test('Enter in a masked Passcode still unlocks the Note', async () => {
  const page = await openNotePage()
  await page.type(passcode, 'blue')
  await page.press('Enter')
  await page.waitFor(`document.querySelector('pre').textContent === 'hi'`)
  assert.deepEqual(await page.evaluate(passcodeState), { masked: true, pressed: 'false' })
})

test('Enter in a shown Passcode still unlocks the Note, and the Passcode stays shown for the next guess', async () => {
  const page = await openNotePage()
  await page.type(passcode, 'blue')
  await page.click(eye)
  await page.press('Enter')
  await page.waitFor(`document.querySelector('pre').textContent === 'hi'`)
  assert.deepEqual(await page.evaluate(passcodeState), { masked: false, pressed: 'true' })
})

test('a shown Passcode is never capitalised, corrected or spellchecked', async () => {
  for (const [path, page] of await openBothPages()) {
    const typingAids = await page.evaluate(`(({ autocapitalize, spellcheck }, autocorrect) => ({ autocapitalize, spellcheck, autocorrect }))(
      document.querySelector('${passcode}'), document.querySelector('${passcode}').getAttribute('autocorrect'))`)
    // The browser reports autocapitalize="off" as its synonym "none"
    assert.deepEqual(typingAids, { autocapitalize: 'none', spellcheck: false, autocorrect: 'off' }, path)
  }
})

// Where the eye sits in the Passcode field, and how readable its icon is against the field. An icon is a
// non-text control, which WCAG AA asks to stand out by 3:1
const eyeLayout = `(() => {
  ${contrastHelpers}
  const eye = document.querySelector('${eye}')
  const field = document.querySelector('${passcode}')
  const [box, inside] = [eye.getBoundingClientRect(), field.getBoundingClientRect()]
  const icon = parse(getComputedStyle(eye).color)
  return {
    width: box.width,
    height: box.height,
    insideField: box.left >= inside.left && box.right <= inside.right + 0.5 && box.top >= inside.top - 0.5 && box.bottom <= inside.bottom + 0.5,
    atRightEdge: inside.right - box.right <= 8,
    contrast: Math.min(...behind(field).map((bg) => ratio(over(icon, bg), bg))),
  }
})()`

test('on a phone, the eye is a 44px target at the right edge inside the field, and stands out against it', async () => {
  for (const [path, page] of await openBothPages(PHONE)) {
    const { width, height, insideField, atRightEdge, contrast } = await page.evaluate(eyeLayout)
    assert.ok(width >= 44 && height >= 44, `${path}: ${width}x${height}`)
    assert.ok(insideField && atRightEdge, `${path}: eye not at the right edge inside the field`)
    assert.ok(contrast >= 3, `${path}: icon contrast ${contrast}`)
  }
})

test('typed text never runs under the eye', async () => {
  for (const [path, page] of await openBothPages(PHONE)) {
    const gap = await page.evaluate(`(() => {
      const field = document.querySelector('${passcode}')
      const textEnd = field.getBoundingClientRect().right - parseFloat(getComputedStyle(field).paddingRight)
      return document.querySelector('${eye}').getBoundingClientRect().left - textEnd
    })()`)
    assert.ok(gap >= 0, `${path}: text area overlaps the eye by ${-gap}px`)
  }
})
