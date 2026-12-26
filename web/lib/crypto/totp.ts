export type TotpAlgorithm = "SHA1" | "SHA256" | "SHA512"
export type TotpDigits = 6 | 8

export type TotpParams = {
  secret: string
  algorithm: TotpAlgorithm
  digits: TotpDigits
  period: number
}

export type TotpCodeResult = {
  code: string
  formatted: string
  remainingSec: number
  periodSec: number
  progress: number
}

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/
const MAX_LABEL_FIELD_LENGTH = 256

/**
 * The one way a Base32 secret is written and stored: capitals, no spaces, hyphens
 * or padding, and the spare bits of its last letter at zero. Those bits are not
 * part of the key, but older builds refuse a whole vault over them.
 */
export function normalizeBase32Secret(input: string): string {
  const clean = input
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "")
    .replace(/=+$/g, "")
  const last = BASE32_ALPHABET.indexOf(clean.slice(-1))
  const spareBits = (clean.length * 5) % 8
  // Five or more: a length no secret has. Decoding says so.
  if (!clean || last === -1 || spareBits > 4) return clean
  return clean.slice(0, -1) + BASE32_ALPHABET[(last >> spareBits) << spareBits]
}

/**
 * Decode an RFC 4648 Base32 secret into raw key bytes. Throws on invalid characters.
 */
export function decodeBase32(input: string): Uint8Array<ArrayBuffer> {
  const clean = normalizeBase32Secret(input)
  if (!clean.length) {
    throw new Error("TOTP secret cannot be empty.")
  }
  if ([1, 3, 6].includes(clean.length % 8)) {
    throw new Error("Invalid Base32 length in TOTP secret.")
  }

  let bits = 0
  let value = 0
  const bytes: number[] = []

  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i])
    if (idx === -1) {
      throw new Error(`Invalid Base32 character '${clean[i]}' in TOTP secret.`)
    }
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes.push((value >>> bits) & 0xff)
    }
  }

  if (bytes.length === 0) {
    throw new Error("TOTP secret is too short.")
  }

  const buf = new ArrayBuffer(bytes.length)
  const out = new Uint8Array(buf)
  out.set(bytes)
  return out
}

export function isValidBase32Secret(input: string): boolean {
  try {
    const bytes = decodeBase32(input)
    try {
      return bytes.byteLength >= 10
    } finally {
      bytes.fill(0)
    }
  } catch {
    return false
  }
}

function webCryptoHashName(
  alg: TotpAlgorithm
): "SHA-1" | "SHA-256" | "SHA-512" {
  switch (alg) {
    case "SHA1":
      return "SHA-1"
    case "SHA256":
      return "SHA-256"
    case "SHA512":
      return "SHA-512"
  }
}

export function formatTotpCode(code: string): string {
  if (code.length === 6) return `${code.slice(0, 3)} ${code.slice(3)}`
  if (code.length === 8) return `${code.slice(0, 4)} ${code.slice(4)}`
  return code
}

/**
 * Compute RFC 6238 TOTP code for the given parameters and timestamp (ms).
 */
