import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { openBrowser, CTRL, META, SHIFT } from './browser.js'
import { run } from './formatted.js'

const secretLink = 'a[href*="note.html#"]'
const isShown = (selector) => `(() => {
  const element = document.querySelector(${JSON.stringify(selector)})
  return !!element && element.checkVisibility()
})()`
const popUp = `document.querySelector('[role=status]').textContent`
const noteEditor = '[role=textbox][aria-label=Note]'
const generateButton = 'button[type=submit]'

let browser

before(async () => {
  browser = await openBrowser()
})

after(() => browser.close())

// The Home page, once its Note editor is ready to type in
async function openHomePage() {
  const page = await browser.open('/')
  await page.waitFor(`document.querySelector('${noteEditor}').isContentEditable`)
  return page
}

async function generate(note, passcode) {
  const page = await openHomePage()
  await page.type(noteEditor, note)
  await page.type('[name=passcode]', passcode)
  await page.click(generateButton)
  await page.waitFor(isShown(secretLink))
  return page
}

test('no Secret link is shown before one is generated', async () => {
  const page = await openHomePage()
  assert.equal(await page.evaluate(isShown(secretLink)), false)
  assert.equal(await page.evaluate(`document.querySelector('${generateButton}').textContent`), 'Generate Secret link')
})

test('Generate shows the Secret link as a link that opens the Note page', async () => {
  const page = await generate('meet me at noon 🌙', 'swordfish')
  const href = await page.evaluate(`document.querySelector('${secretLink}').href`)
  assert.equal(await page.evaluate(`document.querySelector('${secretLink}').textContent`), href)

  await page.goto(href)
  await page.type('[name=passcode]', 'swordfish')
  await page.click('button[type=submit]')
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
  assert.equal(await page.evaluate(popUp), "Couldn't copy — press and hold (or right-click) the link to copy it")
  assert.equal(await page.evaluate('location.pathname'), '/')
})

test('editing the Note or the Passcode hides the stale Secret link', async () => {
  for (const field of [noteEditor, '[name=passcode]']) {
    const page = await generate('meet me at noon', 'swordfish')
    await page.type(field, '!')
    assert.equal(await page.evaluate(isShown(secretLink)), false, `${field} edit left the Secret link shown`)
  }
})

