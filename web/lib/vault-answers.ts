import { ApiError, SESSION_ENDED, isSessionEnded } from "@/lib/api"

/*
 * What a failed request to the vault server means, in words for the person.
 * Whether a change was stored is never guessed here: the store asks the
 * server what is in force (`lookAtServer` in lib/vault-store.tsx) and then
 * picks one of these.
 */

/**
 * User-actionable client-side error (decryption failure, invalid backup JSON,
 * Argon2/WebCrypto failure) whose message should be shown directly instead of
 * being collapsed by `describeError`.
 */
export class VaultClientError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "VaultClientError"
  }
}

/**
 * The vault locked meanwhile. Its lock screen says what there is to say, so
 * nobody else shows this one.
 */
export class VaultLockedError extends VaultClientError {
  constructor(message = "Vault is locked.") {
    super(message)
    this.name = "VaultLockedError"
  }
}

/** The passphrase was changed, or the vault reset, somewhere else. */
export const sessionReplaced = () =>
  new VaultLockedError(
    "This session is no longer valid: the passphrase was changed or the vault was reset somewhere else."
  )

/** Somebody else saved first. */
export class VaultConflictError extends ApiError {
  constructor() {
    super(
      409,
      "The vault was changed somewhere else, so this was not saved. Reload the latest version, then try again."
    )
  }
}

/** The connection broke, and the server says that nothing was stored. */
export const notStored = () =>
  new VaultClientError(
    "The connection broke before this was saved. Try again."
  )

/** No answer, and the server cannot be asked either. */
export const maybeStored = () =>
  new ApiError(
    0,
    "The server did not answer, so it is not known whether this was saved. Check your connection, then try again. Nothing is saved twice.",
    undefined,
    true
  )

/** The sign-in in front of Vault has ended; the vault itself is fine. */
export function signedOut(): ApiError {
  const error = new ApiError(401, SESSION_ENDED)
  error.sessionEnded = true
  return error
}

/** A passphrase change that did not end in a plain yes or no from the server. */
export class RekeyError extends VaultClientError {
  constructor(
    readonly title: string,
    message: string,
    /** Nobody knows yet: the store goes on asking. */
    readonly open = false
  ) {
    super(message)
    this.name = "RekeyError"
  }
}
export const rekeyNotDone = () =>
  new RekeyError(
    "Passphrase not changed",
    "The connection broke before the server changed it. Your old passphrase still works. Try again."
  )
export const rekeyUnknown = () =>
  new RekeyError(
    "Not known whether the passphrase changed",
    "The server did not answer. Either passphrase may be the right one now, so keep both. Try the new one first, then the old one.",
    true
  )
export const rekeyDoneBefore = () =>
  new RekeyError(
    "Your passphrase was already changed",
    "Your earlier try did work. The new passphrase you typed then is the right one now."
  )

/** The server's disk is full. It says so itself, and that nothing was saved. */
export const DISK_FULL = 507

/** The server gave no answer that says what became of a change. */
export function leavesOpen(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    error.status !== DISK_FULL &&
    (error.outcomeUnknown ||
      error.status < 400 ||
      error.status === 408 ||
      error.status >= 500)
  )
}

/** An answer about the vault itself: a wrong proof, or no vault there. */
export function saysVaultGone(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  if (error.status === 401) return !isSessionEnded(error)
  return error.status === 404 && !error.message.trim().startsWith("404")
}
