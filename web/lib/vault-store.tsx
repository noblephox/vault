"use client"

import * as React from "react"

import { clearScrollMemory } from "@/components/kit/nav-trail"
import { toast } from "@/components/ui/toast"
import { preserveUserHistoryState } from "@/hooks/use-search-state"
import {
  ApiError,
  OUTCOME_UNKNOWN,
  SESSION_ENDED_SAVE,
  describeError,
  isSessionEnded,
} from "@/lib/api"
import {
  computeGateProof,
  decryptVaultPayload,
  deriveVaultKeys,
  encryptVaultPayload,
  generateSaltB64,
  isWrongKey,
} from "@/lib/crypto/cipher"
import { tryBothForms } from "@/lib/crypto/passphrase-forms"
import { fromBase64Url, wipeBytes } from "@/lib/crypto/encoding"
import {
  type KdfParams,
  validateKdfParams,
  validateSaltBytes,
} from "@/lib/crypto/kdf"
import {
  type CredentialEntry,
  type TotpEntry,
  type VaultPayload,
  type VaultPreferences,
  createEmptyVaultPayload,
} from "@/lib/crypto/vault-schema"
import { clearTrail } from "@/lib/nav-trail"
import {
  DISK_FULL,
  RekeyError,
  SERVER_AWAY,
  SERVER_SLOW,
  VaultClientError,
  VaultConflictError,
  VaultExistsError,
  VaultLockedError,
  changedJustNow,
  createNotDone,
  createUnknown,
  leavesOpen,
  mayBeDone,
  maybeStored,
  notChecked,
  notStored,
  olderVault,
  rekeyDoneBefore,
  rekeyNotDone,
  rekeyUnknown,
  resetNotDone,
  resetUnknown,
  saysVaultGone,
  serverFailed,
  sessionReplaced,
  signedOut,
  unreadable,
} from "@/lib/vault-answers"
import { readBackup } from "@/lib/vault-backup"
import {
  clearManagedClipboard,
  resumeClipboardClear,
} from "@/lib/use-clipboard-clear"
import { clearTotpCache } from "@/lib/use-totp-codes"
import { clearVaultFilters } from "@/lib/vault-filters"
import { plural } from "@/lib/format"
import { hasUnsaved } from "@/lib/unsaved"
import { ashyStorageKey } from "@/lib/utils"
import {
  type RevisionSummary,
  type VaultStatusResponse,
  vaultApi,
} from "@/lib/vault-api"

export { VaultClientError }

/** The kit speaks of a "backend"; here it is the server. */
const inPlainWords = (text: string) =>
  !/backend/i.test(text)
    ? text
    : /too long/.test(text)
      ? SERVER_SLOW
      : SERVER_AWAY

export function describeVaultError(error: unknown): string {
  if (error instanceof VaultClientError) return error.message
  if (
    error instanceof ApiError &&
    (error.outcomeUnknown || error.status === DISK_FULL) &&
    error.message !== OUTCOME_UNKNOWN
  ) {
    return error.message
  }
  if (error instanceof ApiError) {
    if (error.status === 413)
      return "The vault is full, so this was not saved. Shorten long notes or delete entries, then try again."
    if (error.status === 429 && error.retryAfterSeconds)
      // Not only for wrong ones: too many Creates at once get a 429 too.
      return `Too many ${/pending/i.test(error.message) ? "" : "wrong "}tries. Wait ${plural(error.retryAfterSeconds, "second")}, then try again.`
    // The server's own words for the steps between browser and server.
    if (error.status < 500 && /gate|proof|challenge/i.test(error.message))
      return "The server did not accept this. Try again."
    return inPlainWords(describeError(error))
  }
  if (
    error instanceof DOMException &&
    (error.name === "OperationError" || error.name === "DataError")
  ) {
    return "This could not be decrypted. It may be damaged."
  }
  // The slow step from passphrase to key: phones run out of memory there.
  if (
    error instanceof Error &&
    /argon2|webcrypto|subtle|worker|memory/i.test(error.message)
  ) {
    return "This device could not open or make the key. Close other tabs or apps, then try again."
  }
  return inPlainWords(describeError(error))
}

/** Why a form was not saved, for its error box: the form keeps its text. */
export function saveRefusal(error: unknown): string[] {
  return isSessionEnded(error)
    ? ["Not saved. What you typed is still here.", SESSION_ENDED_SAVE]
    : [describeVaultError(error)]
}

export type VaultSessionMeta = {
  version: number
  kdf_salt: string
  kdf_params: KdfParams
  gate_seed: string
  blob_bytes: number
  created_at: string
  updated_at: string
  revisions: RevisionSummary[]
  lastKdfDurationMs: number | null
}

/** "replaced": the passphrase was changed or the vault reset somewhere else. */
export type LockedReason = "manual" | "idle" | "replaced" | null

/**
 * What the lock took with it: text that was typed and not saved, a change that
 * was refused, or one whose outcome is not known. A passphrase change without
 * an answer has its own three: nobody knows, it was done, it was not.
 */
export type LostWork =
  | "typed"
  | "refused"
  | "unsure"
  | "rekey-unsure"
  | "rekey-done"
  | "rekey-not-done"
  | null

type UnlockedSession = {
  encKey: CryptoKey
  gateProof: string
  payload: VaultPayload
  meta: VaultSessionMeta
  encryptedBlob: string
}

/** A change without a plain yes from the server: it may be in force or not. */
type Unanswered = {
  encryptedBlob: string
  /** The server was asked since and has not got it. */
  notThere?: boolean
  /** The sign-in in front answered, so most likely it never arrived. */
  signIn?: boolean
  /** A passphrase change: how to open the vault if it was done. */
  rekey?: Omit<UnlockedSession, "payload" | "encryptedBlob">
}

/** What the server says is in force, next to what this page has. */
type Look =
  | { kind: "same" }
  /** Somebody else saved. */
  | { kind: "newer"; version: number; latest?: UnlockedSession }
  /** An unanswered change of this page was stored; `session` holds it. */
  | { kind: "ours"; session: UnlockedSession; rekeyed: boolean }
  /** Another passphrase or another vault, or none. */
  | { kind: "replaced"; status: VaultStatusResponse }
  | { kind: "signed-out" }
  | { kind: "no-answer" }

const LOOK_TIMEOUT_MS = 8000
/** To look at the server: quick, and never a way to the sign-in page. */
const LOOK = { timeoutMs: LOOK_TIMEOUT_MS, skipUnauthorizedRedirect: true }

export type VaultBackup = {
  json: string
  version: number
  /** False: the server could not be asked for its latest version. */
  latest: boolean
  /** The server has an older vault: the file holds the one of this page. */
  older: boolean
}

