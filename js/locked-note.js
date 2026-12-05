// Locks and unlocks Notes as described in docs/adr/0001-obfuscation-not-encryption.md.
// Locked Note = base64url(version | salt | compression flag | scrambled bytes)
// llms.txt tells AI agents to import lock from this file's path, so keep both stable.

const VERSION = 1
const SALT_LENGTH = 8
const SALT_OFFSET = 1
const FLAG_OFFSET = SALT_OFFSET + SALT_LENGTH
const HEADER_LENGTH = FLAG_OFFSET + 1
const UNCOMPRESSED = 0
const COMPRESSED = 1

export async function lock(note, passcode) {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH))
  const plain = new TextEncoder().encode(note)
  const compressed = await transform(plain, new CompressionStream('deflate-raw'))
  const flag = compressed.length < plain.length ? COMPRESSED : UNCOMPRESSED
  const bytes = flag === COMPRESSED ? compressed : plain

  const lockedNote = new Uint8Array(HEADER_LENGTH + bytes.length)
  lockedNote[0] = VERSION
  lockedNote.set(salt, SALT_OFFSET)
  lockedNote[FLAG_OFFSET] = flag
  lockedNote.set(scramble(bytes, passcode, salt), HEADER_LENGTH)
  return toBase64url(lockedNote)
}

// Throws only when the Locked Note can't be read, never for a wrong Passcode
export async function unlock(lockedNote, passcode) {
  const bytes = fromBase64url(lockedNote)
  if (bytes.length < HEADER_LENGTH) throw new Error('Locked Note is too short')
  if (bytes[0] !== VERSION) throw new Error(`Unknown Locked Note version ${bytes[0]}`)
  const salt = bytes.subarray(SALT_OFFSET, FLAG_OFFSET)
  const flag = bytes[FLAG_OFFSET]
  if (flag !== COMPRESSED && flag !== UNCOMPRESSED) throw new Error(`Unknown compression flag ${flag}`)
  const descrambled = scramble(bytes.subarray(HEADER_LENGTH), passcode, salt)
  const plain = flag === COMPRESSED ? await decompress(descrambled) : descrambled
  return new TextDecoder().decode(plain)
}

// A wrong Passcode yields bytes that aren't valid deflate data. Show them as gibberish
// rather than an error, so unlocking never confirms whether a guess was right.
async function decompress(bytes) {
  try {
    return await transform(bytes, new DecompressionStream('deflate-raw'))
  } catch {
    return bytes
  }
}

async function transform(bytes, stream) {
  const response = new Response(new Blob([bytes]).stream().pipeThrough(stream))
  return new Uint8Array(await response.arrayBuffer())
}

// XOR with a keystream; applying it twice with the same Passcode and salt restores the bytes
function scramble(bytes, passcode, salt) {
  const next = sfc32(...cyrb128(passcode + toBase64url(salt)))
  const out = new Uint8Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) out[i] = bytes[i] ^ (next() & 0xff)
  return out
}

function cyrb128(str) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762
  for (let i = 0, k; i < str.length; i++) {
    k = str.charCodeAt(i)
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067)
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233)
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213)
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179)
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067)
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233)
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213)
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179)
  h1 ^= h2 ^ h3 ^ h4
  h2 ^= h1
  h3 ^= h1
  h4 ^= h1
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0]
}

function sfc32(a, b, c, d) {
  return () => {
    a |= 0; b |= 0; c |= 0; d |= 0
    const t = (((a + b) | 0) + d) | 0
    d = (d + 1) | 0
    a = b ^ (b >>> 9)
    b = (c + (c << 3)) | 0
    c = (c << 21) | (c >>> 11)
    c = (c + t) | 0
    return t >>> 0
  }
}

function toBase64url(bytes) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64url(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('Locked Note is not base64url')
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}
