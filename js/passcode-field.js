// The eye button beside each Passcode field shows or hides what was typed. The forms arrive via
// htmx, so listen on the document

// A mouse or finger press on the eye mustn't take focus from the field, so the caret and the phone keyboard stay
document.addEventListener('mousedown', (event) => {
  if (event.target.closest?.('.show-passcode')) event.preventDefault()
})

document.addEventListener('click', (event) => {
  const eye = event.target.closest?.('.show-passcode')
  if (!eye) return
  const passcode = eye.closest('.passcode-field').querySelector('input')
  const show = passcode.type === 'password'
  passcode.type = show ? 'text' : 'password'
  eye.setAttribute('aria-pressed', show)
})
