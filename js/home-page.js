import { lock } from './locked-note.js'
import { attachNoteEditor } from './note-editor.js'
import './passcode-field.js'

const POP_UP_MS = 2000
let popUpTimer

// The lock form is swapped in by htmx after load, so listen on the document.
// Native validation blocks submit until the Note and Passcode are filled in.
document.addEventListener('submit', async (event) => {
  const form = event.target
  const secretLink = form.querySelector('.secret-link')
  if (!secretLink) return
  event.preventDefault()

  const lockedNote = await lock(form.elements.note.value, form.elements.passcode.value)
  const href = new URL(`note.html#${lockedNote}`, location.href).href
  secretLink.href = href
  secretLink.title = href
  secretLink.textContent = href
  secretLink.hidden = false
})

// A plain click copies the Secret link; modifier and middle clicks still open it like any link
document.addEventListener('click', async (event) => {
  const secretLink = event.target.closest?.('.secret-link')
  if (!secretLink || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()

  try {
    await navigator.clipboard.writeText(secretLink.href)
    showPopUp(secretLink.closest('form'), 'Spellbound & copied')
  } catch {
    // Blocked by the browser, or no Clipboard API outside a secure context
    showPopUp(secretLink.closest('form'), "Couldn't copy — press and hold (or right-click) the link to copy it")
  }
})

// A Secret link stops matching the form once the Note or Passcode changes, so hide it
document.addEventListener('input', (event) => {
  const form = event.target.form
  const secretLink = form?.querySelector('.secret-link')
  if (!secretLink) return
  secretLink.hidden = true
  showPopUp(form, '')
})

// The pop-up is a live region that stays in place, so it's shown and hidden by its text
function showPopUp(form, text) {
  const popUp = form.querySelector('[role=status]')
  popUp.textContent = text
  clearTimeout(popUpTimer)
  if (text) popUpTimer = setTimeout(() => (popUp.textContent = ''), POP_UP_MS)
}

// The lock form arrives via htmx, so set up its Note editor once it's swapped in. On a slow device
// htmx can report the form twice (also as part of the page), and only a not-yet-editable editor is new
document.addEventListener('htmx:load', (event) => {
  const form = event.detail.elt.querySelector?.('.note-editor:not([contenteditable])')?.closest('form')
  if (form) attachNoteEditor(form)
})
