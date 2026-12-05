import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { countCharacters, NOTE_LIMIT } from '../js/note-format.js'

const root = join(import.meta.dirname, '..')
const dist = join(root, 'dist')
const site = 'https://arcanote.sudocoding.xyz'
const releasedText = (file) => readFileSync(join(dist, file), 'utf8')

let files

before(() => {
  execFileSync('make', ['release'], { cwd: root, stdio: 'pipe' })
  files = readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dist, join(entry.parentPath, entry.name)))
    .sort()
})

test('the release contains only the pages, components, stylesheet, scripts, icons and crawler files', () => {
  assert.deepEqual(files, [
    'android-chrome-192x192.png',
    'android-chrome-512x512.png',
    'apple-touch-icon.png',
    'components/home-help.html',
    'components/lock-form.html',
    'components/note-help.html',
    'components/notifications.html',
    'components/privacy.html',
    'components/unlock-form.html',
    'css/base.css',
    'favicon-16x16.png',
    'favicon-32x32.png',
    'favicon.ico',
    'index.html',
    'js/home-page.js',
    'js/locked-note.js',
    'js/note-editor.js',
    'js/note-format.js',
    'js/note-page.js',
    'js/note-view.js',
    'js/notifications.js',
    'js/passcode-field.js',
    'llms.txt',
    'note.html',
    'robots.txt',
    'site.webmanifest',
    'sitemap.xml',
  ])
})

test('every released page, component, stylesheet and script is minified smaller than its source', () => {
  for (const file of files.filter((file) => /\.(html|css|js)$/.test(file))) {
    const released = statSync(join(dist, file)).size
    const source = statSync(join(root, file)).size
    assert.ok(released < source, `${file}: ${released} bytes is not smaller than ${source}`)
  }
})

test('the released Locked Note module still locks and unlocks Notes', async () => {
  const { lock, unlock } = await import(pathToFileURL(join(dist, 'js/locked-note.js')))
  for (const note of ['meet me at noon', 'see you 🌙✨ soon']) {
    assert.equal(await unlock(await lock(note, 'swordfish'), 'swordfish'), note)
  }
  const wrong = await unlock(await lock('meet me at noon', 'swordfish'), 'tuna')
  assert.notEqual(wrong, 'meet me at noon')
})

test('the released pages keep the htmx integrity check and their module scripts', () => {
  for (const [page, script] of [['index.html', 'js/home-page.js'], ['note.html', 'js/note-page.js']]) {
    const integrity = readFileSync(join(root, page), 'utf8').match(/integrity="[^"]+"/)[0]
    const html = readFileSync(join(dist, page), 'utf8')
    assert.ok(html.includes(integrity), `${page} lost the htmx integrity attribute`)
    assert.ok(html.includes('crossorigin="anonymous"'), `${page} lost the htmx crossorigin attribute`)
    assert.ok(html.includes(`<script type="module" src="${script}"></script>`), `${page} lost its module script`)
  }
})

test('the released pages and components keep the attributes the app relies on', () => {
  for (const file of files.filter((file) => file.endsWith('.html'))) {
    const attributes = (html) => html.match(/\b(hx-[a-z]+|name|required|class|role|hidden)(="[^"]*")?/g)?.sort()
    const source = attributes(readFileSync(join(root, file), 'utf8'))
    assert.deepEqual(attributes(readFileSync(join(dist, file), 'utf8')), source, `${file} lost attributes`)
  }
})

test('robots.txt lets crawlers in and points them to the sitemap', () => {
  const robots = releasedText('robots.txt')
  assert.match(robots, /^User-agent: \*$/m)
  assert.match(robots, /^Allow: \/$/m)
  assert.doesNotMatch(robots, /^Disallow: \S/m)
  assert.match(robots, new RegExp(`^Sitemap: ${site}/sitemap.xml$`, 'm'))
})

test('the sitemap lists only the Home page', () => {
  const sitemap = releasedText('sitemap.xml')
  assert.match(sitemap, /^<\?xml version="1.0" encoding="UTF-8"\?>/)
  assert.match(sitemap, /<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/)
  assert.deepEqual([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, url]) => url), [`${site}/`])
})

test('llms.txt introduces Arcanote and shows the Secret link form', () => {
  const llms = releasedText('llms.txt')
  assert.match(llms, /^# Arcanote\n\n> \S/)
  assert.ok(llms.includes(`${site}/note.html#`))
})

test('the example in llms.txt makes a Secret link that unlocks to its Note', async () => {
  const examples = [...releasedText('llms.txt').matchAll(/```\w*\n([\s\S]*?)```/g)].map(([, code]) => code)
  const example = examples.find((code) => code.includes("from './locked-note.js'"))
  assert.ok(example, "llms.txt has no example importing from './locked-note.js'")
  const dir = mkdtempSync(join(tmpdir(), 'llms-example-'))
  try {
    const script = join(dir, 'example.mjs')
    const module = pathToFileURL(join(dist, 'js/locked-note.js')).href
    writeFileSync(script, `${example.replace("'./locked-note.js'", `'${module}'`)}\nexport { note, passcode, secretLink }\n`)
    const { note, passcode, secretLink } = await import(pathToFileURL(script))
    assert.ok(countCharacters(note) <= NOTE_LIMIT, note)
    assert.ok(secretLink.startsWith(`${site}/note.html#`), secretLink)
    const { unlock } = await import(module)
    assert.equal(await unlock(secretLink.split('#')[1], passcode), note)
  } finally {
    rmSync(dir, { recursive: true })
  }
})