export type VaultContextValue = {
  status: VaultStatusResponse | null
  statusLoading: boolean
  statusError: string | null
  refreshStatus: () => Promise<void>
  unlocked: boolean
  /** The same, asked now: for an answer that may come after a lock. */
  isUnlocked: () => boolean
  lostWork: LostWork
  /** A change got no answer, and the server is asked until it tells. */
  asking: boolean
  lockedReason: LockedReason
  clearLockedReason: () => void
  payload: VaultPayload | null
  meta: VaultSessionMeta | null
  saving: boolean
  initializeVault: (
    passphrase: string,
    kdfParams: KdfParams
  ) => Promise<{ durationMs: number }>
  unlockVault: (passphrase: string) => Promise<{ durationMs: number }>
  reloadVault: () => Promise<void>
  lockVault: (reason?: "manual" | "idle") => void
  upsertCredential: (
    entry: Omit<CredentialEntry, "id" | "created_at" | "updated_at"> & {
      id?: string
      created_at?: string
      updated_at?: string
    }
  ) => Promise<CredentialEntry>
  /** Returns what it took away, as it last stood. */
  deleteCredentials: (ids: readonly string[]) => Promise<CredentialEntry[]>
  /** Puts a deleted entry back; one that is there again stays as it is. */
  restoreCredential: (entry: CredentialEntry) => Promise<void>
  upsertTotp: (
    entry: Omit<TotpEntry, "id" | "created_at" | "updated_at"> & {
      id?: string
      created_at?: string
      updated_at?: string
    }
  ) => Promise<TotpEntry>
  deleteTotps: (ids: readonly string[]) => Promise<TotpEntry[]>
  restoreTotp: (entry: TotpEntry) => Promise<void>
  updatePreferences: (prefs: VaultPreferences) => Promise<void>
  rekeyVault: (
    currentPassphrase: string,
    newPassphrase: string,
    newKdfParams: KdfParams
  ) => Promise<{ durationMs: number }>
  resetVault: (passphrase: string) => Promise<void>
  restoreRevision: (revisionId: number) => Promise<void>
  exportBackup: () => Promise<VaultBackup | null>
  importEncryptedBackup: (
    backupJson: string,
    backupPassphrase: string
  ) => Promise<{ credentials: number; totps: number }>
}

const VaultContext = React.createContext<VaultContextValue | null>(null)

export function useVault(): VaultContextValue {
  const ctx = React.useContext(VaultContext)
  if (!ctx) {
    throw new Error("useVault must be used within <VaultProvider>")
  }
  return ctx
}

/** The one message between tabs. */
const LOCK_TABS = "lock"

function kdfParamsEqual(a: KdfParams, b: KdfParams): boolean {
  return (
    a.algorithm === b.algorithm &&
    a.memory_kib === b.memory_kib &&
    a.iterations === b.iterations &&
    a.parallelism === b.parallelism
  )
}

/**
 * The date in the encrypted vault, which the server cannot make up. Each save
 * is later than the one it goes on from, also when this device's clock is
 * behind, so an older date is always an older vault.
 */
function nextUpdatedAt(prev: VaultPayload, nowIso: string): string {
  const last = Date.parse(prev.updated_at)
  return last >= Date.parse(nowIso) ? new Date(last + 1).toISOString() : nowIso
}
const isOlder = (a: UnlockedSession, b: UnlockedSession) =>
  Date.parse(a.payload.updated_at) < Date.parse(b.payload.updated_at)

/** Whether the server took a save from `cur`, also if others saved after it. */
async function wasStored(
  cur: UnlockedSession,
  encryptedBlob: string,
  latest: { encryptedBlob: string; revisions: RevisionSummary[] }
): Promise<boolean> {
  if (latest.encryptedBlob === encryptedBlob) return true
  const next = latest.revisions.find(
    (rev) => rev.version === cur.meta.version + 1
  )
  if (!next) return false
  const rev = await vaultApi.fetchRevision(next.id, cur.gateProof)
  return rev.encrypted_blob === encryptedBlob
}

const badServerData = () =>
  new VaultClientError("The server sent data that Vault cannot use.")

function validateVaultKdfAndSalt(
  kdfParams: unknown,
  kdfSalt: unknown
): KdfParams {
  try {
    validateSaltBytes(fromBase64Url(String(kdfSalt)))
    return validateKdfParams(kdfParams)
  } catch {
    throw badServerData()
  }
}

export function validateGateSeed(seed: unknown): string {
  if (typeof seed !== "string") throw badServerData()
  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = fromBase64Url(seed)
  } catch {
    throw badServerData()
  }
  try {
    if (bytes.byteLength !== 32) throw badServerData()
  } finally {
    wipeBytes(bytes)
  }
  return seed
}

function stripSensitiveUrlQuery(): void {
  if (typeof window === "undefined") return
  try {
    const url = new URL(window.location.href)
    if (
      url.searchParams.has("q") ||
      url.searchParams.has("new") ||
      url.searchParams.has("tags")
    ) {
      url.searchParams.delete("q")
      url.searchParams.delete("new")
      url.searchParams.delete("tags")
      const next =
        url.pathname +
        (url.searchParams.toString() ? `?${url.searchParams.toString()}` : "") +
        url.hash
      window.history.replaceState(
        preserveUserHistoryState(window.history.state),
        "",
        next
      )
    }
  } catch {
    // Ignore history restrictions.
  }
  clearTrail()
  clearScrollMemory()
  try {
    window.sessionStorage.removeItem(ashyStorageKey("trail"))
  } catch {
    // Ignore storage restrictions.
  }
}

function clearSensitiveSessionSideEffects(): void {
  clearTotpCache()
  clearVaultFilters()
  toast.close()
  clearManagedClipboard()
  stripSensitiveUrlQuery()
}

