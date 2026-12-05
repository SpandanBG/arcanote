import { unlock } from './locked-note.js'
import { parse } from './note-format.js'
import { noteNodes } from './note-view.js'
import './passcode-field.js'

const lockedNote = location.hash.slice(1)
const noteView = document.querySelector('pre')

// unlock throws only for a Locked Note it can't read, so any Passcode tells us if the link is usable
const isReadable = unlock(lockedNote, '').then(() => true, () => false)

isReadable.then((readable) => {
  noteView.textContent = readable ? lockedNote : 'This Secret link has no Locked Note'
})

// The unlock form is swapped in by htmx after load, so disable it once it arrives
document.addEventListener('htmx:load', async (event) => {
  const button = event.detail.elt.querySelector?.('button[type=submit]')
  if (button && !(await isReadable)) button.disabled = true
})

// Never let the form submit natively: that would put the Passcode in the URL
document.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (!(await isReadable)) return
  showNote(await unlock(lockedNote, event.target.elements.passcode.value))
})

// Every unlock result goes through the same formatting, so a wrong Passcode's gibberish looks no different
function showNote(note) {
  noteView.replaceChildren(...noteNodes(parse(note)))
  noteView.dataset.tried = ''
}
