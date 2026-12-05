// Drives the real pages in headless Chrome over the DevTools Protocol, with no npm dependencies.
// Serves the repo root over HTTP, since htmx can't fetch components from file://.

import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, readFile, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'

const root = join(import.meta.dirname, '..')
// Chrome DevTools Protocol modifier bits
export const CTRL = 2
export const META = 4
export const SHIFT = 8
// Viewports for open(): a phone with touch, and a wide desktop screen
export const PHONE = { width: 375, height: 812, deviceScaleFactor: 2, mobile: true, touch: true }
export const DESKTOP = { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false, touch: false }
const contentTypes = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
}

export async function openBrowser() {
  const server = await serve()
  const origin = `http://localhost:${server.address().port}`
  const profile = mkdtempSync(join(tmpdir(), 'arcanote-chrome-'))
  const chrome = spawn(findChrome(), [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    // GitHub's Ubuntu runners block Chrome's sandbox
    ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    'about:blank',
  ])
  const cdp = await connect(await debuggerUrl(chrome))

  return {
    grantClipboard: () => cdp.send('Browser.grantPermissions', {
      origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'],
    }),
    denyClipboard: () => cdp.send('Browser.setPermission', {
      origin, permission: { name: 'clipboard-write' }, setting: 'denied',
    }),
    open: (path, { viewport } = {}) => openPage(cdp, origin + path, viewport),
    async close() {
      const exited = new Promise((resolve) => chrome.once('exit', resolve))
      await cdp.send('Browser.close')
      await exited
      cdp.close()
      server.close()
      // Chrome's helper processes can still be writing to the profile for a moment
      rmSync(profile, { recursive: true, force: true, maxRetries: 10 })
    },
  }
}