export function VaultProvider({
  initialStatus,
  children,
}: {
  initialStatus: VaultStatusResponse | null
  children: React.ReactNode
}) {
  const [status, setStatus] = React.useState<VaultStatusResponse | null>(
    initialStatus
  )
  const [statusLoading, setStatusLoading] = React.useState(
    initialStatus === null
  )
  const [statusError, setStatusError] = React.useState<string | null>(null)
  const [session, setSession] = React.useState<UnlockedSession | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [lockedReason, setLockedReason] = React.useState<LockedReason>(null)

  // Keep latest session in a ref so sequential mutations always see current version.
  const sessionRef = React.useRef<UnlockedSession | null>(null)
  // Promise queue to serialize encrypted blob writes and avoid version races.
  const writeQueueRef = React.useRef<Promise<unknown>>(Promise.resolve())
  const pendingWritesRef = React.useRef(0)
  const unansweredRef = React.useRef<Unanswered[]>([])
  const [lostWork, setLostWork] = React.useState<LostWork>(null)

  const updateSession = React.useCallback((next: UnlockedSession | null) => {
    sessionRef.current = next
    setSession(next)
  }, [])

  /**
   * The gate seeds before and after a passphrase change that was still open at
   * the lock. They are public and tell which passphrase is in force; nothing
   * that opens the vault is kept.
   */
  const openRekeyRef = React.useRef<{ before: string; after: string } | null>(
    null
  )
  const learnStatus = React.useCallback((next: VaultStatusResponse) => {
    setStatus(next)
    const open = openRekeyRef.current
    if (!open) return
    const seed = next.initialized ? next.gate_seed : null
    if (seed === open.after) setLostWork("rekey-done")
    else if (seed === open.before) setLostWork("rekey-not-done")
    else {
      openRekeyRef.current = null
      setLostWork(null)
      setLockedReason("replaced")
    }
  }, [])

  /** The vault is open: what the lock screen said is over. */
  const enter = React.useCallback(
    (next: UnlockedSession) => {
      openRekeyRef.current = null
      setLockedReason(null)
      setLostWork(null)
      updateSession(next)
    },
    [updateSession]
  )

  const isUnlocked = React.useCallback(() => sessionRef.current !== null, [])

  // Another try to unlock ends the word about an idle lock. What was lost, and
  // that the passphrase is another one now, stays until the vault is open.
  const clearLockedReason = React.useCallback(() => {
    setLockedReason((reason) =>
      reason === "replaced" || lostWork ? reason : null
    )
  }, [lostWork])

  const refreshStatus = React.useCallback(async () => {
    setStatusLoading(true)
    try {
      const next = await vaultApi.status()
      learnStatus(next)
      setStatusError(null)
    } catch (err) {
      setStatusError(describeVaultError(err))
    } finally {
      setStatusLoading(false)
    }
  }, [learnStatus])

  React.useEffect(resumeClipboardClear, [])

  // An address from an older version may still hold a search.
  React.useEffect(() => {
    const { searchParams } = new URL(window.location.href)
    if (searchParams.has("q") || searchParams.has("tags")) {
      stripSensitiveUrlQuery()
    }
  }, [])

  React.useEffect(() => {
    if (initialStatus !== null) return
    let cancelled = false
    void vaultApi
      .status()
      .then((next) => {
        if (!cancelled) {
          setStatus(next)
          setStatusError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) setStatusError(describeVaultError(err))
      })
      .finally(() => {
        if (!cancelled) setStatusLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [initialStatus])

  const closeSession = React.useCallback(
    (reason: LockedReason, lost?: LostWork) => {
      // A save still running tells by itself what became of it.
      const running = pendingWritesRef.current > 0
      const typed = !running && hasUnsaved() ? "typed" : null
      const open = unansweredRef.current.filter((sent) => !sent.notThere)
      const before = sessionRef.current?.meta.gate_seed
      const after = open.find((sent) => sent.rekey)?.rekey?.meta.gate_seed
      const rekeyOpen = reason !== "replaced" && before && after
      setLostWork(
        lost ??
          (rekeyOpen ? "rekey-unsure" : open.length > 0 ? "unsure" : typed)
      )
      unansweredRef.current = []
      openRekeyRef.current = rekeyOpen ? { before, after } : null
      if (rekeyOpen)
        void vaultApi
          .status(LOOK)
          .then(learnStatus)
          .catch(() => undefined)
      updateSession(null)
      setLockedReason(reason)
      clearSensitiveSessionSideEffects()
    },
    [learnStatus, updateSession]
  )

  // Every tab of this Vault hears "lock", nothing else is ever said there.
  const tabsRef = React.useRef<BroadcastChannel | null>(null)
  React.useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return
    const tabs = new BroadcastChannel(ashyStorageKey("tabs"))
    tabsRef.current = tabs
    tabs.onmessage = (event) => {
      if (event.data !== LOCK_TABS) return
      if (sessionRef.current) closeSession("manual")
      // It may have been reset there: the lock screen then offers a new one.
      void vaultApi
        .status({ skipUnauthorizedRedirect: true })
        .then(learnStatus)
        .catch(() => undefined)
    }
    return () => {
      tabsRef.current = null
      tabs.close()
    }
  }, [closeSession, learnStatus])

  // An idle lock is this tab's own: another one may be in use.
  const lockVault = React.useCallback(
    (reason: "manual" | "idle" = "manual") => {
      closeSession(reason)
      if (reason === "manual") tabsRef.current?.postMessage(LOCK_TABS)
    },
    [closeSession]
  )

  const unlocked = session !== null

  // Idle auto-lock timer driven by decrypted vault preferences.
  // Two clocks, and the one that moved more counts: the page's own may stand
  // still while a laptop sleeps, and the wall clock may be set back.
  const autoLockMinutes = session?.payload.settings.auto_lock_minutes ?? 0
  const idleRef = React.useRef({ ms: 0, wall: 0, page: 0 })
  React.useEffect(() => {
    if (unlocked)
      idleRef.current = { ms: 0, wall: Date.now(), page: performance.now() }
  }, [unlocked])
  React.useEffect(() => {
    if (!unlocked || autoLockMinutes <= 0) return
    const timeoutMs = autoLockMinutes * 60_000
    const warnMs = Math.min(60_000, timeoutMs / 2)
    let timer = 0
    let warnTimer = 0
    let warning: string | null = null

    /** The idle time up to now, counted on from the last look at the clocks. */
    const idleMs = () => {
      const last = idleRef.current
      const wall = Date.now()
      const page = performance.now()
      const ms = last.ms + Math.max(0, wall - last.wall, page - last.page)
      idleRef.current = { ms, wall, page }
      return ms
    }

    // Only says it: what was typed never puts the lock off.
    const warn = () => {
      if (warning || !hasUnsaved()) return
      warning = toast.add({
        title: "Your vault locks soon",
        description: `It locks in about ${
          warnMs < 60_000 ? `${warnMs / 1000} seconds` : "1 minute"
        }, and what you typed is then gone. Click, tap or press a key to stay.`,
        type: "warning",
        timeout: 0,
      })
    }

    const checkOrReschedule = () => {
      const left = timeoutMs - idleMs()
      if (left <= 0) {
        lockVault("idle")
        return
      }
      window.clearTimeout(timer)
      window.clearTimeout(warnTimer)
      timer = window.setTimeout(() => lockVault("idle"), left)
      warnTimer = window.setTimeout(warn, Math.max(0, left - warnMs))
    }

    const bump = () => {
      if (idleMs() < timeoutMs) {
        idleRef.current.ms = 0
        if (warning) toast.close(warning)
        warning = null
      }
      checkOrReschedule()
    }

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        checkOrReschedule()
      }
    }

    checkOrReschedule()
    window.addEventListener("pointerdown", bump, { passive: true })
    window.addEventListener("keydown", bump, { passive: true })
    // Capture scroll on any nested scroll container (such as AppShell <main>).
    window.addEventListener("scroll", bump, { capture: true, passive: true })
    window.addEventListener("focus", checkOrReschedule, { passive: true })
    document.addEventListener("visibilitychange", onVisibility)

    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(warnTimer)
      if (warning) toast.close(warning)
      window.removeEventListener("pointerdown", bump)
      window.removeEventListener("keydown", bump)
      window.removeEventListener("scroll", bump, true)
      window.removeEventListener("focus", checkOrReschedule)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [unlocked, autoLockMinutes, lockVault])

  /** Opens the vault that `now` tells of; the page shows it after `enter`. */
  const openVault = React.useCallback(
    async (
      now: Extract<VaultStatusResponse, { initialized: true }>,
      passphrase: string
    ): Promise<UnlockedSession> => {
      const validKdfParams = validateVaultKdfAndSalt(
        now.kdf_params,
        now.kdf_salt
      )
      const validGateSeed = validateGateSeed(now.gate_seed)

      const { encKey, gateKey, durationMs } = await deriveVaultKeys(
        passphrase,
        now.kdf_salt,
        validKdfParams
      )
      const gateProof = await computeGateProof(gateKey, validGateSeed)
      // A save that was still running at the lock comes first, so that the
      // vault opens with it.
      await Promise.race([
        writeQueueRef.current,
        new Promise((resolve) => window.setTimeout(resolve, LOOK_TIMEOUT_MS)),
      ])
      const unlockedRes = await vaultApi.unlock(gateProof)
      if (
        unlockedRes.kdf_salt !== now.kdf_salt ||
        unlockedRes.gate_seed !== validGateSeed ||
        !kdfParamsEqual(unlockedRes.kdf_params, validKdfParams)
      ) {
        throw changedJustNow()
      }
      let decrypted: VaultPayload
      try {
        decrypted = await decryptVaultPayload(
          encKey,
          unlockedRes.kdf_salt,
          unlockedRes.encrypted_blob,
          validKdfParams
        )
      } catch (err) {
        throw unreadable(err, "vault")
      }

      return {
        encKey,
        gateProof,
        payload: decrypted,
        encryptedBlob: unlockedRes.encrypted_blob,
        meta: {
          version: unlockedRes.version,
          kdf_salt: unlockedRes.kdf_salt,
          kdf_params: validKdfParams,
          gate_seed: unlockedRes.gate_seed,
          blob_bytes: unlockedRes.blob_bytes,
          created_at: unlockedRes.created_at,
          updated_at: unlockedRes.updated_at,
          revisions: unlockedRes.revisions,
          lastKdfDurationMs: durationMs,
        },
      }
    },
    []
  )

  /** The gate seeds this page tried to create a vault with. They are public. */
  const createdRef = React.useRef(new Set<string>())
  /**
   * A Create without a plain yes: is there a vault now, and is it the one this
   * page sent? Opens it then. Null: there is none.
   */
  const settleCreate = React.useCallback(
    async (passphrase: string): Promise<{ durationMs: number } | null> => {
      try {
        const now = await vaultApi.status(LOOK)
        if (!now.initialized) return null
        if (!createdRef.current.has(now.gate_seed))
          throw new VaultExistsError(false)
        const next = await openVault(now, passphrase)
        setStatus(now)
        enter(next)
        return { durationMs: next.meta.lastKdfDurationMs ?? 0 }
      } catch (err) {
        if (leavesOpen(err)) throw createUnknown()
        if (err instanceof ApiError && err.status === 401)
          throw isSessionEnded(err) ? signedOut() : new VaultExistsError(true)
        throw err
      }
    },
    [enter, openVault]
  )

  const initializeVault = React.useCallback(
    async (passphrase: string, kdfParams: KdfParams) => {
      const validKdfParams = validateKdfParams(kdfParams)
      if (createdRef.current.size) {
        const done = await settleCreate(passphrase)
        if (done) return done
      }
      const { gate_seed } = await vaultApi.challenge()
      const validGateSeed = validateGateSeed(gate_seed)
      const kdfSalt = generateSaltB64()
      const { encKey, gateKey, durationMs } = await deriveVaultKeys(
        passphrase,
        kdfSalt,
        validKdfParams
      )
      const gateProof = await computeGateProof(gateKey, validGateSeed)
      const emptyPayload = createEmptyVaultPayload()
      const encryptedBlob = await encryptVaultPayload(
        encKey,
        kdfSalt,
        emptyPayload,
        validKdfParams
      )

      createdRef.current.add(validGateSeed)
      let res
      try {
        res = await vaultApi.initVault({
          gate_seed: validGateSeed,
          gate_proof: gateProof,
          kdf_salt: kdfSalt,
          kdf_params: validKdfParams,
          encrypted_blob: encryptedBlob,
        })
      } catch (err) {
        const exists = err instanceof ApiError && err.status === 409
        if (!exists && !leavesOpen(err)) throw err
        const done = await settleCreate(passphrase)
        if (done) return done
        throw exists || err.outcomeUnknown || err.status < 500
          ? createNotDone()
          : err
      }

      const nextStatus: VaultStatusResponse = {
        initialized: true,
        version: res.version,
        kdf_salt: kdfSalt,
        kdf_params: validKdfParams,
        gate_seed: validGateSeed,
        blob_bytes: res.blob_bytes,
        revisions_count: 0,
        created_at: res.created_at,
        updated_at: res.updated_at,
      }
      const nextSession: UnlockedSession = {
        encKey,
        gateProof,
        payload: emptyPayload,
        encryptedBlob,
        meta: {
          version: res.version,
          kdf_salt: kdfSalt,
          kdf_params: validKdfParams,
          gate_seed: validGateSeed,
          blob_bytes: res.blob_bytes,
          created_at: res.created_at,
          updated_at: res.updated_at,
          revisions: [],
          lastKdfDurationMs: durationMs,
        },
      }
      setStatus(nextStatus)
      enter(nextSession)
      return { durationMs }
    },
    [enter, settleCreate]
  )

  const unlockVault = React.useCallback(
    async (passphrase: string) => {
      try {
        const now = await vaultApi.status()
        learnStatus(now)
        if (!now.initialized) {
          throw new VaultClientError(
            "There is no vault on the server any more. You can create a new one."
          )
        }
        const next = await openVault(now, passphrase)
        enter(next)
        return { durationMs: next.meta.lastKdfDurationMs ?? 0 }
      } catch (err) {
        // Without a network the kit's own sentence says what to check.
        const offline =
          err instanceof ApiError && err.status === 0 && !err.outcomeUnknown
        throw leavesOpen(err) && !offline ? notChecked() : err
      }
    },
    [enter, learnStatus, openVault]
  )

  /** The vault as the server has it now, opened with the keys of `keys`. */
  const fetchLatest = React.useCallback(
    async (
      keys: Omit<UnlockedSession, "payload" | "encryptedBlob">
    ): Promise<UnlockedSession> => {
      const latest = await vaultApi.unlock(keys.gateProof)
      if (
        latest.kdf_salt !== keys.meta.kdf_salt ||
        latest.gate_seed !== keys.meta.gate_seed ||
        !kdfParamsEqual(latest.kdf_params, keys.meta.kdf_params)
      ) {
        throw new VaultClientError(
          "The latest version could not be read. Lock the vault and unlock it again."
        )
      }
      let payload: VaultPayload
      try {
        payload = await decryptVaultPayload(
          keys.encKey,
          latest.kdf_salt,
          latest.encrypted_blob,
          keys.meta.kdf_params
        )
      } catch {
        throw new VaultClientError(
          "The latest version could not be read. Lock the vault and unlock it again."
        )
      }
      return {
        encKey: keys.encKey,
        gateProof: keys.gateProof,
        payload,
        encryptedBlob: latest.encrypted_blob,
        meta: {
          ...keys.meta,
          version: latest.version,
          blob_bytes: latest.blob_bytes,
          created_at: latest.created_at,
          updated_at: latest.updated_at,
          revisions: latest.revisions,
        },
      }
    },
    []
  )

  /** The word that somebody else saved: out of date once this page is not behind. */
  const newerToastRef = React.useRef("")
  const closeNewer = React.useCallback(() => {
    if (newerToastRef.current) toast.close(newerToastRef.current)
    newerToastRef.current = ""
  }, [])

  /** Goes on with what the server has. */
  const adopt = React.useCallback(
    (next: UnlockedSession) => {
      unansweredRef.current = []
      closeNewer()
      updateSession(next)
      setStatus({
        initialized: true,
        version: next.meta.version,
        kdf_salt: next.meta.kdf_salt,
        kdf_params: next.meta.kdf_params,
        gate_seed: next.meta.gate_seed,
        blob_bytes: next.meta.blob_bytes,
        revisions_count: next.meta.revisions.length,
        created_at: next.meta.created_at,
        updated_at: next.meta.updated_at,
      })
    },
    [closeNewer, updateSession]
  )

  /**
   * The server has an older vault than this page. It is never loaded unasked:
   * what is newer here may be nowhere else.
   */
  const olderVersionRef = React.useRef(0)
  const offerOlder = React.useCallback(
    (older: UnlockedSession) => {
      closeNewer()
      olderVersionRef.current = older.meta.version
      const id = toast.add({
        title: "The server has an older vault",
        description:
          "The newer one is still open here. To keep it, export a backup in Settings first.",
        type: "warning",
        timeout: 0,
        actionProps: {
          children: "Load older",
          onClick: () => {
            toast.close(id)
            void takeLatestRef.current(true).catch((err: unknown) => {
              olderVersionRef.current = 0
              if (!sessionRef.current) return
              toast.add({
                title: "Could not load the older vault",
                description: describeVaultError(err),
                type: "error",
              })
            })
          },
        },
      })
      newerToastRef.current = id
    },
    [closeNewer]
  )
  /** Somebody else saved first; the page says it with this error. */
  const conflicted = React.useCallback(
    (cur: UnlockedSession, latest?: UnlockedSession) => {
      closeNewer()
      if (!latest || !isOlder(latest, cur)) return new VaultConflictError()
      offerOlder(latest)
      return olderVault()
    },
    [closeNewer, offerOlder]
  )

  /**
   * Asks the server what is in force. The one way to find out what became of a
   * change without an answer, why one was refused, and whether this page is
   * behind. The status needs no proof, so asking is never a try to unlock.
   */
  const lookAtServer = React.useCallback(
    async (cur: UnlockedSession): Promise<Look> => {
      let now: VaultStatusResponse
      try {
        now = await vaultApi.status(LOOK)
      } catch (err) {
        const signIn = err instanceof ApiError && err.status === 401
        return { kind: signIn ? "signed-out" : "no-answer" }
      }
      if (!now.initialized) return { kind: "replaced", status: now }
      const { gate_seed, kdf_salt } = now
      const inForce = (keys: Pick<UnlockedSession, "meta"> | undefined) =>
        keys?.meta.gate_seed === gate_seed && keys.meta.kdf_salt === kdf_salt
      const unanswered = unansweredRef.current
      const rekey = unanswered.find((sent) => inForce(sent.rekey))?.rekey
      if (!rekey) {
        if (!inForce(cur)) return { kind: "replaced", status: now }
        if (now.version === cur.meta.version) {
          for (const sent of unanswered) sent.notThere = true
          return { kind: "same" }
        }
        if (!unanswered.length) return { kind: "newer", version: now.version }
      }
      let latest: UnlockedSession
      try {
        latest = await fetchLatest(rekey ?? cur)
      } catch {
        return { kind: "no-answer" }
      }
      const stored = unanswered.some(
        (sent) => sent.encryptedBlob === latest.encryptedBlob
      )
      if (rekey || stored)
        return { kind: "ours", session: latest, rekeyed: Boolean(rekey) }
      for (const sent of unanswered) sent.notThere = true
      return { kind: "newer", version: latest.meta.version, latest }
    },
    [fetchLatest]
  )

  /** Locks because the server has another passphrase or another vault now. */
  const lockReplaced = React.useCallback(
    (lost: LostWork, now?: VaultStatusResponse) => {
      closeSession("replaced", lost ?? undefined)
      if (now) learnStatus(now)
      else void refreshStatus()
      return sessionReplaced()
    },
    [closeSession, learnStatus, refreshStatus]
  )

  /**
   * A 401 or 404: throws what it means. The sign-in in front has ended (the
   * vault stays open), or the server no longer takes this session (it locks).
   */
  const settleRefusal = React.useCallback(
    async (
      cur: UnlockedSession,
      err: unknown,
      lost: LostWork,
      seen?: Look
    ): Promise<never> => {
      if (
        !(err instanceof ApiError) ||
        (err.status !== 401 && err.status !== 404)
      ) {
        throw err
      }
      const look = seen ?? (await lookAtServer(cur))
      if (sessionRef.current !== cur) throw new VaultLockedError()
      if (look.kind === "replaced") throw lockReplaced(lost, look.status)
      if (look.kind === "signed-out") throw signedOut()
      // Our passphrase is in force, so a 401 came from the sign-in in front.
      if (err.status === 401 && look.kind !== "no-answer") throw signedOut()
      if (saysVaultGone(err)) throw lockReplaced(lost)
      throw isSessionEnded(err) ? signedOut() : err
    },
    [lockReplaced, lookAtServer]
  )

  const takeLatest = React.useCallback(
    async (evenOlder: boolean) => {
      const cur = sessionRef.current
      if (!cur) throw new VaultLockedError()
      let latest: UnlockedSession
      try {
        latest = await fetchLatest(cur)
      } catch (err) {
        return await settleRefusal(cur, err, null)
      }
      if (sessionRef.current !== cur) return
      if (!evenOlder && isOlder(latest, cur)) {
        offerOlder(latest)
        throw olderVault(false)
      }
      adopt(latest)
    },
    [adopt, fetchLatest, offerOlder, settleRefusal]
  )
  const takeLatestRef = React.useRef(takeLatest)
  React.useEffect(() => {
    takeLatestRef.current = takeLatest
  }, [takeLatest])
  const reloadVault = React.useCallback(() => takeLatest(false), [takeLatest])

  /** The outcome of a change that got no answer is still open: ask again soon. */
  const [asking, setAsking] = React.useState(false)
  const stillOpen = React.useCallback(() => {
    setAsking(true)
    return maybeStored()
  }, [])

  /**
   * Before the next change: what became of the one without an answer? Returns
   * the session to go on with, and whether a passphrase change was found done.
   */
  const settleUnanswered = React.useCallback(
    async (cur: UnlockedSession) => {
      if (!unansweredRef.current.length) return { cur, rekeyed: false }
      const look = await lookAtServer(cur)
      if (sessionRef.current !== cur) throw new VaultLockedError()
      switch (look.kind) {
        case "same":
          return { cur, rekeyed: false }
        case "ours":
          adopt(look.session)
          return { cur: look.session, rekeyed: look.rekeyed }
        case "newer":
          throw conflicted(cur, look.latest)
        case "replaced":
          throw lockReplaced("refused", look.status)
        case "signed-out":
          if (unansweredRef.current.every((sent) => sent.signIn))
            throw signedOut()
          throw stillOpen()
        default:
          throw stillOpen()
      }
    },
    [adopt, conflicted, lockReplaced, lookAtServer, stillOpen]
  )

  /**
   * The same for a save that failed after a lock. Only what is encrypted is
   * compared: nothing is opened. Throws what the lock screen is to say.
   */
  const settleLocked = React.useCallback(
    async (cur: UnlockedSession, encryptedBlob: string, err: ApiError) => {
      const stored = async () => {
        const now = await vaultApi.status(LOOK)
        if (
          !now.initialized ||
          now.gate_seed !== cur.meta.gate_seed ||
          now.version === cur.meta.version
        )
          return false
        const latest = await vaultApi.unlock(cur.gateProof)
        return wasStored(cur, encryptedBlob, {
          encryptedBlob: latest.encrypted_blob,
          revisions: latest.revisions,
        })
      }
      const done = await stored().catch(() => null)
      if (!done) throw done === null ? maybeStored() : err
      setLostWork((lost) => (lost === "unsure" ? null : lost))
      return true
    },
    []
  )

  /**
   * A save failed: what is in force now? True when it was stored after all,
   * false when an earlier one without an answer was, so this one goes on top
   * of it. Throws what to tell otherwise.
   */
  const settleSave = React.useCallback(
    async (cur: UnlockedSession, encryptedBlob: string, err: unknown) => {
      if (!mayBeDone(err)) throw err
      if (sessionRef.current !== cur)
        return await settleLocked(cur, encryptedBlob, err)
      unansweredRef.current.push({ encryptedBlob, signIn: err.status === 401 })

      const look = await lookAtServer(cur)
      if (sessionRef.current !== cur)
        return await settleLocked(cur, encryptedBlob, err)
      if (look.kind === "ours") {
        adopt(look.session)
        return look.session.encryptedBlob === encryptedBlob
      }
      if (look.kind === "replaced") throw lockReplaced("refused", look.status)
      if (look.kind === "newer") {
        const { latest } = look
        if (
          latest &&
          !isOlder(latest, cur) &&
          (await wasStored(cur, encryptedBlob, {
            encryptedBlob: latest.encryptedBlob,
            revisions: latest.meta.revisions,
          }).catch(() => false))
        ) {
          if (sessionRef.current === cur) adopt(latest)
          return true
        }
        throw conflicted(cur, latest)
      }
      if (err.status === 401 || err.status === 404)
        return await settleRefusal(cur, err, "refused", look)
      if (look.kind !== "same") throw stillOpen()
      if (err.status === 409) throw conflicted(cur)
      // The server answered that it failed: its own words.
      throw err.outcomeUnknown || err.status < 500
        ? notStored()
        : serverFailed()
    },
    [
      adopt,
      conflicted,
      lockReplaced,
      lookAtServer,
      settleLocked,
      settleRefusal,
      stillOpen,
    ]
  )

  /** Runs one write at a time. One that fails after a lock is told there. */
  const enqueue = React.useCallback(
    <T,>(write: () => Promise<T>): Promise<T> => {
      const run = async () => {
        pendingWritesRef.current += 1
        setSaving(true)
        try {
          return await write()
        } catch (err) {
          if (!sessionRef.current && !(err instanceof RekeyError))
            setLostWork(leavesOpen(err) ? "unsure" : "refused")
          throw err
        } finally {
          pendingWritesRef.current -= 1
          if (pendingWritesRef.current === 0) setSaving(false)
        }
      }
      const queued = writeQueueRef.current.then(run, run)
      writeQueueRef.current = queued.catch(() => undefined)
      return queued
    },
    []
  )

  /** `mutator` returning what it was given: nothing to change, nothing saved. */
  const commitPayload = React.useCallback(
    (mutator: (prev: VaultPayload, nowIso: string) => VaultPayload) =>
      enqueue(async (): Promise<void> => {
        for (;;) {
          const open = sessionRef.current
          if (!open) throw new VaultLockedError()
          const { cur } = await settleUnanswered(open)
          const nowIso = new Date().toISOString()
          const changed = mutator(cur.payload, nowIso)
          if (changed === cur.payload) return
          const nextPayload = {
            ...changed,
            updated_at: nextUpdatedAt(cur.payload, nowIso),
          }
          const encryptedBlob = await encryptVaultPayload(
            cur.encKey,
            cur.meta.kdf_salt,
            nextPayload,
            cur.meta.kdf_params
          )

          // Guard against lock/reset while encryption was running.
          if (sessionRef.current !== cur) throw new VaultLockedError()

          let updated
          try {
            updated = await vaultApi.update({
              gate_proof: cur.gateProof,
              expected_version: cur.meta.version,
              encrypted_blob: encryptedBlob,
            })
          } catch (err) {
            if (await settleSave(cur, encryptedBlob, err)) return
            continue
          }

          // Guard against lock/reset while the PUT was in flight.
          if (sessionRef.current !== cur) return
          adopt({
            ...cur,
            payload: nextPayload,
            encryptedBlob,
            meta: {
              ...cur.meta,
              version: updated.version,
              updated_at: updated.updated_at,
              blob_bytes: updated.blob_bytes,
              revisions: updated.revisions,
            },
          })
          return
        }
      }),
    [adopt, enqueue, settleSave, settleUnanswered]
  )

  /**
   * Coming back to this page: another browser may have saved meanwhile, or the
   * outcome of a change is still open. Never a sign of activity, and the data
   * under unsaved text is only replaced when the person asks for it.
   */
  const checkingRef = React.useRef(false)
  const toldVersionRef = React.useRef(0)
  const checkServer = React.useCallback(async () => {
    const cur = sessionRef.current
    if (!cur || checkingRef.current || pendingWritesRef.current > 0) return
    checkingRef.current = true
    try {
      const open = unansweredRef.current.at(-1)
      const look = await lookAtServer(cur)
      if (sessionRef.current !== cur || pendingWritesRef.current > 0) return
      if (look.kind === "signed-out" || look.kind === "no-answer") return
      setAsking(false)
      if (look.kind === "ours") {
        adopt(look.session)
        // What was said about it before is out of date.
        toast.close()
        toast.add({
          title: look.rekeyed
            ? "Changed the passphrase"
            : "Your last change was saved",
          type: "success",
        })
      } else if (look.kind === "same" && open && asking) {
        toast.close()
        toast.add({
          title: open.rekey
            ? "Your passphrase was not changed"
            : "Your last change was not saved",
          description: open.rekey
            ? "The old one still works. Try again."
            : "Try again.",
          type: "error",
        })
      } else if (look.kind === "replaced" && !hasUnsaved()) {
        lockReplaced(null, look.status)
      } else if (
        look.kind === "newer" &&
        look.version === olderVersionRef.current
      ) {
        // Told already, and it stays here until the person asks for it.
      } else if (look.kind === "newer" && !hasUnsaved()) {
        await reloadVault()
      } else if (
        look.kind === "newer" &&
        toldVersionRef.current !== look.version
      ) {
        toldVersionRef.current = look.version
        const id = toast.add({
          title: "Vault changed somewhere else",
          description: "Reload when you are ready. What you typed stays.",
          type: "info",
          timeout: 10_000,
          actionProps: {
            children: "Reload latest",
            onClick: () => {
              toast.close(id)
              void reloadVault().catch(() => undefined)
            },
          },
        })
        newerToastRef.current = id
      }
    } catch {
      // Only a look: the next save says what is wrong.
    } finally {
      checkingRef.current = false
    }
  }, [adopt, asking, lockReplaced, lookAtServer, reloadVault])

  React.useEffect(() => {
    if (!unlocked) return
    const check = () => {
      if (document.visibilityState === "visible") void checkServer()
    }
    window.addEventListener("focus", check)
    window.addEventListener("online", check)
    document.addEventListener("visibilitychange", check)
    const timer = asking ? window.setInterval(check, 5000) : undefined
    return () => {
      window.removeEventListener("focus", check)
      window.removeEventListener("online", check)
      document.removeEventListener("visibilitychange", check)
      window.clearInterval(timer)
    }
  }, [unlocked, asking, checkServer])

  const upsertCredential = React.useCallback(
    async (
      entry: Omit<CredentialEntry, "id" | "created_at" | "updated_at"> & {
        id?: string
        created_at?: string
        updated_at?: string
      }
    ) => {
      let saved!: CredentialEntry
      await commitPayload((prev, nowIso) => {
        const existing = entry.id
          ? prev.credentials.find((c) => c.id === entry.id)
          : undefined
        const tags = Array.from(
          new Set(entry.tags.map((t) => t.trim()).filter(Boolean))
        )
        saved = {
          id: existing?.id ?? entry.id ?? crypto.randomUUID(),
          title: entry.title.trim(),
          username: entry.username.trim(),
          password: entry.password,
          url: entry.url.trim(),
          notes: entry.notes.trim(),
          tags,
          favorite: existing ? existing.favorite : entry.favorite,
          created_at: existing?.created_at ?? entry.created_at ?? nowIso,
          updated_at: entry.updated_at ?? nowIso,
        }
        const nextList = existing
          ? prev.credentials.map((c) => (c.id === saved.id ? saved : c))
          : [saved, ...prev.credentials]
        return { ...prev, credentials: nextList }
      })
      return saved
    },
    [commitPayload]
  )

  const deleteCredentials = React.useCallback(
    async (ids: readonly string[]) => {
      const idSet = new Set(ids)
      let taken: CredentialEntry[] = []
      await commitPayload((prev) => {
        const here = prev.credentials.filter((c) => idSet.has(c.id))
        // Gone already: an earlier try was stored, or somebody else did it.
        if (!here.length) return prev
        taken = here
        return {
          ...prev,
          credentials: prev.credentials.filter((c) => !idSet.has(c.id)),
        }
      })
      return taken
    },
    [commitPayload]
  )

  const restoreCredential = React.useCallback(
    (entry: CredentialEntry) =>
      commitPayload((prev) =>
        prev.credentials.some((c) => c.id === entry.id)
          ? prev
          : { ...prev, credentials: [entry, ...prev.credentials] }
      ),
    [commitPayload]
  )

  const upsertTotp = React.useCallback(
    async (
      entry: Omit<TotpEntry, "id" | "created_at" | "updated_at"> & {
        id?: string
        created_at?: string
        updated_at?: string
      }
    ) => {
      let saved!: TotpEntry
      await commitPayload((prev, nowIso) => {
        const existing = entry.id
          ? prev.totps.find((t) => t.id === entry.id)
          : undefined
        const tags = Array.from(
          new Set(entry.tags.map((t) => t.trim()).filter(Boolean))
        )
        saved = {
          id: existing?.id ?? entry.id ?? crypto.randomUUID(),
          issuer: entry.issuer.trim(),
          account: entry.account.trim(),
          secret: entry.secret.trim(),
          algorithm: entry.algorithm,
          digits: entry.digits,
          period: entry.period,
          notes: entry.notes.trim(),
          tags,
          favorite: existing ? existing.favorite : entry.favorite,
          created_at: existing?.created_at ?? entry.created_at ?? nowIso,
          updated_at: entry.updated_at ?? nowIso,
        }
        const nextList = existing
          ? prev.totps.map((t) => (t.id === saved.id ? saved : t))
          : [saved, ...prev.totps]
        return { ...prev, totps: nextList }
      })
      return saved
    },
    [commitPayload]
  )

  const deleteTotps = React.useCallback(
    async (ids: readonly string[]) => {
      const idSet = new Set(ids)
      let taken: TotpEntry[] = []
      await commitPayload((prev) => {
        const here = prev.totps.filter((t) => idSet.has(t.id))
        // Gone already: an earlier try was stored, or somebody else did it.
        if (!here.length) return prev
        taken = here
        return {
          ...prev,
          totps: prev.totps.filter((t) => !idSet.has(t.id)),
        }
      })
      return taken
    },
    [commitPayload]
  )

  const restoreTotp = React.useCallback(
    (entry: TotpEntry) =>
      commitPayload((prev) =>
        prev.totps.some((t) => t.id === entry.id)
          ? prev
          : { ...prev, totps: [entry, ...prev.totps] }
      ),
    [commitPayload]
  )

  const updatePreferences = React.useCallback(
    async (prefs: VaultPreferences) => {
      await commitPayload((prev) => ({
        ...prev,
        settings: {
          auto_lock_minutes: prefs.auto_lock_minutes,
          clipboard_clear_seconds: prefs.clipboard_clear_seconds,
        },
      }))
    },
    [commitPayload]
  )

  const rekeyVault = React.useCallback(
    async (
      currentPassphrase: string,
      newPassphrase: string,
      newKdfParams: KdfParams
    ) => {
      const validNewKdfParams = validateKdfParams(newKdfParams)

      return enqueue(async (): Promise<{ durationMs: number }> => {
        const open = sessionRef.current
        if (!open) throw new VaultLockedError()

        // An earlier try without an answer may have changed it already.
        const { cur, rekeyed } = await settleUnanswered(open).catch(
          (err: unknown) => {
            const tried = unansweredRef.current.some((sent) => sent.rekey)
            throw tried && leavesOpen(err) ? rekeyUnknown() : err
          }
        )
        if (rekeyed) {
          const typed = await deriveVaultKeys(
            newPassphrase,
            cur.meta.kdf_salt,
            cur.meta.kdf_params
          )
          const proof = await computeGateProof(
            typed.gateKey,
            cur.meta.gate_seed
          )
          if (proof !== cur.gateProof) throw rekeyDoneBefore()
          return { durationMs: typed.durationMs }
        }

        const currentGateSeed = validateGateSeed(cur.meta.gate_seed)
        // Independently re-derive current gate proof from the entered passphrase.
        const currentKeys = await deriveVaultKeys(
          currentPassphrase,
          cur.meta.kdf_salt,
          cur.meta.kdf_params
        )
        const currentGateProof = await computeGateProof(
          currentKeys.gateKey,
          currentGateSeed
        )
        if (currentGateProof !== cur.gateProof) {
          throw new ApiError(401, "Incorrect passphrase")
        }
        if (sessionRef.current !== cur) throw new VaultLockedError()

        const { gate_seed: rawNewGateSeed } = await vaultApi.challenge()
        const newGateSeed = validateGateSeed(rawNewGateSeed)
        const newSalt = generateSaltB64()
        const nextKeys = await deriveVaultKeys(
          newPassphrase,
          newSalt,
          validNewKdfParams
        )
        const newGateProof = await computeGateProof(
          nextKeys.gateKey,
          newGateSeed
        )
        const nextPayload: VaultPayload = {
          ...cur.payload,
          updated_at: nextUpdatedAt(cur.payload, new Date().toISOString()),
        }
        const newEncryptedBlob = await encryptVaultPayload(
          nextKeys.encKey,
          newSalt,
          nextPayload,
          validNewKdfParams
        )

        if (sessionRef.current !== cur) throw new VaultLockedError()

        const rekey = {
          encKey: nextKeys.encKey,
          gateProof: newGateProof,
          meta: {
            ...cur.meta,
            kdf_salt: newSalt,
            kdf_params: validNewKdfParams,
            gate_seed: newGateSeed,
            lastKdfDurationMs: nextKeys.durationMs,
          },
        }
        const done = { durationMs: nextKeys.durationMs }

        let res
        try {
          res = await vaultApi.rekey({
            current_gate_proof: currentGateProof,
            expected_version: cur.meta.version,
            new_gate_seed: newGateSeed,
            new_gate_proof: newGateProof,
            new_kdf_salt: newSalt,
            new_kdf_params: validNewKdfParams,
            new_encrypted_blob: newEncryptedBlob,
          })
        } catch (err) {
          if (!mayBeDone(err))
            throw sessionRef.current === cur ? err : rekeyNotDone()
          if (sessionRef.current !== cur) {
            // Locked meanwhile: the lock screen still needs to know which
            // passphrase opens the vault. The status alone tells.
            const now = await vaultApi
              .status({ skipUnauthorizedRedirect: true })
              .catch(() => null)
            if (now?.initialized && now.gate_seed === newGateSeed) {
              setStatus(now)
              return done
            }
            if (!now) throw rekeyUnknown()
            if (now.initialized && now.gate_seed === currentGateSeed)
              throw rekeyNotDone()
            // A third passphrase, or no vault: neither of the two opens it.
            if (!sessionRef.current) {
              setStatus(now)
              setLockedReason("replaced")
            }
            throw sessionReplaced()
          }

          const sent: Unanswered = { encryptedBlob: newEncryptedBlob, rekey }
          unansweredRef.current.push(sent)
          const look = await lookAtServer(cur)
          if (sessionRef.current !== cur) throw rekeyUnknown()
          switch (look.kind) {
            case "ours":
              adopt(look.session)
              return done
            case "newer":
              throw conflicted(cur, look.latest)
            case "replaced":
              throw lockReplaced("refused", look.status)
            case "same":
              if (err.status === 409) throw conflicted(cur)
              // The passphrase was checked here before it was sent, so a 401
              // came from the sign-in in front.
              if (err.status === 401 || err.status === 404)
                return await settleRefusal(cur, err, "refused", look)
              throw err.outcomeUnknown || err.status < 500
                ? rekeyNotDone()
                : err
            default:
              sent.signIn = err.status === 401 && look.kind === "signed-out"
              if (sent.signIn || err.status === 404 || isSessionEnded(err))
                return await settleRefusal(cur, err, "refused", look)
              setAsking(true)
              throw rekeyUnknown()
          }
        }

        const next: UnlockedSession = {
          ...rekey,
          payload: nextPayload,
          encryptedBlob: newEncryptedBlob,
          meta: {
            ...rekey.meta,
            version: res.version,
            gate_seed: res.gate_seed,
            blob_bytes: res.blob_bytes,
            updated_at: res.updated_at,
            revisions: res.revisions,
          },
        }
        // Locked meanwhile: it stays locked, and the lock screen reads the
        // new status.
        if (sessionRef.current !== cur) void refreshStatus()
        else if (res.gate_seed !== newGateSeed) throw lockReplaced(null)
        else adopt(next)
        return done
      })
    },
    [
      adopt,
      conflicted,
      enqueue,
      lockReplaced,
      lookAtServer,
      refreshStatus,
      settleRefusal,
      settleUnanswered,
    ]
  )

  const resetVault = React.useCallback(
    async (passphrase: string) => {
      return enqueue(async (): Promise<void> => {
        const cur = sessionRef.current
        const done = () => {
          updateSession(null)
          setLockedReason(null)
          setLostWork(null)
          setStatus({ initialized: false })
          clearSensitiveSessionSideEffects()
          tabsRef.current?.postMessage(LOCK_TABS)
        }
        const latestStatus = await vaultApi.status()
        if (!latestStatus.initialized) return done()
        if (cur !== null && sessionRef.current !== cur) {
          throw new VaultLockedError()
        }
        const validKdfParams = validateVaultKdfAndSalt(
          latestStatus.kdf_params,
          latestStatus.kdf_salt
        )
        const validGateSeed = validateGateSeed(latestStatus.gate_seed)
        const { gateKey } = await deriveVaultKeys(
          passphrase,
          latestStatus.kdf_salt,
          validKdfParams
        )
        const gateProof = await computeGateProof(gateKey, validGateSeed)
        // Abort if an idle/manual lock occurred while Argon2id was running.
        if (cur !== null && sessionRef.current !== cur) {
          throw new VaultLockedError()
        }
        try {
          await vaultApi.reset(gateProof)
        } catch (err) {
          if (!mayBeDone(err)) throw err
          // Is there still a vault, and is it this one?
          const now = await vaultApi
            .status({ skipUnauthorizedRedirect: true })
            .catch(() => null)
          if (!now) throw err.status === 401 ? err : resetUnknown()
          if (now.initialized) {
            if (now.gate_seed !== validGateSeed) throw changedJustNow()
            throw leavesOpen(err) && (err.outcomeUnknown || err.status < 500)
              ? resetNotDone()
              : err
          }
        }
        done()
      })
    },
    [enqueue, updateSession]
  )

  const restoreRevision = React.useCallback(
    async (revisionId: number) => {
      const open = sessionRef.current
      if (!open) throw new VaultLockedError()
      const { cur } = await settleUnanswered(open)
      let rev
      try {
        rev = await vaultApi.fetchRevision(revisionId, cur.gateProof)
      } catch (err) {
        // The only one the server calls by that name: newer ones took its place.
        if (err instanceof ApiError && /revision/i.test(err.message))
          throw new VaultClientError(
            "This snapshot is no longer on the server."
          )
        // Only reading so far: nothing was changed.
        if (leavesOpen(err)) throw new VaultClientError(SERVER_AWAY)
        return await settleRefusal(cur, err, "refused")
      }
      if (sessionRef.current !== cur) {
        throw new VaultLockedError()
      }
      let restoredPayload: VaultPayload
      try {
        restoredPayload = await decryptVaultPayload(
          cur.encKey,
          cur.meta.kdf_salt,
          rev.encrypted_blob,
          cur.meta.kdf_params
        )
      } catch (err) {
        throw unreadable(err, "snapshot")
      }
      if (sessionRef.current !== cur) {
        throw new VaultLockedError()
      }
      await commitPayload(() => ({ ...restoredPayload }))
    },
    [commitPayload, settleRefusal, settleUnanswered]
  )

  /** The server's latest version as a file, or this page's when it is silent. */
  const exportBackup = React.useCallback(async () => {
    const cur = sessionRef.current
    if (!cur) return null
    let held = cur
    const look = await lookAtServer(cur)
    if (sessionRef.current !== cur) return null
    if (look.kind === "replaced") {
      lockReplaced(null, look.status)
      return null
    }
    let latest = look.kind === "same"
    let older = false
    if (look.kind === "newer" || look.kind === "ours") {
      try {
        const now = look.kind === "ours" ? look.session : await fetchLatest(cur)
        older = isOlder(now, cur)
        if (!older) held = now
        latest = !older
      } catch {
        // Not to be had: the file holds what this page has.
      }
      if (sessionRef.current !== cur) return null
      if (latest && (look.kind === "ours" || !hasUnsaved())) adopt(held)
    }
    const json = JSON.stringify(
      {
        format: "noblephox-vault-backup-v1",
        exported_at: new Date().toISOString(),
        version: held.meta.version,
        kdf_salt: held.meta.kdf_salt,
        kdf_params: held.meta.kdf_params,
        encrypted_blob: held.encryptedBlob,
      },
      null,
      2
    )
    return { json, version: held.meta.version, latest, older }
  }, [adopt, fetchLatest, lockReplaced, lookAtServer])

  const importEncryptedBackup = React.useCallback(
    async (backupJson: string, backupPassphrase: string) => {
      const cur = sessionRef.current
      if (!cur) throw new VaultLockedError()
      const { salt, params, blob } = readBackup(backupJson)

      let importedPayload: VaultPayload
      try {
        importedPayload = await tryBothForms(
          salt,
          backupPassphrase,
          async () => {
            const { encKey } = await deriveVaultKeys(
              backupPassphrase,
              salt,
              params
            ).catch((err: unknown) => {
              // Says nothing about the file or the passphrase.
              throw new VaultClientError(describeVaultError(err))
            })
            if (sessionRef.current !== cur) throw new VaultLockedError()
            return decryptVaultPayload(encKey, salt, blob, params)
          },
          isWrongKey
        )
      } catch (err) {
        throw err instanceof VaultClientError ? err : unreadable(err, "backup")
      }
      if (sessionRef.current !== cur) {
        throw new VaultLockedError()
      }
      await commitPayload(() => ({ ...importedPayload }))
      return {
        credentials: importedPayload.credentials.length,
        totps: importedPayload.totps.length,
      }
    },
    [commitPayload]
  )

  const value = React.useMemo<VaultContextValue>(
    () => ({
      status,
      statusLoading,
      statusError,
      refreshStatus,
      unlocked: session !== null,
      isUnlocked,
      lostWork,
      asking,
      lockedReason,
      clearLockedReason,
      payload: session?.payload ?? null,
      meta: session?.meta ?? null,
      saving,
      initializeVault,
      unlockVault,
      reloadVault,
      lockVault,
      upsertCredential,
      deleteCredentials,
      restoreCredential,
      upsertTotp,
      deleteTotps,
      restoreTotp,
      updatePreferences,
      rekeyVault,
      resetVault,
      restoreRevision,
      exportBackup,
      importEncryptedBackup,
    }),
    [
      status,
      statusLoading,
      statusError,
      refreshStatus,
      session,
      isUnlocked,
      lostWork,
      asking,
      lockedReason,
      clearLockedReason,
      saving,
      initializeVault,
      unlockVault,
      reloadVault,
      lockVault,
      upsertCredential,
      deleteCredentials,
      restoreCredential,
      upsertTotp,
      deleteTotps,
      restoreTotp,
      updatePreferences,
      rekeyVault,
      resetVault,
      restoreRevision,
      exportBackup,
      importEncryptedBackup,
    ]
  )

  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>
}
