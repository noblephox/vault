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

/**
 * Normalize a user-supplied Base32 secret (strip spaces, hyphens, padding, uppercase).
 */
export function normalizeBase32Secret(input: string): string {
  return input
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "")
    .replace(/=+$/g, "")
}

/**
 * Decode an RFC 4648 Base32 secret into raw key bytes. Throws on invalid characters.
 */
export function decodeBase32(input: string): Uint8Array<ArrayBuffer> {
  const clean = normalizeBase32Secret(input)
  if (!clean.length) {
    throw new Error("TOTP secret cannot be empty.")
  }

  let bits = 0
  let value = 0
  const bytes: number[] = []

  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i])
    if (idx === -1) {
      throw new Error(
        `Invalid Base32 character '${clean[i]}' in TOTP secret.`
      )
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
    return bytes.byteLength >= 10
  } catch {
    return false
  }
}

function webCryptoHashName(alg: TotpAlgorithm): "SHA-1" | "SHA-256" | "SHA-512" {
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
  const hmac = new Uint8Array(hmacBuf)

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
}

export type ParsedOtpAuth = {
  issuer: string
  account: string
  secret: string
  algorithm: TotpAlgorithm
  digits: TotpDigits
  period: number
}

/**
 * Parse a standard `otpauth://totp/...` URI into TOTP fields.
 */
export function parseOtpAuthUri(rawUri: string): ParsedOtpAuth {
  let url: URL
  try {
    url = new URL(rawUri.trim())
  } catch {
    throw new Error("Invalid otpauth URI format.")
  }

  if (url.protocol !== "otpauth:") {
    throw new Error("URI must start with otpauth://.")
  }
  const otpType = url.hostname.toLowerCase()
  if (otpType !== "totp") {
    throw new Error(`Only TOTP URIs are supported (received '${otpType}').`)
  }

  const secretRaw = url.searchParams.get("secret") ?? ""
  const secret = normalizeBase32Secret(secretRaw)
  const decodedSecret = decodeBase32(secret)
  if (decodedSecret.byteLength < 10) {
    throw new Error(
      "TOTP secret must decode to at least 10 bytes (16 Base32 characters)."
    )
  }

  const rawPath = url.pathname.replace(/^\/+/, "")
  let labelIssuer = ""
  let account = ""
  try {
    const colonIdx = rawPath.indexOf(":")
    if (colonIdx !== -1) {
      labelIssuer = decodeURIComponent(rawPath.slice(0, colonIdx)).trim()
      account = decodeURIComponent(rawPath.slice(colonIdx + 1)).trim()
    } else {
      account = decodeURIComponent(rawPath).trim()
    }
  } catch {
    throw new Error("Invalid URL encoding in otpauth label.")
  }

  const issuer = (
    url.searchParams.get("issuer")?.trim() ||
    labelIssuer ||
    "Authenticator"
  ).trim()

  const algParam = url.searchParams.get("algorithm")
  const algRaw = (algParam ?? "SHA1").toUpperCase().replace("-", "")
  if (algRaw !== "SHA1" && algRaw !== "SHA256" && algRaw !== "SHA512") {
    throw new Error(
      `Unsupported TOTP algorithm '${algParam}'. Supported: SHA1, SHA256, SHA512.`
    )
  }
  const algorithm: TotpAlgorithm = algRaw

  const digitsParam = url.searchParams.get("digits")
  const digitsRaw = digitsParam === null ? 6 : Number(digitsParam)
  if (digitsRaw !== 6 && digitsRaw !== 8) {
    throw new Error(
      `Unsupported TOTP digits '${digitsParam}'. Only 6 or 8 digits are supported.`
    )
  }
  const digits: TotpDigits = digitsRaw

  const periodParam = url.searchParams.get("period")
  const periodRaw = periodParam === null ? 30 : Number(periodParam)
  if (!Number.isFinite(periodRaw) || periodRaw < 15 || periodRaw > 120) {
    throw new Error(
      `Unsupported TOTP period '${periodParam}'. Period must be 15-120 seconds.`
    )
  }
  const period = Math.round(periodRaw)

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
  return `otpauth://totp/${label}?${params.toString()}`
}
