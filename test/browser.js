// Drives the real pages in headless Chrome over the DevTools Protocol, with no npm dependencies.
// Serves the repo root over HTTP, since htmx can't fetch components from file://.

import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, readFile, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'

const root = join(import.meta.dirname, '..')
const contentTypes = { '.html': 'text/html', '.js': 'text/javascript' }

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
    open: (path) => openPage(cdp, origin + path),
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

async function openPage(cdp, url) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  const send = (method, params) => cdp.send(method, params, sessionId)
  // Clipboard reads need a focused page
  await send('Emulation.setFocusEmulationEnabled', { enabled: true })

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
    async type(selector, text) {
      await page.evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`)
      await send('Input.insertText', { text })
    },
    // A real mouse click; modifiers is CDP's bit field
    async click(selector, { modifiers = 0 } = {}) {
      const { x, y } = await page.evaluate(`(() => {
        const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect()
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
