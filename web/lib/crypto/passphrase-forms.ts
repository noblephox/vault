/**
 * One passphrase, two ways to write it. "é" is either one character or an "e"
 * and an accent of its own: they look the same and make different keys. Which of
 * them a keyboard sends depends on the system.
 *
 * New keys are always made from the joined form, so either way of typing opens
 * them. A key made before that may hold the letters as they were typed, and
 * nothing on the outside tells which. So opening tries what was typed first,
 * exactly as before, and the joined form only when the two differ.
 *
 * Which form fits is kept per key salt (salts are public), in memory only, so the
 * same vault is not asked twice in this tab.
 */
const joinedSalts = new Set<string>()

export function joinLetters(passphrase: string): string {
  return passphrase.normalize("NFC")
}

export function samePassphrase(a: string, b: string): boolean {
  return joinLetters(a) === joinLetters(b)
}

/** A salt made here is for a new key, and new keys use the joined form. */
export function joinLettersFor(salt: string): void {
  joinedSalts.add(salt)
}

/** The passphrase as the key of this salt wants it. */
export function passphraseFor(salt: string, passphrase: string): string {
  return joinedSalts.has(salt) ? joinLetters(passphrase) : passphrase
}

/**
 * Runs `attempt`, and runs it again with the other form when the first is wrong
 * and there is another form. After a wait the next try begins where this one
 * stopped, so a server that limits tries can never keep the right form out.
 */
export async function tryBothForms<T>(
  salt: string,
  passphrase: string,
  attempt: () => Promise<T>,
  isWrong: (error: unknown) => boolean
): Promise<T> {
  try {
    return await attempt()
  } catch (error) {
    if (joinLetters(passphrase) === passphrase || !isWrong(error)) throw error
    if (!joinedSalts.delete(salt)) joinedSalts.add(salt)
    return await attempt()
  }
}