async function openPage(cdp, url, viewport) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  const send = (method, params) => cdp.send(method, params, sessionId)
  // Clipboard reads need a focused page
  await send('Emulation.setFocusEmulationEnabled', { enabled: true })
  if (viewport) {
    const { touch, ...metrics } = viewport
    await send('Emulation.setDeviceMetricsOverride', metrics)
    await send('Emulation.setTouchEmulationEnabled', { enabled: touch })
  }

  const page = {
    async goto(url) {
      await send('Page.navigate', { url })
      await page.waitFor('document.readyState === "complete" && !document.querySelector("[hx-trigger=load]")')
    },
    async evaluate(expression) {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression, awaitPromise: true, returnByValue: true,
      })
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
      return result.value
    },
    async waitFor(expression, timeout = 5000) {
      const deadline = Date.now() + timeout
      while (!(await page.evaluate(expression))) {
        if (Date.now() > deadline) throw new Error(`Timed out waiting for ${expression}`)
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    },
    // The text of an element as lines of runs { text, bold, italic, strike }, read from computed styles
    formatting(selector) {
      return page.evaluate(`(() => {
        const root = document.querySelector(${JSON.stringify(selector)})
        const lines = [[]]
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const style = getComputedStyle(node.parentElement)
          let struck = false
          for (let element = node.parentElement; element && root.contains(element); element = element.parentElement) {
            struck ||= getComputedStyle(element).textDecorationLine.includes('line-through')
          }
          const formats = { bold: Number(style.fontWeight) >= 600, italic: style.fontStyle === 'italic', strike: struck }
          node.data.split('\\n').forEach((text, i) => {
            if (i > 0) lines.push([])
            const line = lines.at(-1)
            const last = line.at(-1)
            if (!text) return
            if (last && last.bold === formats.bold && last.italic === formats.italic && last.strike === formats.strike) last.text += text
            else line.push({ text, ...formats })
          })
        }
        return lines
      })()`)
    },
    async type(selector, text) {
      await page.evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`)
      // One character at a time, as a person types
      for (const { segment } of new Intl.Segmenter().segment(text)) await send('Input.insertText', { text: segment })
    },
    // Text entered through an input method: composed first, then committed
    async compose(selector, text) {
      await page.evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`)
      await send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
      await send('Input.insertText', { text })
    },
    // A real key press. key is a KeyboardEvent key ('Enter', 'Tab', ' ', 'b'); commands are Chrome editing
    // commands such as 'selectAll' or 'paste' that a shortcut would trigger
    async press(key, { modifiers = 0, commands = [] } = {}) {
      const named = {
        Enter: { keyCode: 13, text: '\r' },
        Backspace: { keyCode: 8 },
        ArrowLeft: { keyCode: 37 },
        ArrowRight: { keyCode: 39 },
        Tab: { keyCode: 9 },
        ' ': { keyCode: 32, text: ' ', code: 'Space' },
      }
      const letter = { keyCode: key.toUpperCase().charCodeAt(0), code: `Key${key.toUpperCase()}` }
      const { keyCode, text, code = key } = named[key] ?? letter
      const typed = modifiers & ~SHIFT ? undefined : text
      await send('Input.dispatchKeyEvent', {
        type: typed ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: keyCode, modifiers, text: typed, commands,
      })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, modifiers })
    },
    // As if the person had asked their system for less motion
    preferReducedMotion: () => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }),
    // Takes over the page's clock from now on: timers and performance.now() only move when tick(ms) is called
    async fakeClock() {
      await page.evaluate(`(() => {
        let now = performance.now()
        let nextId = 1
        const timers = new Map()
        performance.now = () => now
        window.setTimeout = (callback, delay = 0) => {
          timers.set(nextId, { callback, at: now + delay })
          return nextId++
        }
        window.clearTimeout = (id) => timers.delete(id)
        window.tickClock = (ms) => {
          const until = now + ms
          for (;;) {
            const [id, timer] = [...timers].sort(([, a], [, b]) => a.at - b.at).find(([, { at }]) => at <= until) ?? []
            if (!timer) break
            timers.delete(id)
            now = timer.at
            timer.callback()
          }
          now = until
        }
      })()`)
    },
    tick: (ms) => page.evaluate(`tickClock(${ms})`),
    // Moves the mouse onto an element, or off the page when there's no selector
    async hover(selector) {
      const { x, y } = selector
        ? await page.evaluate(`(() => {
            const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect()
            return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
          })()`)
        : { x: 0, y: 0 }
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    },
    // A real mouse click, scrolling the element into view first as a person would; modifiers is CDP's bit field
    async click(selector, { modifiers = 0 } = {}) {
      const { x, y } = await page.evaluate(`(() => {
        const element = document.querySelector(${JSON.stringify(selector)})
        element.scrollIntoView({ block: 'center', behavior: 'instant' })
        const box = element.getBoundingClientRect()
        return { x: box.left + Math.min(box.width / 2, 20), y: box.top + box.height / 2 }
      })()`)
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, modifiers, button: 'left', clickCount: 1 })
      }
    },
  }
  await page.goto(url)
  return page
}

function serve() {
  const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname
    const file = join(root, path === '/' ? 'index.html' : path)
    readFile(file, (error, body) => {
      if (error || !file.startsWith(root)) return response.writeHead(404).end()
      response.writeHead(200, { 'content-type': contentTypes[extname(file)] ?? 'text/plain' }).end(body)
    })
  })
  return new Promise((resolve) => server.listen(0, 'localhost', () => resolve(server)))
}

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  if (existsSync(mac)) return mac
  for (const name of ['google-chrome', 'chromium', 'chromium-browser']) {
    try {
      return execFileSync('which', [name], { encoding: 'utf8' }).trim()
    } catch {}
  }
  throw new Error('Chrome not found; set CHROME_PATH')
}

function debuggerUrl(chrome) {
  return new Promise((resolve, reject) => {
    let output = ''
    chrome.stderr.on('data', (chunk) => {
      output += chunk
      const match = output.match(/DevTools listening on (ws:\/\/\S+)/)
      if (match) resolve(match[1])
    })
    chrome.once('exit', () => reject(new Error(`Chrome exited before DevTools was ready:\n${output}`)))
  })
}

async function connect(url) {
  const socket = new WebSocket(url)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = reject
  })
  let lastId = 0
  const pending = new Map()
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    const call = pending.get(message.id)
    if (!call) return
    pending.delete(message.id)
    if (message.error) call.reject(new Error(message.error.message))
    else call.resolve(message.result)
  }
  return {
    send(method, params = {}, sessionId) {
      const id = ++lastId
      socket.send(JSON.stringify({ id, method, params, sessionId }))
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
    },
    close: () => socket.close(),
  }
}