export async function generateTotpCode(
  params: TotpParams,
  nowMs: number
): Promise<TotpCodeResult> {
  const periodSec = Math.max(15, Math.min(120, Math.floor(params.period || 30)))
  const digits: TotpDigits = params.digits === 8 ? 8 : 6
  const epochSec = Math.floor(nowMs / 1000)
  const counter = Math.floor(epochSec / periodSec)
  const elapsed = epochSec % periodSec
  const remainingSec = periodSec - elapsed
  const progress = (remainingSec / periodSec) * 100

  const keyBytes = decodeBase32(params.secret)
  let hmac: Uint8Array | null = null
  try {
    const counterBuf = new ArrayBuffer(8)
    const view = new DataView(counterBuf)
    const high = Math.floor(counter / 0x100000000)
    const low = counter >>> 0
    view.setUint32(0, high, false)
    view.setUint32(4, low, false)

    const hmacKey = await crypto.subtle.importKey(
      "raw",
      keyBytes,
      { name: "HMAC", hash: webCryptoHashName(params.algorithm) },
      false,
      ["sign"]
    )
    const hmacBuf = await crypto.subtle.sign("HMAC", hmacKey, counterBuf)
    hmac = new Uint8Array(hmacBuf)

    const offset = hmac[hmac.length - 1] & 0x0f
    const binary =
      ((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)

    const mod = 10 ** digits
    const code = String(binary % mod).padStart(digits, "0")

    return {
      code,
      formatted: formatTotpCode(code),
      remainingSec,
      periodSec,
      progress,
    }
  } finally {
    keyBytes.fill(0)
    hmac?.fill(0)
  }
}

export type ParsedOtpAuth = {
  issuer: string
  account: string
  secret: string
  algorithm: TotpAlgorithm
  digits: TotpDigits
  period: number
}

const NO_LINK =
  "This is not a setup link. Copy the whole link, it starts with otpauth://"
const DAMAGED_LINK = "This setup link is damaged. Copy the whole link again"

/**
 * Parse a standard `otpauth://totp/...` URI into TOTP fields. What it throws is
 * shown under the field, where the URI is called a setup link.
 */
export function parseOtpAuthUri(rawUri: string): ParsedOtpAuth {
  let url: URL
  try {
    url = new URL(rawUri.trim())
  } catch {
    throw new Error(NO_LINK)
  }

  if (url.protocol !== "otpauth:") {
    throw new Error(NO_LINK)
  }
  if (url.username || url.password || url.port || url.hash) {
    throw new Error(DAMAGED_LINK)
  }
  const otpType = url.hostname.toLowerCase()
  if (otpType !== "totp") {
    throw new Error(
      "This link is for another kind of code. Ask the service for codes that change with time"
    )
  }

  const secretRaw = url.searchParams.get("secret") ?? ""
  const secret = normalizeBase32Secret(secretRaw)
  if (!isValidBase32Secret(secret)) {
    throw new Error(
      "The secret key in this link is missing or not complete. Copy the whole link again"
    )
  }

  const rawPath = url.pathname.replace(/^\/+/, "")
  const queryIssuer = url.searchParams.get("issuer")?.trim() ?? ""
  let labelIssuer = ""
  let account = ""
  try {
    const decodedWhole = !rawPath.includes(":")
      ? decodeURIComponent(rawPath).trim()
      : null
    if (queryIssuer && decodedWhole !== null && decodedWhole === queryIssuer) {
      labelIssuer = queryIssuer
      account = ""
    } else {
      const literalColon = rawPath.indexOf(":")
      if (literalColon !== -1) {
        labelIssuer = decodeURIComponent(rawPath.slice(0, literalColon)).trim()
        account = decodeURIComponent(rawPath.slice(literalColon + 1)).trim()
      } else {
        const encodedColon = /%3a/i.exec(rawPath)
        if (encodedColon) {
          labelIssuer = decodeURIComponent(
            rawPath.slice(0, encodedColon.index)
          ).trim()
          account = decodeURIComponent(
            rawPath.slice(encodedColon.index + encodedColon[0].length)
          ).trim()
        } else {
          account = decodedWhole ?? decodeURIComponent(rawPath).trim()
        }
      }
    }
  } catch {
    throw new Error(DAMAGED_LINK)
  }

  const issuer = (queryIssuer || labelIssuer || "Authenticator").trim()

  if (CONTROL_CHARS_RE.test(issuer) || CONTROL_CHARS_RE.test(account)) {
    throw new Error(DAMAGED_LINK)
  }
  if (
    issuer.length > MAX_LABEL_FIELD_LENGTH ||
    account.length > MAX_LABEL_FIELD_LENGTH
  ) {
    throw new Error(
      `A name in this link is longer than ${MAX_LABEL_FIELD_LENGTH} characters. Fill in the fields by hand`
    )
  }

  const algParam = url.searchParams.get("algorithm")
  const algRaw = (algParam ?? "SHA1").toUpperCase().replace("-", "")
  if (algRaw !== "SHA1" && algRaw !== "SHA256" && algRaw !== "SHA512") {
    throw new Error(
      "Vault needs a link with SHA-1, SHA-256 or SHA-512. Ask the service for another one"
    )
  }
  const algorithm: TotpAlgorithm = algRaw

  const digitsParam = url.searchParams.get("digits")
  const digitsRaw = digitsParam === null ? 6 : Number(digitsParam)
  if (digitsRaw !== 6 && digitsRaw !== 8) {
    throw new Error(
      "Vault needs a link for 6 or 8 digits. Ask the service for another one"
    )
  }
  const digits: TotpDigits = digitsRaw

  const periodParam = url.searchParams.get("period")
  const periodRaw = periodParam === null ? 30 : Number(periodParam)
  if (!Number.isInteger(periodRaw) || periodRaw < 15 || periodRaw > 120) {
    throw new Error(
      "Vault needs a link with a period of 15 to 120 seconds. Ask the service for another one"
    )
  }
  const period = periodRaw

  return {
    issuer,
    account,
    secret,
    algorithm,
    digits,
    period,
  }
}

/**
 * Build a standard `otpauth://totp/...` URI for exporting/migrating a TOTP entry.
 */
export function buildOtpAuthUri(entry: ParsedOtpAuth): string {
  const issuer = entry.issuer.trim()
  const account = entry.account.trim()
  const label = issuer
    ? account
      ? `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`
      : encodeURIComponent(issuer)
    : encodeURIComponent(account)
  const params = new URLSearchParams({
    secret: normalizeBase32Secret(entry.secret),
    issuer,
    algorithm: entry.algorithm,
    digits: String(entry.digits),
    period: String(entry.period),
  })
  // Some apps show a "+" as it is.
  return `otpauth://totp/${label}?${params.toString().replace(/\+/g, "%20")}`
}
