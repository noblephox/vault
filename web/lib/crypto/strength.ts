import { COMMON_WORDS, KNOWN_PHRASES } from "@/lib/crypto/common-words"

/**
 * How many guesses a password takes, as bits (one more bit: twice the guesses).
 *
 * A guesser does not try every character. He tries common words, names, years,
 * keyboard rows, runs and repeats first, then what is left. So the password is cut
 * into such pieces in the cheapest way there is, and each piece costs what it
 * would cost him. Everything is worked out here from a bundled list of words.
 */

/** Any word off the list. Four of them at random are a fair passphrase. */
const WORD_BITS = 12
/** A word that is not on the list but reads like one; a long one may be two. */
const otherWordBits = (size: number) => 15 + 2.5 * Math.max(0, size - 7)
const YEAR_BITS = 7
const DATE_BITS = 14
/** Longer than this adds nothing to the label, only time. */
const MAX_JUDGED = 128
const MAX_WORD = 14

/** Phrases everybody knows, with or without spaces: each is one guess, like a word. */
const KNOWN = new RegExp(
  KNOWN_PHRASES.trim()
    .split("\n")
    .map((phrase) => phrase.split(" ").join("[^a-z0-9]*"))
    .join("|"),
  "gi"
)

/** Keys beside each other, and orders everybody knows. Read both ways. */
const ROWS = [
  "abcdefghijklmnopqrstuvwxyz",
  "01234567890",
  "qwertyuiop[]",
  "asdfghjkl;'",
  "zxcvbnm,./",
  "qwertzuiop",
  "yxcvbnm",
  "azertyuiop",
  "qsdfghjklm",
  "wxcvbn",
  "!@#$%^&*()_+",
  "1qaz2wsx3edc4rfv5tgb6yhn7ujm8ik,9ol.0p;/",
  "1q2w3e4r5t6y7u8i9o0p",
  "qawsedrftgyhujikolp",
  "147258369",
  "02468",
  "13579",
  "3141592653589793",
  "йцукенгшщзхъ",
  "фывапролджэ",
  "ячсмитьбю",
  "абвгдеёжзийклмнопрстуфхцчшщъыьэюя",
]

const LOOKALIKES: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
  "!": "i",
}

/** Four letters without a vowel: "xcvb", or a word typed on another layout. */
const NO_VOWEL = /[^aeiouy]{4}/

const turned = (text: string) => [...text].reverse().join("")

type Lists = {
  words: Set<string>
  pairs: Set<string>
  rows: string[]
  /** Every three keys in a row, to rule most pieces out at once. */
  threes: Set<string>
}
let lists: Lists | null = null

function getLists(): Lists {
  if (lists) return lists
  const words = new Set(COMMON_WORDS.trim().split(/\s+/))
  const seen = new Map<string, number>()
  for (const word of words) {
    if (NO_VOWEL.test(word)) continue
    for (let i = 1; i < word.length; i++) {
      const pair = word.slice(i - 1, i + 1)
      seen.set(pair, (seen.get(pair) ?? 0) + 1)
    }
  }
  const pairs = new Set([...seen].filter(([, n]) => n >= 6).map(([p]) => p))
  const rows = [...ROWS, ...ROWS.map(turned)]
  const threes = new Set<string>()
  for (const row of rows) {
    for (let i = 3; i <= row.length; i++) threes.add(row.slice(i - 3, i))
  }
  lists = { words, pairs, rows, threes }
  return lists
}

/** Do its letters follow each other as they do in words? */
function readsLikeAWord(text: string, pairs: Set<string>): boolean {
  if (!/^\p{L}+$/u.test(text)) return false
  // Letters of another alphabet: no list to tell, so take it for a word.
  if (!/^[a-z]+$/.test(text)) return true
  if (NO_VOWEL.test(text)) return false
  // Rare pairs: none in a short word, one in a long one.
  let odd = 0
  for (let i = 1; i < text.length; i++) {
    if (!pairs.has(text.slice(i - 1, i + 1))) odd++
  }
  return odd <= (text.length > 7 ? 1 : 0)
}

/** What writing a word in another case costs: small, First and ALL are free guesses. */
function caseBits(piece: string): number {
  if (piece === piece.toLowerCase()) return 0
  if (piece === piece.toUpperCase()) return 1
  if (piece.slice(1) === piece.slice(1).toLowerCase()) return 1
  return Math.min(piece.length, 6)
}

function isDate(digits: string): boolean {
  const ok = (day: string, month: string) =>
    +day >= 1 && +day <= 31 && +month >= 1 && +month <= 12
  const [a, b, c] = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 6)]
  if (digits.length === 6) return ok(a, b) || ok(b, a) || ok(c, b)
  if (digits.length !== 8) return false
  if (/^(19|20)/.test(digits)) return ok(digits.slice(6), c)
  return /^(19|20)/.test(digits.slice(4)) && (ok(a, b) || ok(b, a))
}

