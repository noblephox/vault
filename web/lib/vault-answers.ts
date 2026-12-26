import { ApiError, SESSION_ENDED, isSessionEnded } from "@/lib/api"
import { isWrongKey } from "@/lib/crypto/cipher"
import { NewerVaultError } from "@/lib/crypto/vault-schema"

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
  constructor(message = "The vault is locked.") {
    super(message)
    this.name = "VaultLockedError"
  }
}

/**
 * What was encrypted could not be read. A wrong passphrase and a damaged file
 * look the same, so both are named, unless the server took the passphrase.
 */
export function unreadable(
  error: unknown,
  what: "vault" | "snapshot" | "backup"
): VaultClientError {
  if (error instanceof NewerVaultError)
    return new VaultClientError(
      `This ${what} is from a newer version of Vault. Update Vault, then try again.`
    )
  if (what === "vault")
    return new VaultClientError(
      "The passphrase is right, but the vault on the server is damaged."
    )
  return new VaultClientError(
    isWrongKey(error)
      ? `Wrong passphrase, or the ${what} is damaged.`
      : `This ${what} is damaged. Try another one.`
  )
}

/** The passphrase was changed, or the vault reset, somewhere else. */
export const sessionReplaced = () =>
  new VaultLockedError(
    "The passphrase was changed or the vault was reset somewhere else."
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

/**
 * The vault on the server is from before the one that is open here: a restored
 * backup of the server, or a server that is not to be trusted. No conflict:
 * loading it is asked for by itself (`offerOlder` in lib/vault-store.tsx).
 */
export const olderVault = (refused = true) =>
  new VaultClientError(
    `The server has an older vault than this page, so ${refused ? "this was not saved" : "it was not loaded"}.`
  )

/** The vault is another one than a moment ago. */
export const changedJustNow = () =>
  new VaultClientError(
    "The vault was changed somewhere else just now. Try again."
  )

/** There is a vault already: `mine` when an earlier try of this page made it. */
export class VaultExistsError extends ApiError {
  constructor(readonly mine: boolean) {
    super(409, "There is a vault already.")
  }
}

/** The connection broke, and the server says that there is no vault. */
export const createNotDone = () =>
  new VaultClientError(
    "The connection broke before the vault was created. Try again."
  )

/** No answer, and the server cannot be asked either. */
export const createUnknown = () =>
  new ApiError(
    0,
    "The server did not answer. Try again in a moment with the same passphrase.",
    undefined,
    true
  )

export const resetNotDone = () =>
  new VaultClientError(
    "The connection broke before the vault was reset. Try again."
  )
export const resetUnknown = () =>
  new ApiError(
    0,
    "The server did not answer, so it is not known whether the vault was reset. Check your connection, then try again.",
    undefined,
    true
  )

/** For every fault of the server that says nothing a person can use. */
export const SERVER_AWAY =
  "The server is down or failing. Try again, or check the server."

export const SERVER_SLOW =
  "The server took too long to answer. Try again, or check the server."

/** The passphrase was not the reason, so nobody goes looking for another one. */
export const notChecked = () =>
  new VaultClientError(
    "The server does not answer, so your passphrase was not checked. Try again in a moment."
  )

/** The server says that it failed, and that nothing was stored. */
export const serverFailed = () =>
  new VaultClientError(
    "The server had a problem, so this was not saved. Try again in a moment."
  )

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

/**
 * Also a refusal may hide a yes: when a connection breaks, the browser sends a
 * change a second time by itself, and the server refuses what it has just done
 * (409 a save, 401 a passphrase change, 404 a reset). So ask what is in force.
 */
export function mayBeDone(error: unknown): error is ApiError {
  return (
    leavesOpen(error) ||
    (error instanceof ApiError && [401, 404, 409].includes(error.status))
  )
}

/** An answer about the vault itself: a wrong proof, or no vault there. */
export function saysVaultGone(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  if (error.status === 401) return !isSessionEnded(error)
  return error.status === 404 && !error.message.trim().startsWith("404")
}
