// Notifications rise into the stack the notifications component puts on the page. The stack is a polite
// live region, so each one is announced without taking focus

const SHOWN_MS = 10000
// Enough to see a few results without covering a phone screen
const MOST_SHOWN = 3

// Shows text as a notification of the given kind: 'success' or 'error'
export function notify(text, kind) {
  const notification = document.createElement('div')
  notification.className = 'notification'
  notification.dataset.kind = kind
  const icon = document.createElement('span')
  icon.className = 'notification-icon'
  icon.setAttribute('aria-hidden', 'true')
  const message = document.createElement('p')
  message.textContent = text
  const dismissButton = document.createElement('button')
  dismissButton.type = 'button'
  dismissButton.className = 'notification-dismiss'
  dismissButton.setAttribute('aria-label', 'Dismiss')
  dismissButton.addEventListener('click', () => dismiss(notification))
  notification.append(icon, message, dismissButton)

  document.querySelector('.notifications').append(notification)
  // Ones already fading out don't count, so a new one never pushes out one still being read
  const shown = document.querySelectorAll('.notification:not([data-leaving])')
  for (const oldest of [...shown].slice(0, -MOST_SHOWN)) oldest.remove()
  runOutTime(notification)
}

// Dismisses every notification, as when what they describe is no longer on the page
export function dismissAll() {
  for (const notification of document.querySelectorAll('.notification')) dismiss(notification)
}

// Counts down the notification's time, holding it while the pointer is over it or focus is inside it,
// so nobody loses it halfway through reading
function runOutTime(notification) {
  let left = SHOWN_MS
  let startedAt
  let timer
  let hovered = false
  let focused = false
  const run = () => {
    startedAt = performance.now()
    timer = setTimeout(() => dismiss(notification), left)
  }
  const hold = () => {
    clearTimeout(timer)
    timer = undefined
    left -= performance.now() - startedAt
  }
  const holdOrRun = () => {
    if (hovered || focused) {
      if (timer !== undefined) hold()
    } else if (timer === undefined) {
      run()
    }
  }
  notification.addEventListener('pointerenter', () => {
    hovered = true
    holdOrRun()
  })
  notification.addEventListener('pointerleave', () => {
    hovered = false
    holdOrRun()
  })
  notification.addEventListener('focusin', () => {
    focused = true
    holdOrRun()
  })
  notification.addEventListener('focusout', () => {
    focused = false
    holdOrRun()
  })
  run()
}

// Fades the notification out, then removes it. With reduced motion nothing animates, so it goes at once.
// A keyboard user dismissing it moves on to the next notification's Dismiss button rather than losing their place
async function dismiss(notification) {
  if (notification.contains(document.activeElement)) {
    const next = notification.nextElementSibling ?? notification.previousElementSibling
    next?.querySelector('.notification-dismiss').focus()
  }
  notification.dataset.leaving = ''
  await Promise.allSettled(notification.getAnimations().map((animation) => animation.finished))
  notification.remove()
}
