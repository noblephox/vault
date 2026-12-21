/**
 * Base64url (RFC 4648 §5, no padding) & byte helpers matching the Rust backend.
 */

export function toBase64Url(bytes: Uint8Array): string {
  let binary = ""
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk)
    binary += String.fromCharCode(...slice)
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "")
}

const BASE64URL_RE = /^[A-Za-z0-9_-]+$/

export function fromBase64Url(encoded: string): Uint8Array<ArrayBuffer> {
  if (typeof encoded !== "string" || !BASE64URL_RE.test(encoded)) {
    throw new Error("Invalid base64url encoding.")
  }
  if (encoded.length % 4 === 1) {
    throw new Error("Invalid base64url length.")
  }
  const clean = encoded.replace(/-/g, "+").replace(/_/g, "/")
  const padLen = (4 - (clean.length % 4)) % 4
  const padded = clean + "=".repeat(padLen)
  const binary = atob(padded)
  const buf = new ArrayBuffer(binary.length)
  const out = new Uint8Array(buf)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  if (toBase64Url(out) !== encoded) {
    throw new Error("Non-canonical base64url encoding.")
  }
  return out
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(length)
  const out = new Uint8Array(buf)
  crypto.getRandomValues(out)
  return out
}

export function utf8Bytes(text: string): Uint8Array<ArrayBuffer> {
  const raw = new TextEncoder().encode(text)
  const buf = new ArrayBuffer(raw.byteLength)
  const out = new Uint8Array(buf)
  out.set(raw)
  raw.fill(0)
  return out
}

export function wipeBytes(bytes: Uint8Array | null | undefined): void {
  if (bytes) {
    bytes.fill(0)
  }
}