export function guessBits(password: string): number {
  const { words, pairs, rows, threes } = getLists()
  // Without accents: "pässword" is no better than "password".
  const chars = [
    ...password
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .replace(KNOWN, "password"),
  ].slice(0, MAX_JUDGED)
  const n = chars.length
  const low = chars.map((c) => c.toLowerCase())
  const plain = low.map((c) => LOOKALIKES[c] ?? c)
  const isDigit = chars.map((c) => /[0-9]/.test(c))

  // One character off nothing known: as many as the kinds in use allow.
  let kinds = 0
  if (chars.some((c) => /[a-z]/.test(c))) kinds += 26
  if (chars.some((c) => /[A-Z]/.test(c))) kinds += 26
  if (isDigit.some(Boolean)) kinds += 10
  if (chars.some((c) => /[!-/:-@[-`{-~]/.test(c))) kinds += 32
  if (chars.some((c) => c > "~")) kinds += 64
  const anyBits = Math.log2(Math.max(kinds, 2))

  function charBits(i: number): number {
    const c = chars[i]
    if (/[\s\-_.,]/.test(c)) return low.indexOf(c) < i ? 0.5 : 3
    if (isDigit[i] && (isDigit[i - 1] || isDigit[i + 1])) return Math.log2(10)
    // The full stop or shout that closes a password.
    if (i === n - 1 && i > 0 && /[!?*]/.test(c)) return 2
    const small = (k: number) => k >= 0 && k < n && /[a-z]/.test(chars[k])
    let run = 0
    for (let k = i; small(k); k--) run++
    for (let k = i + 1; small(k); k++) run++
    return run >= 4 ? Math.min(Math.log2(26), anyBits) : anyBits
  }

  /** Keys in a row, or one key held down. */
  const isRun = (text: string) =>
    threes.has(text.slice(0, 3))
      ? rows.some((row) => row.includes(text))
      : text[0] === text[1] && text[0] === text[2] && new Set(text).size === 1

  /** What characters from..to cost as one piece, or Infinity if they are none. */
  function pieceBits(from: number, to: number): number {
    const size = to - from
    const piece = chars.slice(from, to).join("")
    const lower = low.slice(from, to).join("")
    let best = Infinity
    if (size <= MAX_WORD) {
      const read = plain.slice(from, to).join("")
      const extra = caseBits(piece) + (read === lower ? 0 : 2)
      const cheapest = Math.log2(26) * size + extra
      if (words.has(lower)) best = WORD_BITS + caseBits(piece)
      else if (size >= 4 && (words.has(read) || words.has(turned(lower))))
        best = WORD_BITS + 2 + caseBits(piece)
      // Only small letters or a capital first: mixed cases are no word.
      else if (size >= 5 && caseBits(piece) <= 1 && readsLikeAWord(read, pairs))
        best = otherWordBits(size) + extra
      best = Math.min(best, best === Infinity ? best : cheapest)
    }
    if (isRun(lower))
      best = Math.min(best, size === 3 ? 8 : 5 + Math.log2(size))
    // Two runs shuffled into each other: "q1w2e3", "1a2a3a".
    if (size >= 6) {
      const half = (odd: number) =>
        low
          .slice(from, to)
          .filter((_, i) => i % 2 === odd)
          .join("")
      if (isRun(half(0)) && isRun(half(1)))
        best = Math.min(best, 8 + Math.log2(size))
    }
    // A longer row of digits is a number, not a year beside another one.
    if (isDigit[from - 1] || isDigit[to]) return best
    if (size === 4 && /^(19|20)\d\d$/.test(piece))
      best = Math.min(best, YEAR_BITS)
    if ((size === 6 || size === 8) && /^\d+$/.test(piece) && isDate(piece))
      best = Math.min(best, DATE_BITS)
    return best
  }

  // cost[i]: the cheapest way to guess the first i characters.
  const cost = [0]
  for (let to = 1; to <= n; to++) {
    let best = cost[to - 1] + charBits(to - 1)
    for (let from = Math.max(0, to - 26); from <= to - 3; from++) {
      best = Math.min(best, cost[from] + pieceBits(from, to))
    }
    // The end of what is typed so far said once before: "abcabc", "aaaaaa".
    for (let back = 1; back < to; back++) {
      let same = 0
      while (
        same < to - back &&
        low[to - 1 - same] === low[to - 1 - back - same]
      )
        same++
      if (same < 3) continue
      for (let size = 3; size <= same; size++) {
        best = Math.min(
          best,
          cost[to - size] + (size === 3 ? 8 : 3 + Math.log2(size))
        )
      }
    }
    cost.push(best)
  }
  return cost[n]
}
