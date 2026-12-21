const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
const LOWER = "abcdefghijklmnopqrstuvwxyz"
const DIGITS = "0123456789"
const SYMBOLS = "!@#$%^&*()-_=+[]{}|;:,.<>?"
const AMBIGUOUS = new Set(["I", "l", "1", "O", "0"])

export type PasswordGenOptions = {
  length: number
  uppercase: boolean
  lowercase: boolean
  digits: boolean
  symbols: boolean
  excludeAmbiguous: boolean
}

export const DEFAULT_PASSWORD_GEN_OPTIONS: PasswordGenOptions = {
  length: 20,
  uppercase: true,
  lowercase: true,
  digits: true,
  symbols: true,
  excludeAmbiguous: false,
}

/** Unbiased random integer in [0, max) using crypto.getRandomValues rejection sampling. */
function randomIndex(max: number): number {
  if (max <= 1) return 0
  const limit = Math.floor(0x100000000 / max) * max
  const buf = new Uint32Array(1)
  while (true) {
    crypto.getRandomValues(buf)
    if (buf[0] < limit) {
      return buf[0] % max
    }
  }
}

function filterChars(chars: string, excludeAmbiguous: boolean): string {
  if (!excludeAmbiguous) return chars
  return [...chars].filter((ch) => !AMBIGUOUS.has(ch)).join("")
}

export function generatePassword(
  options: PasswordGenOptions = DEFAULT_PASSWORD_GEN_OPTIONS
): string {
  const rawLength = Number.isFinite(options.length)
    ? options.length
    : DEFAULT_PASSWORD_GEN_OPTIONS.length
  const length = Math.max(8, Math.min(128, Math.floor(rawLength)))
  const pools: string[] = []
  if (options.uppercase) pools.push(filterChars(UPPER, options.excludeAmbiguous))
  if (options.lowercase) pools.push(filterChars(LOWER, options.excludeAmbiguous))
  if (options.digits) pools.push(filterChars(DIGITS, options.excludeAmbiguous))
  if (options.symbols) pools.push(filterChars(SYMBOLS, options.excludeAmbiguous))

  const activePools = pools.filter((p) => p.length > 0)
  if (activePools.length === 0) {
    activePools.push(
      filterChars(LOWER, options.excludeAmbiguous),
      filterChars(DIGITS, options.excludeAmbiguous)
    )
  }

  const combined = activePools.join("")
  const chars: string[] = []

  // Guarantee at least one character from each selected pool when length permits.
  for (const pool of activePools) {
    if (chars.length < length) {
      chars.push(pool[randomIndex(pool.length)])
    }
  }
  while (chars.length < length) {
    chars.push(combined[randomIndex(combined.length)])
  }

  // Fisher-Yates shuffle using CSPRNG.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1)
    const tmp = chars[i]
    chars[i] = chars[j]
    chars[j] = tmp
  }

  return chars.join("")
}

export type PassphraseStrength = {
  score: 0 | 1 | 2 | 3 | 4
  label: "Empty" | "Weak" | "Fair" | "Strong" | "Very strong"
  tone: "neutral" | "danger" | "warn" | "info" | "ok"
  entropyBits: number
  hint: string
}

export function assessPassphraseStrength(passphrase: string): PassphraseStrength {
  if (!passphrase) {
    return {
      score: 0,
      label: "Empty",
      tone: "neutral",
      entropyBits: 0,
      hint: "Use at least 10 characters with mixed character classes.",
    }
  }

  let pool = 0
  if (/[a-z]/.test(passphrase)) pool += 26
  if (/[A-Z]/.test(passphrase)) pool += 26
  if (/[0-9]/.test(passphrase)) pool += 10
  if (/[^a-zA-Z0-9\s]/.test(passphrase)) pool += 32
  if (/\s/.test(passphrase)) pool += 2

  const uniqueChars = new Set(passphrase).size
  const repetitionFactor = Math.min(1, uniqueChars / Math.max(1, passphrase.length * 0.65))
  const entropyBits = Math.round(
    passphrase.length * Math.log2(Math.max(pool, 2)) * (0.5 + 0.5 * repetitionFactor)
  )

  if (passphrase.length < 10 || entropyBits < 42) {
    return {
      score: 1,
      label: "Weak",
      tone: "danger",
      entropyBits,
      hint: "Aim for 10-12+ characters with mixed case, digits, and symbols.",
    }
  }
  if (entropyBits < 56) {
    return {
      score: 2,
      label: "Fair",
      tone: "warn",
      entropyBits,
      hint: "Good with Argon2id; adding symbols or 2 more characters hardens it further.",
    }
  }
  if (entropyBits < 74) {
    return {
      score: 3,
      label: "Strong",
      tone: "info",
      entropyBits,
      hint: "Strong passphrase paired with slow Argon2id derivation.",
    }
  }
  return {
    score: 4,
    label: "Very strong",
    tone: "ok",
    entropyBits,
    hint: "High character diversity — avoid common words or reused phrases.",
  }
}
