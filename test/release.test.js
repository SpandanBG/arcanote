import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = join(import.meta.dirname, '..')
const dist = join(root, 'dist')

let files

before(() => {
  execFileSync('make', ['release'], { cwd: root, stdio: 'pipe' })
  files = readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dist, join(entry.parentPath, entry.name)))
    .sort()
})

test('the release contains only the pages, components and scripts', () => {
  assert.deepEqual(files, [
    'components/home-help.html',
    'components/lock-form.html',
    'components/note-help.html',
    'components/privacy.html',
    'components/unlock-form.html',
    'index.html',
    'js/home-page.js',
    'js/locked-note.js',
    'js/note-editor.js',
    'js/note-format.js',
    'js/note-page.js',
    'js/note-view.js',
    'note.html',
  ])
})

test('every released file is minified smaller than its source', () => {
  for (const file of files) {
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
