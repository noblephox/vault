import { guessBits } from "@/lib/crypto/strength"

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

/** The least bits for each label. Three random words are fair, four are strong. */
const FAIR_BITS = 38
const STRONG_BITS = 47
const VERY_STRONG_BITS = 62

/** How hard a password is to guess: a label to go by, never a reason to refuse one. */
export function assessPassphraseStrength(passphrase: string): PassphraseStrength {
  if (!passphrase) {
    return {
      score: 0,
      label: "Empty",
      tone: "neutral",
      entropyBits: 0,
      hint: "Four or more random words work well.",
    }
  }

  const entropyBits = Math.round(guessBits(passphrase))

  if (passphrase.length < 10) {
    return {
      score: 1,
      label: "Weak",
      tone: "danger",
      entropyBits,
      hint: "Too short. Use at least 10 characters.",
    }
  }
  if (entropyBits < FAIR_BITS) {
    return {
      score: 1,
      label: "Weak",
      tone: "danger",
      entropyBits,
      hint: "Easy to guess. Try four or more random words.",
    }
  }
  if (entropyBits < STRONG_BITS) {
    return {
      score: 2,
      label: "Fair",
      tone: "warn",
      entropyBits,
      hint: "Could be guessed. Add another random word.",
    }
  }
  if (entropyBits < VERY_STRONG_BITS) {
    return {
      score: 3,
      label: "Strong",
      tone: "info",
      entropyBits,
      hint: "Hard to guess. Do not use it anywhere else.",
    }
  }
  return {
    score: 4,
    label: "Very strong",
    tone: "ok",
    entropyBits,
    hint: "Very hard to guess. Do not use it anywhere else.",
  }
}
