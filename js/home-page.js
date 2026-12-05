import { lock } from './locked-note.js'
import { attachNoteEditor } from './note-editor.js'
import './passcode-field.js'
import { notify, dismissAll } from './notifications.js'

// The lock form is swapped in by htmx after load, so listen on the document.
// Native validation blocks submit until the Note and Passcode are filled in.
document.addEventListener('submit', (event) => {
  const form = event.target
  const secretLink = form.querySelector('.secret-link')
  if (!secretLink) return
  event.preventDefault()

  // Shown as soon as it's built, so it's on the page before anything is said about copying it
  const shownSecretLink = lock(form.elements.note.value, form.elements.passcode.value).then((lockedNote) => {
    const href = new URL(`note.html#${lockedNote}`, location.href).href
    secretLink.href = href
    secretLink.title = href
    secretLink.textContent = href
    secretLink.hidden = false
    return href
  })
  // Generate copies the Secret link too, so start copying while the press still counts as one
  copySecretLink(shownSecretLink)
})

// A plain click copies the Secret link; modifier and middle clicks still open it like any link
document.addEventListener('click', async (event) => {
  const secretLink = event.target.closest?.('.secret-link')
  if (!secretLink || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  copySecretLink(secretLink.href)
})

// Copies the Secret link, or the promise of one, and says whether it worked
async function copySecretLink(secretLink) {
  const href = Promise.resolve(secretLink)
  try {
    // Some browsers have ClipboardItem but won't take a promise in it, so fall back to plain text
    await copyWhileThePressCounts(href).catch(async () => navigator.clipboard.writeText(await href))
    notify('Spellbound & copied', 'success')
  } catch {
    // A Secret link that couldn't be built was never shown, so there's nothing to say about copying it
    if (!(await href.then(() => true, () => false))) return
    // Blocked by the browser, or no Clipboard API outside a secure context
    notify("Couldn't copy — press and hold (or right-click) the link to copy it", 'error')
  }
}

// Safari only lets a page copy during the press itself, so hand the clipboard a promise it reads once
// the Secret link is ready. Async so a missing ClipboardItem rejects rather than throws
async function copyWhileThePressCounts(href) {
  const text = href.then((link) => new Blob([link], { type: 'text/plain' }))
  return navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })])
}

// A Secret link stops matching the form once the Note or Passcode changes, so hide it and what was said about copying it
document.addEventListener('input', (event) => {
  const form = event.target.form
  const secretLink = form?.querySelector('.secret-link')
  if (!secretLink) return
  secretLink.hidden = true
  dismissAll()
})

// The lock form arrives via htmx, so set up its Note editor once it's swapped in. On a slow device
// htmx can report the form twice (also as part of the page), and only a not-yet-editable editor is new
document.addEventListener('htmx:load', (event) => {
  const form = event.detail.elt.querySelector?.('.note-editor:not([contenteditable])')?.closest('form')
  if (form) attachNoteEditor(form)
})
