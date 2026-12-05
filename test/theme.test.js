import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { openBrowser } from './browser.js'
import { lock } from '../js/locked-note.js'

let browser

before(async () => {
  browser = await openBrowser()
})

after(() => browser.close())

const pages = async () => ['/', `/note.html#${await lock('hi', 'blue')}`]

// The Note page once its Locked Note is showing
async function openNotePage(note, passcode) {
  const page = await browser.open(`/note.html#${await lock(note, passcode)}`)
  await page.waitFor(`document.querySelector('pre').textContent.match(/^[A-Za-z0-9_-]{20,}$/)`)
  return page
}

// Resolves to the image's width once the browser has loaded and decoded it, or 0 if it couldn't
const imageWidth = (url) => `new Promise((resolve) => {
  const image = new Image()
  image.onload = () => resolve(image.naturalWidth)
  image.onerror = () => resolve(0)
  image.src = ${JSON.stringify(url)}
})`

test('both pages show the Arcanote icon in the tab and on home screens', async () => {
  for (const path of await pages()) {
    const page = await browser.open(path)
    const icons = await page.evaluate(`[...document.querySelectorAll('link[rel~=icon], link[rel=apple-touch-icon]')].map((link) => link.href)`)
    assert.ok(icons.length > 0, `${path} links no icon`)
    for (const icon of icons) assert.ok(await page.evaluate(imageWidth(icon)) > 0, `${path}: ${icon} didn't load`)
  }
})

test('both pages link a manifest named Arcanote whose icons load', async () => {
  for (const path of await pages()) {
    const page = await browser.open(path)
    const manifest = await page.evaluate(`(async () => {
      const href = document.querySelector('link[rel=manifest]')?.href
      if (!href) return null
      const manifest = await (await fetch(href)).json()
      return { ...manifest, icons: manifest.icons.map((icon) => new URL(icon.src, href).href) }
    })()`)
    assert.ok(manifest, `${path} links no manifest`)
    assert.equal(manifest.name, 'Arcanote')
    for (const icon of manifest.icons) assert.ok(await page.evaluate(imageWidth(icon)) > 0, `${icon} didn't load`)
  }
})

// Every visible piece of text with the colour it's drawn in and the colours behind it, blended through
// translucent backgrounds and faded ancestors as the eye sees them. A gradient behind text counts each of
// its colours, so text must be readable over all of them. Large text needs 3:1 under WCAG AA, the rest 4.5:1
const textContrasts = (root = 'body') => `(() => {
  const parse = (colour) => {
    const [r, g, b, a = 1] = colour.match(/[\\d.]+/g).map(Number)
    return { r, g, b, a }
  }
  const over = (top, bottom) => ({
    r: top.r * top.a + bottom.r * (1 - top.a),
    g: top.g * top.a + bottom.g * (1 - top.a),
    b: top.b * top.a + bottom.b * (1 - top.a),
    a: 1,
  })
  const luminance = ({ r, g, b }) => {
    const linear = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
  }
  const ratio = (x, y) => {
    const [light, dark] = [luminance(x), luminance(y)].sort((p, q) => q - p)
    return (light + 0.05) / (dark + 0.05)
  }
  // The colours an element paints over what's behind it: its background colour, then each gradient colour
  const backdrops = (element, behind) => {
    const style = getComputedStyle(element)
    const base = behind.map((colour) => over(parse(style.backgroundColor), colour))
    const stops = style.backgroundImage.match(/rgba?\\([^)]*\\)/g)?.map(parse) ?? []
    return stops.length ? base.flatMap((colour) => stops.map((stop) => over(stop, colour))) : base
  }
  const behind = (element) => {
    const chain = []
    for (let e = element; e; e = e.parentElement) chain.unshift(e)
    return chain.reduce((colours, e) => backdrops(e, colours), [{ r: 255, g: 255, b: 255, a: 1 }])
  }
  const results = []
  const walker = document.createTreeWalker(document.querySelector(${JSON.stringify(root)}), NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement
    if (!node.data.trim() || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const style = getComputedStyle(element)
    let opacity = 1
    for (let e = element; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity)
    const size = parseFloat(style.fontSize)
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700)
    const text = parse(style.color)
    const worst = Math.min(...behind(element).map((bg) => ratio(over({ ...text, a: text.a * opacity }, bg), bg)))
    results.push({ text: node.data.trim().slice(0, 30), ratio: Math.round(worst * 100) / 100, needed: large ? 3 : 4.5 })
  }
  return results
})()`

async function assertReadable(page, label) {
  for (const { text, ratio, needed } of await page.evaluate(textContrasts())) {
    assert.ok(ratio >= needed, `${label} "${text}": contrast ${ratio}, needs ${needed}`)
  }
}

const pageIsDark = `(() => {
  const [r, g, b] = getComputedStyle(document.documentElement).backgroundColor.match(/[\\d.]+/g).map(Number)
  return getComputedStyle(document.documentElement).colorScheme.includes('dark') && r + g + b < 3 * 64
})()`

test('the Home page is dark, and all its text is readable, with a Secret link and a full Note', async () => {
  const page = await browser.open('/')
  await page.waitFor(`document.querySelector('[role=textbox]').isContentEditable && document.querySelector('footer').textContent.includes('casual Notes')`)
  assert.equal(await page.evaluate(pageIsDark), true)
  await page.type('[role=textbox]', 'Meet me at *noon* by the old oak tree, bring snacks please!!!!')
  await page.type('[name=passcode]', 'blue')
  await page.click('button[type=submit]')
  await page.waitFor(`document.querySelector('a[href*="note.html#"]')?.checkVisibility()`)
  await assertReadable(page, 'Home page')
})

test('the Note page is dark, and all its text is readable before and after an unlock', async () => {
  for (const guess of ['blue', 'red']) {
    const page = await openNotePage('Meet me at *noon*', 'blue')
    await page.waitFor(`document.querySelector('footer').textContent.includes('casual Notes')`)
    assert.equal(await page.evaluate(pageIsDark), true)
    await assertReadable(page, 'Note page, locked')
    await page.type('[name=passcode]', guess)
    await page.click('button')
    await page.waitFor(`!document.querySelector('pre').textContent.match(/^[A-Za-z0-9_-]+$/)`)
    await assertReadable(page, `Note page, unlocked with ${guess}`)
  }
})

// The lowest contrast of the note card's text, which is how bright it looks against the card
const noteCardContrast = async (page) => Math.min(...(await page.evaluate(textContrasts('pre'))).map(({ ratio }) => ratio))

test('the note card stays dim until a Passcode is tried, then brightens, whether or not it was right', async () => {
  for (const guess of ['blue', 'red']) {
    const page = await openNotePage('Meet me at *noon*', 'blue')
    const locked = await noteCardContrast(page)
    await page.type('[name=passcode]', guess)
    await page.click('button')
    await page.waitFor(`!document.querySelector('pre').textContent.match(/^[A-Za-z0-9_-]+$/)`)
    const unlocked = await noteCardContrast(page)
    assert.ok(unlocked > locked * 1.5, `${guess}: ${locked} locked, ${unlocked} unlocked`)
  }
})
