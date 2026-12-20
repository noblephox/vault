"use client"

import * as React from "react"

import { describeError } from "@/lib/api"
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
import {
  type RevisionSummary,
  type VaultStatusResponse,
  vaultApi,
} from "@/lib/vault-api"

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
  payload: VaultPayload | null
  meta: VaultSessionMeta | null
  saving: boolean
  initializeVault: (
    passphrase: string,
    kdfParams: KdfParams
  ) => Promise<{ durationMs: number }>
  unlockVault: (passphrase: string) => Promise<{ durationMs: number }>
  lockVault: () => void
  upsertCredential: (
    entry: Omit<CredentialEntry, "id" | "created_at" | "updated_at"> & {
      id?: string
    }
  ) => Promise<CredentialEntry>
  deleteCredentials: (ids: readonly string[]) => Promise<void>
  upsertTotp: (
    entry: Omit<TotpEntry, "id" | "created_at" | "updated_at"> & {
      id?: string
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

  // Keep latest session in a ref so sequential mutations always see current version.
  const sessionRef = React.useRef<UnlockedSession | null>(null)
  React.useEffect(() => {
    sessionRef.current = session
  }, [session])

  const refreshStatus = React.useCallback(async () => {
    setStatusLoading(true)
    setStatusError(null)
    try {
      const next = await vaultApi.status()
      setStatus(next)
    } catch (err) {
      setStatusError(describeError(err))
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
        if (!cancelled) setStatusError(describeError(err))
      })
      .finally(() => {
        if (!cancelled) setStatusLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [initialStatus])

  const lockVault = React.useCallback(() => {
    setSession(null)
    sessionRef.current = null
  }, [])

  // Idle auto-lock timer driven by decrypted vault preferences.
  const autoLockMinutes = session?.payload.settings.auto_lock_minutes ?? 0
  React.useEffect(() => {
    if (!session || autoLockMinutes <= 0) return
    const timeoutMs = autoLockMinutes * 60_000
    let timer = window.setTimeout(lockVault, timeoutMs)

    const bump = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(lockVault, timeoutMs)
    }

    const events: (keyof WindowEventMap)[] = [
      "pointerdown",
      "keydown",
      "scroll",
      "focus",
    ]
    for (const ev of events) {
      window.addEventListener(ev, bump, { passive: true })
    }
    return () => {
      window.clearTimeout(timer)
      for (const ev of events) {
        window.removeEventListener(ev, bump)
      }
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
      setStatus(nextStatus)
      setSession({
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
      })
      return { durationMs }
    },
    []
  )

  const unlockVault = React.useCallback(async (passphrase: string) => {
    const latestStatus = await vaultApi.status()
    setStatus(latestStatus)
    if (!latestStatus.initialized) {
      throw new Error("Vault is not initialized yet.")
    }

    const { encKey, gateKey, durationMs } = await deriveVaultKeys(
      passphrase,
      latestStatus.kdf_salt,
      latestStatus.kdf_params
    )
    const gateProof = await computeGateProof(gateKey, latestStatus.gate_seed)
    const unlockedRes = await vaultApi.unlock(gateProof)
    const decrypted = await decryptVaultPayload(
      encKey,
      unlockedRes.kdf_salt,
      unlockedRes.encrypted_blob
    )

    setSession({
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
    })
    return { durationMs }
  }, [])

  const commitPayload = React.useCallback(
    async (mutator: (prev: VaultPayload, nowIso: string) => VaultPayload) => {
      const cur = sessionRef.current
      if (!cur) throw new Error("Vault is locked.")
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
        setSaving(false)
      }
    },
    []
  )

  const upsertCredential = React.useCallback(
    async (
      entry: Omit<CredentialEntry, "id" | "created_at" | "updated_at"> & {
        id?: string
      }
    ) => {
      let saved!: CredentialEntry
      await commitPayload((prev, nowIso) => {
        const existing = entry.id
          ? prev.credentials.find((c) => c.id === entry.id)
          : undefined
        saved = {
          id: existing?.id ?? entry.id ?? crypto.randomUUID(),
          title: entry.title.trim(),
          username: entry.username.trim(),
          password: entry.password,
          url: entry.url.trim(),
          notes: entry.notes.trim(),
          tags: entry.tags.map((t) => t.trim()).filter(Boolean),
          favorite: entry.favorite,
          created_at: existing?.created_at ?? nowIso,
          updated_at: nowIso,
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
      }
    ) => {
      let saved!: TotpEntry
      await commitPayload((prev, nowIso) => {
        const existing = entry.id
          ? prev.totps.find((t) => t.id === entry.id)
          : undefined
        saved = {
          id: existing?.id ?? entry.id ?? crypto.randomUUID(),
          issuer: entry.issuer.trim(),
          account: entry.account.trim(),
          secret: entry.secret.trim(),
          algorithm: entry.algorithm,
          digits: entry.digits,
          period: entry.period,
          notes: entry.notes.trim(),
          tags: entry.tags.map((t) => t.trim()).filter(Boolean),
          favorite: entry.favorite,
          created_at: existing?.created_at ?? nowIso,
          updated_at: nowIso,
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
      if (!cur) throw new Error("Vault is locked.")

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
      setStatus(latestStatus)
      setSession(null)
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
    setStatus({ initialized: false })
  }, [])

  const restoreRevision = React.useCallback(
    async (revisionId: number) => {
      const cur = sessionRef.current
      if (!cur) throw new Error("Vault is locked.")
      const rev = await vaultApi.fetchRevision(revisionId, cur.gateProof)
      const restoredPayload = await decryptVaultPayload(
        cur.encKey,
        cur.meta.kdf_salt,
        rev.encrypted_blob
      )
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
        throw new Error("Backup file is not valid JSON.")
      }
      if (!parsed || typeof parsed !== "object") {
        throw new Error("Backup file structure is invalid.")
      }
      const obj = parsed as Record<string, unknown>
      if (
        obj.format !== "noblephox-vault-backup-v1" ||
        typeof obj.kdf_salt !== "string" ||
        typeof obj.encrypted_blob !== "string" ||
        !obj.kdf_params ||
        typeof obj.kdf_params !== "object"
      ) {
        throw new Error("Unrecognized vault backup format.")
      }

      const { encKey } = await deriveVaultKeys(
        backupPassphrase,
        obj.kdf_salt,
        obj.kdf_params as KdfParams
      )
      const importedPayload = await decryptVaultPayload(
        encKey,
        obj.kdf_salt,
        obj.encrypted_blob
      )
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
