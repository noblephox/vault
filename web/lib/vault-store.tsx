"use client"

import * as React from "react"

import { ApiError, describeError } from "@/lib/api"
import {
  computeGateProof,
  decryptVaultPayload,
  deriveVaultKeys,
  encryptVaultPayload,
  generateSaltB64,
} from "@/lib/crypto/cipher"
import type { KdfParams } from "@/lib/crypto/kdf"
import {
  type CredentialEntry,
  type TotpEntry,
  type VaultPayload,
  type VaultPreferences,
  createEmptyVaultPayload,
} from "@/lib/crypto/vault-schema"
import { clearManagedClipboard } from "@/lib/use-clipboard-clear"
import {
  type RevisionSummary,
  type VaultStatusResponse,
  vaultApi,
} from "@/lib/vault-api"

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

export function describeVaultError(error: unknown): string {
  if (error instanceof VaultClientError) return error.message
  if (error instanceof ApiError) return describeError(error)
  if (
    error instanceof DOMException &&
    (error.name === "OperationError" || error.name === "DataError")
  ) {
    return "Decryption failed. Check your passphrase or encrypted payload."
  }
  if (
    error instanceof Error &&
    /argon2|webcrypto|subtle|worker|decrypt|cipher|backup|passphrase|locked/i.test(
      error.message
    )
  ) {
    return error.message
  }
  return describeError(error)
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

export type LockedReason = "manual" | "idle" | null

type UnlockedSession = {
  encKey: CryptoKey
  gateProof: string
  payload: VaultPayload
  meta: VaultSessionMeta
  encryptedBlob: string
}

export type VaultContextValue = {
  status: VaultStatusResponse | null
  statusLoading: boolean
  statusError: string | null
  refreshStatus: () => Promise<void>
  unlocked: boolean
  lockedReason: LockedReason
  lastAutoLockMinutes: number
  clearLockedReason: () => void
  payload: VaultPayload | null
  meta: VaultSessionMeta | null
  saving: boolean
  initializeVault: (
    passphrase: string,
    kdfParams: KdfParams
  ) => Promise<{ durationMs: number }>
  unlockVault: (passphrase: string) => Promise<{ durationMs: number }>
  lockVault: (reason?: "manual" | "idle") => void
  upsertCredential: (
    entry: Omit<CredentialEntry, "id" | "created_at" | "updated_at"> & {
      id?: string
      created_at?: string
      updated_at?: string
    }
  ) => Promise<CredentialEntry>
  deleteCredentials: (ids: readonly string[]) => Promise<void>
  upsertTotp: (
    entry: Omit<TotpEntry, "id" | "created_at" | "updated_at"> & {
      id?: string
      created_at?: string
      updated_at?: string
    }
  ) => Promise<TotpEntry>
  deleteTotps: (ids: readonly string[]) => Promise<void>
  updatePreferences: (prefs: VaultPreferences) => Promise<void>
  rekeyVault: (
    currentPassphrase: string,
    newPassphrase: string,
    newKdfParams: KdfParams
  ) => Promise<{ durationMs: number }>
  resetVault: (passphrase: string) => Promise<void>
  restoreRevision: (revisionId: number) => Promise<void>
  buildEncryptedBackupJson: () => string | null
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

function stripSensitiveUrlQuery(): void {
  if (typeof window === "undefined") return
  try {
    const url = new URL(window.location.href)
    if (url.searchParams.has("q") || url.searchParams.has("new")) {
      url.searchParams.delete("q")
      url.searchParams.delete("new")
      const next =
        url.pathname +
        (url.searchParams.toString() ? `?${url.searchParams.toString()}` : "") +
        url.hash
      window.history.replaceState(window.history.state, "", next)
    }
  } catch {
    // Ignore history restrictions.
  }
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
  const [lastAutoLockMinutes, setLastAutoLockMinutes] = React.useState(15)

  // Keep latest session in a ref so sequential mutations always see current version.
  const sessionRef = React.useRef<UnlockedSession | null>(null)
  // Promise queue to serialize encrypted blob writes and avoid version races.
  const writeQueueRef = React.useRef<Promise<unknown>>(Promise.resolve())
  const pendingWritesRef = React.useRef(0)

  React.useEffect(() => {
    sessionRef.current = session
  }, [session])

  const clearLockedReason = React.useCallback(() => {
    setLockedReason(null)
  }, [])

  const refreshStatus = React.useCallback(async () => {
    setStatusLoading(true)
    setStatusError(null)
    try {
      const next = await vaultApi.status()
      setStatus(next)
    } catch (err) {
      setStatusError(describeVaultError(err))
    } finally {
      setStatusLoading(false)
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

  const lockVault = React.useCallback((reason: "manual" | "idle" = "manual") => {
    const mins = sessionRef.current?.payload.settings.auto_lock_minutes
    if (typeof mins === "number" && mins > 0) {
      setLastAutoLockMinutes(mins)
    }
    sessionRef.current = null
    setSession(null)
    setLockedReason(reason)
    clearManagedClipboard()
    stripSensitiveUrlQuery()
  }, [])

  // Idle auto-lock timer driven by decrypted vault preferences.
  // Tracks wall-clock lastActivity so laptop sleep or backgrounded tabs lock
  // immediately on wake/visibility instead of resetting the countdown.
  const autoLockMinutes = session?.payload.settings.auto_lock_minutes ?? 0
  React.useEffect(() => {
    if (!session || autoLockMinutes <= 0) return
    const timeoutMs = autoLockMinutes * 60_000
    let lastActivity = Date.now()
    let timer = window.setTimeout(() => lockVault("idle"), timeoutMs)

    const checkOrReschedule = () => {
      const elapsed = Date.now() - lastActivity
      if (elapsed >= timeoutMs) {
        lockVault("idle")
        return
      }
      window.clearTimeout(timer)
      timer = window.setTimeout(() => lockVault("idle"), timeoutMs - elapsed)
    }

    const bump = () => {
      const elapsed = Date.now() - lastActivity
      if (elapsed >= timeoutMs) {
        lockVault("idle")
        return
      }
      lastActivity = Date.now()
      window.clearTimeout(timer)
      timer = window.setTimeout(() => lockVault("idle"), timeoutMs)
    }

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        checkOrReschedule()
      }
    }

    window.addEventListener("pointerdown", bump, { passive: true })
    window.addEventListener("keydown", bump, { passive: true })
    // Capture scroll on any nested scroll container (such as AppShell <main>).
    window.addEventListener("scroll", bump, { capture: true, passive: true })
    window.addEventListener("focus", checkOrReschedule, { passive: true })
    document.addEventListener("visibilitychange", onVisibility)

    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("pointerdown", bump)
      window.removeEventListener("keydown", bump)
      window.removeEventListener("scroll", bump, true)
      window.removeEventListener("focus", checkOrReschedule)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [session, autoLockMinutes, lockVault])

  const initializeVault = React.useCallback(
    async (passphrase: string, kdfParams: KdfParams) => {
      const { gate_seed } = await vaultApi.challenge()
      const kdfSalt = generateSaltB64()
      const { encKey, gateKey, durationMs } = await deriveVaultKeys(
        passphrase,
        kdfSalt,
        kdfParams
      )
      const gateProof = await computeGateProof(gateKey, gate_seed)
      const emptyPayload = createEmptyVaultPayload()
      const encryptedBlob = await encryptVaultPayload(
        encKey,
        kdfSalt,
        emptyPayload
      )

      const res = await vaultApi.initVault({
        gate_seed,
        gate_proof: gateProof,
        kdf_salt: kdfSalt,
        kdf_params: kdfParams,
        encrypted_blob: encryptedBlob,
      })

      const nextStatus: VaultStatusResponse = {
        initialized: true,
        version: res.version,
        kdf_salt: kdfSalt,
        kdf_params: kdfParams,
        gate_seed,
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
          kdf_params: kdfParams,
          gate_seed,
          blob_bytes: res.blob_bytes,
          created_at: res.created_at,
          updated_at: res.updated_at,
          revisions: [],
          lastKdfDurationMs: durationMs,
        },
      }
      sessionRef.current = nextSession
      setLockedReason(null)
      setStatus(nextStatus)
      setSession(nextSession)
      return { durationMs }
    },
    []
  )

  const unlockVault = React.useCallback(async (passphrase: string) => {
    const latestStatus = await vaultApi.status()
    if (!latestStatus.initialized) {
      setStatus(latestStatus)
      throw new VaultClientError(
        "Vault is not initialized yet. Create a new master passphrase."
      )
    }
    setStatus(latestStatus)

    const { encKey, gateKey, durationMs } = await deriveVaultKeys(
      passphrase,
      latestStatus.kdf_salt,
      latestStatus.kdf_params
    )
    const gateProof = await computeGateProof(gateKey, latestStatus.gate_seed)
    const unlockedRes = await vaultApi.unlock(gateProof)
    let decrypted: VaultPayload
    try {
      decrypted = await decryptVaultPayload(
        encKey,
        unlockedRes.kdf_salt,
        unlockedRes.encrypted_blob
      )
    } catch {
      throw new VaultClientError(
        "Vault payload could not be decrypted with this passphrase."
      )
    }

    const nextSession: UnlockedSession = {
      encKey,
      gateProof,
      payload: decrypted,
      encryptedBlob: unlockedRes.encrypted_blob,
      meta: {
        version: unlockedRes.version,
        kdf_salt: unlockedRes.kdf_salt,
        kdf_params: unlockedRes.kdf_params,
        gate_seed: unlockedRes.gate_seed,
        blob_bytes: unlockedRes.blob_bytes,
        created_at: unlockedRes.created_at,
        updated_at: unlockedRes.updated_at,
        revisions: unlockedRes.revisions,
        lastKdfDurationMs: durationMs,
      },
    }
    sessionRef.current = nextSession
    setLockedReason(null)
    setSession(nextSession)
    return { durationMs }
  }, [])

  const commitPayload = React.useCallback(
    async (mutator: (prev: VaultPayload, nowIso: string) => VaultPayload) => {
      const run = async (): Promise<VaultPayload> => {
        const cur = sessionRef.current
        if (!cur) throw new VaultClientError("Vault is locked.")
        pendingWritesRef.current += 1
        setSaving(true)
        try {
          const nowIso = new Date().toISOString()
          const nextPayload: VaultPayload = {
            ...mutator(cur.payload, nowIso),
            updated_at: nowIso,
          }
          const encryptedBlob = await encryptVaultPayload(
            cur.encKey,
            cur.meta.kdf_salt,
            nextPayload
          )
          const updated = await vaultApi.update({
            gate_proof: cur.gateProof,
            expected_version: cur.meta.version,
            encrypted_blob: encryptedBlob,
          })

          // Guard against lock/reset while the PUT was in flight.
          if (sessionRef.current !== cur) {
            return nextPayload
          }

          const nextMeta: VaultSessionMeta = {
            ...cur.meta,
            version: updated.version,
            updated_at: updated.updated_at,
            blob_bytes: updated.blob_bytes,
            revisions: updated.revisions,
          }
          const nextSession: UnlockedSession = {
            ...cur,
            payload: nextPayload,
            encryptedBlob,
            meta: nextMeta,
          }
          sessionRef.current = nextSession
          setSession(nextSession)
          setStatus((prev) =>
            prev && prev.initialized
              ? {
                  ...prev,
                  version: updated.version,
                  updated_at: updated.updated_at,
                  blob_bytes: updated.blob_bytes,
                  revisions_count: updated.revisions.length,
                }
              : prev
          )
          return nextPayload
        } finally {
          pendingWritesRef.current = Math.max(0, pendingWritesRef.current - 1)
          if (pendingWritesRef.current === 0) {
            setSaving(false)
          }
        }
      }

      const queued = writeQueueRef.current.then(run, run)
      writeQueueRef.current = queued.catch(() => undefined)
      return queued
    },
    []
  )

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
      await commitPayload((prev) => ({
        ...prev,
        credentials: prev.credentials.filter((c) => !idSet.has(c.id)),
      }))
    },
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
      await commitPayload((prev) => ({
        ...prev,
        totps: prev.totps.filter((t) => !idSet.has(t.id)),
      }))
    },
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
      const cur = sessionRef.current
      if (!cur) throw new VaultClientError("Vault is locked.")

      // Independently re-derive current gate proof from the entered passphrase.
      const currentKeys = await deriveVaultKeys(
        currentPassphrase,
        cur.meta.kdf_salt,
        cur.meta.kdf_params
      )
      const currentGateProof = await computeGateProof(
        currentKeys.gateKey,
        cur.meta.gate_seed
      )

      const { gate_seed: newGateSeed } = await vaultApi.challenge()
      const newSalt = generateSaltB64()
      const nextKeys = await deriveVaultKeys(
        newPassphrase,
        newSalt,
        newKdfParams
      )
      const newGateProof = await computeGateProof(
        nextKeys.gateKey,
        newGateSeed
      )
      const nowIso = new Date().toISOString()
      const nextPayload: VaultPayload = {
        ...cur.payload,
        updated_at: nowIso,
      }
      const newEncryptedBlob = await encryptVaultPayload(
        nextKeys.encKey,
        newSalt,
        nextPayload
      )

      const res = await vaultApi.rekey({
        current_gate_proof: currentGateProof,
        expected_version: cur.meta.version,
        new_gate_seed: newGateSeed,
        new_gate_proof: newGateProof,
        new_kdf_salt: newSalt,
        new_kdf_params: newKdfParams,
        new_encrypted_blob: newEncryptedBlob,
      })

      const nextMeta: VaultSessionMeta = {
        ...cur.meta,
        version: res.version,
        kdf_salt: newSalt,
        kdf_params: newKdfParams,
        gate_seed: res.gate_seed,
        blob_bytes: res.blob_bytes,
        updated_at: res.updated_at,
        revisions: res.revisions,
        lastKdfDurationMs: nextKeys.durationMs,
      }
      const nextSession: UnlockedSession = {
        encKey: nextKeys.encKey,
        gateProof: newGateProof,
        payload: nextPayload,
        encryptedBlob: newEncryptedBlob,
        meta: nextMeta,
      }
      sessionRef.current = nextSession
      setSession(nextSession)
      setStatus({
        initialized: true,
        version: res.version,
        kdf_salt: newSalt,
        kdf_params: newKdfParams,
        gate_seed: res.gate_seed,
        blob_bytes: res.blob_bytes,
        revisions_count: res.revisions.length,
        created_at: cur.meta.created_at,
        updated_at: res.updated_at,
      })
      return { durationMs: nextKeys.durationMs }
    },
    []
  )

  const resetVault = React.useCallback(async (passphrase: string) => {
    const latestStatus = await vaultApi.status()
    if (!latestStatus.initialized) {
      sessionRef.current = null
      setStatus(latestStatus)
      setSession(null)
      clearManagedClipboard()
      return
    }
    const { gateKey } = await deriveVaultKeys(
      passphrase,
      latestStatus.kdf_salt,
      latestStatus.kdf_params
    )
    const gateProof = await computeGateProof(gateKey, latestStatus.gate_seed)
    await vaultApi.reset(gateProof)
    sessionRef.current = null
    setSession(null)
    setLockedReason(null)
    setStatus({ initialized: false })
    clearManagedClipboard()
    stripSensitiveUrlQuery()
  }, [])

  const restoreRevision = React.useCallback(
    async (revisionId: number) => {
      const cur = sessionRef.current
      if (!cur) throw new VaultClientError("Vault is locked.")
      const rev = await vaultApi.fetchRevision(revisionId, cur.gateProof)
      let restoredPayload: VaultPayload
      try {
        restoredPayload = await decryptVaultPayload(
          cur.encKey,
          cur.meta.kdf_salt,
          rev.encrypted_blob
        )
      } catch {
        throw new VaultClientError(
          "This snapshot was encrypted under a previous master passphrase and cannot be decrypted with the current key."
        )
      }
      await commitPayload(() => restoredPayload)
    },
    [commitPayload]
  )

  const buildEncryptedBackupJson = React.useCallback(() => {
    const cur = sessionRef.current
    if (!cur) return null
    return JSON.stringify(
      {
        format: "noblephox-vault-backup-v1",
        exported_at: new Date().toISOString(),
        version: cur.meta.version,
        kdf_salt: cur.meta.kdf_salt,
        kdf_params: cur.meta.kdf_params,
        encrypted_blob: cur.encryptedBlob,
      },
      null,
      2
    )
  }, [])

  const importEncryptedBackup = React.useCallback(
    async (backupJson: string, backupPassphrase: string) => {
      let parsed: unknown
      try {
        parsed = JSON.parse(backupJson)
      } catch {
        throw new VaultClientError("Backup file is not valid JSON.")
      }
      if (!parsed || typeof parsed !== "object") {
        throw new VaultClientError("Backup file structure is invalid.")
      }
      const obj = parsed as Record<string, unknown>
      if (
        obj.format !== "noblephox-vault-backup-v1" ||
        typeof obj.kdf_salt !== "string" ||
        typeof obj.encrypted_blob !== "string" ||
        !obj.kdf_params ||
        typeof obj.kdf_params !== "object"
      ) {
        throw new VaultClientError("Unrecognized vault backup format.")
      }

      const { encKey } = await deriveVaultKeys(
        backupPassphrase,
        obj.kdf_salt,
        obj.kdf_params as KdfParams
      )
      let importedPayload: VaultPayload
      try {
        importedPayload = await decryptVaultPayload(
          encKey,
          obj.kdf_salt,
          obj.encrypted_blob
        )
      } catch {
        throw new VaultClientError(
          "Could not decrypt backup with that passphrase."
        )
      }
      await commitPayload(() => importedPayload)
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
      lockedReason,
      lastAutoLockMinutes,
      clearLockedReason,
      payload: session?.payload ?? null,
      meta: session?.meta ?? null,
      saving,
      initializeVault,
      unlockVault,
      lockVault,
      upsertCredential,
      deleteCredentials,
      upsertTotp,
      deleteTotps,
      updatePreferences,
      rekeyVault,
      resetVault,
      restoreRevision,
      buildEncryptedBackupJson,
      importEncryptedBackup,
    }),
    [
      status,
      statusLoading,
      statusError,
      refreshStatus,
      session,
      lockedReason,
      lastAutoLockMinutes,
      clearLockedReason,
      saving,
      initializeVault,
      unlockVault,
      lockVault,
      upsertCredential,
      deleteCredentials,
      upsertTotp,
      deleteTotps,
      updatePreferences,
      rekeyVault,
      resetVault,
      restoreRevision,
      buildEncryptedBackupJson,
      importEncryptedBackup,
    ]
  )

  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>
}