test('Cmd- and Ctrl-clicking the Secret link opens it like any link instead of copying', async () => {
  await browser.grantClipboard()
  for (const modifiers of [CTRL, META]) {
    const page = await generate('meet me at noon', 'swordfish')
    await page.evaluate(`navigator.clipboard.writeText('untouched')`)
    await page.click(secretLink, { modifiers })
    await new Promise((resolve) => setTimeout(resolve, 300))
    // Which modifier opens a new tab depends on the platform; the other opens the link in this one
    await page.waitFor('document.readyState === "complete"')
    assert.equal(await page.evaluate(`document.querySelector('[role=status]')?.textContent ?? ''`), '')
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
      oneLine: (() => {
        const range = document.createRange()
        range.selectNodeContents(link)
        // Chrome can split a long run of text into several boxes, but on one line they all share a top
        return new Set([...range.getClientRects()].map(({ top }) => top)).size === 1
      })(),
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

async function unlockOnNotePage(page, passcode) {
  await page.goto(await page.evaluate(`document.querySelector('${secretLink}').href`))
  await page.type('[name=passcode]', passcode)
  await page.click('button[type=submit]')
  await page.waitFor(`!document.querySelector('pre').textContent.match(/^[A-Za-z0-9_-]+$/)`)
}

test('typing a closed marker pair formats the word in place, and the receiver sees it formatted', async () => {
  const page = await generate('say *hi* _now_ ~never~', 'swordfish')
  assert.deepEqual(await page.formatting(noteEditor), [[run('say '), run('hi', 'bold'), run(' '), run('now', 'italic'), run(' '), run('never', 'strike')]])

  await unlockOnNotePage(page, 'swordfish')
  assert.deepEqual(await page.formatting('pre'), [[run('say '), run('hi', 'bold'), run(' '), run('now', 'italic'), run(' '), run('never', 'strike')]])
})

test('undoing straight after a pair converts keeps the literal markers, for the receiver too', async () => {
  const page = await openHomePage()
  await page.type(noteEditor, 'a *star*')
  await page.press('z', { modifiers: CTRL })
  assert.deepEqual(await page.formatting(noteEditor), [[run('a *star*')]])

  await page.type('[name=passcode]', 'swordfish')
  await page.click(generateButton)
  await page.waitFor(isShown(secretLink))
  await unlockOnNotePage(page, 'swordfish')
  assert.deepEqual(await page.formatting('pre'), [[run('a *star*')]])
})

// On a slow device htmx can report the swapped-in form a second time, as part of the whole page
test('the Note editor still works when htmx reports the form a second time', async () => {
  const page = await openHomePage()
  await page.evaluate(`htmx.trigger(document.body, 'htmx:load', { elt: document.body })`)
  await page.type(noteEditor, 'a *star*')
  await page.press('z', { modifiers: CTRL })
  assert.deepEqual(await page.formatting(noteEditor), [[run('a *star*')]])
})

test('the shortcuts format the selected text, and turn formatting off again', async () => {
  const page = await openHomePage()
  await page.type(noteEditor, 'hello world')
  await page.press('a', { modifiers: CTRL, commands: ['selectAll'] })
  await page.press('b', { modifiers: CTRL })
  await page.press('i', { modifiers: CTRL })
  await page.press('x', { modifiers: CTRL | SHIFT })
  assert.deepEqual(await page.formatting(noteEditor), [[run('hello world', 'bold', 'italic', 'strike')]])

  await page.press('i', { modifiers: CTRL })
  assert.deepEqual(await page.formatting(noteEditor), [[run('hello world', 'bold', 'strike')]])
})

test('with nothing selected, a shortcut turns a format on for what is typed next', async () => {
  const page = await openHomePage()
  await page.type(noteEditor, 'say ')
  await page.press('b', { modifiers: CTRL })
  await page.type(noteEditor, 'loud')
  await page.press('b', { modifiers: CTRL })
  await page.type(noteEditor, ' and calm')
  assert.deepEqual(await page.formatting(noteEditor), [[run('say '), run('loud', 'bold'), run(' and calm')]])
})

async function copyRichText(page, html, text) {
  await browser.grantClipboard()
  await page.evaluate(`navigator.clipboard.write([new ClipboardItem({
    'text/html': new Blob([${JSON.stringify(html)}], { type: 'text/html' }),
    'text/plain': new Blob([${JSON.stringify(text)}], { type: 'text/plain' }),
  })])`)
}

test('pasted text arrives as plain text', async () => {
  const page = await openHomePage()
  await copyRichText(page, '<b>loud</b> and <i>slanted</i>', 'loud and slanted')
  await page.type(noteEditor, 'it was ')
  await page.press('v', { modifiers: CTRL, commands: ['paste'] })
  assert.deepEqual(await page.formatting(noteEditor), [[run('it was loud and slanted')]])
})

const counter = `document.querySelector('#note-count').textContent`
const counterIsFull = `document.querySelector('#note-count').hasAttribute('data-full')`
const editorText = `document.querySelector('${noteEditor}').textContent`

test('the counter shows characters used as the receiver sees them, formatting free', async () => {
  const page = await openHomePage()
  assert.equal(await page.evaluate(counter), '0/60')
  await page.type(noteEditor, 'hi *you* 🌙👋🏽')
  assert.equal(await page.evaluate(counter), '9/60')
  assert.equal(await page.evaluate(`document.querySelector('${noteEditor}').getAttribute('aria-describedby')`), 'note-count')
})

test('typing stops at 60 characters, and the counter shows it is full', async () => {
  const page = await openHomePage()
  await page.type(noteEditor, 'x'.repeat(59))
  assert.equal(await page.evaluate(counterIsFull), false)
  await page.type(noteEditor, '🌙z')
  assert.equal(await page.evaluate(counter), '60/60')
  assert.equal(await page.evaluate(counterIsFull), true)
  assert.equal(await page.evaluate(editorText), 'x'.repeat(59) + '🌙')
})

test('a paste that would go over the limit is cut to fit', async () => {
  const page = await openHomePage()
  await copyRichText(page, 'abcdefghij', 'abcdefghij')
  await page.type(noteEditor, 'x'.repeat(55))
  await page.press('v', { modifiers: CTRL, commands: ['paste'] })
  assert.equal(await page.evaluate(editorText), 'x'.repeat(55) + 'abcde')
  assert.equal(await page.evaluate(counter), '60/60')
})

test('line breaks and deletes reach the receiver as typed', async () => {
  const page = await openHomePage()
  await page.type(noteEditor, 'line one')
  await page.press('Enter')
  await page.type(noteEditor, 'line *two*!')
  await page.press('Backspace')
  assert.equal(await page.evaluate(counter), '17/60')
  await page.type('[name=passcode]', 'swordfish')
  await page.click(generateButton)
  await page.waitFor(isShown(secretLink))

  await unlockOnNotePage(page, 'swordfish')
  assert.deepEqual(await page.formatting('pre'), [[run('line one')], [run('line '), run('two', 'bold')]])
})

test('Generate needs a Note that is more than blank space', async () => {
  for (const note of ['', '  ']) {
    const page = await openHomePage()
    await page.type(noteEditor, note)
    await page.type('[name=passcode]', 'swordfish')
    await page.click(generateButton)
    await new Promise((resolve) => setTimeout(resolve, 300))
    assert.equal(await page.evaluate(isShown(secretLink)), false, JSON.stringify(note))
  }
})

test('text from an input method stops at the limit too', async () => {
  const page = await openHomePage()
  await page.type(noteEditor, 'x'.repeat(58))
  await page.compose(noteEditor, 'にほんご')
  assert.ok(Number((await page.evaluate(counter)).split('/')[0]) <= 60, await page.evaluate(counter))
  assert.ok((await page.evaluate(editorText)).startsWith('x'.repeat(58)))
})
