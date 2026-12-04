import { lock } from './locked-note.js'

// The lock form is swapped in by htmx after load, so listen on the document.
// Native validation blocks submit until the Note and Passcode are filled in.
document.addEventListener('submit', async (event) => {
  const form = event.target
  if (!form.elements['secret-link']) return
  event.preventDefault()

  const lockedNote = await lock(form.elements.note.value, form.elements.passcode.value)
  form.elements['secret-link'].value = new URL(`note.html#${lockedNote}`, location.href).href
})
