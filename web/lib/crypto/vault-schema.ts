import type { TotpAlgorithm, TotpDigits } from "@/lib/crypto/totp"

export type CredentialEntry = {
  id: string
  title: string
  username: string
  password: string
  url: string
  notes: string
  tags: string[]
  favorite: boolean
  created_at: string
  updated_at: string
}

export type TotpEntry = {
  id: string
  issuer: string
  account: string
  secret: string
  algorithm: TotpAlgorithm
  digits: TotpDigits
  period: number
  notes: string
  tags: string[]
  favorite: boolean
  created_at: string
  updated_at: string
}

export type VaultPreferences = {
  auto_lock_minutes: number
  clipboard_clear_seconds: number
}

/**
 * Versioned encrypted vault document.
 * Credentials and TOTP authenticators are stored as strictly separate collections.
 */
export type VaultPayload = {
  schema_version: 1
  vault_id: string
  created_at: string
  updated_at: string
  settings: VaultPreferences
  credentials: CredentialEntry[]
  totps: TotpEntry[]
}

export const DEFAULT_VAULT_PREFERENCES: VaultPreferences = {
  auto_lock_minutes: 15,
  clipboard_clear_seconds: 30,
}

export function createEmptyVaultPayload(nowIso = new Date().toISOString()): VaultPayload {
  return {
    schema_version: 1,
    vault_id: crypto.randomUUID(),
    created_at: nowIso,
    updated_at: nowIso,
    settings: { ...DEFAULT_VAULT_PREFERENCES },
    credentials: [],
    totps: [],
  }
}

function asString(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v
    .filter((item): item is string => typeof item === "string")
    .map((s) => s.trim())
    .filter(Boolean)
}

function parseCredential(raw: unknown): CredentialEntry {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid credential record in vault payload.")
  }
  const obj = raw as Record<string, unknown>
  const now = new Date().toISOString()
  return {
    id: asString(obj.id) || crypto.randomUUID(),
    title: asString(obj.title, "Untitled"),
    username: asString(obj.username),
    password: asString(obj.password),
    url: asString(obj.url),
    notes: asString(obj.notes),
    tags: asStringArray(obj.tags),
    favorite: Boolean(obj.favorite),
    created_at: asString(obj.created_at, now),
    updated_at: asString(obj.updated_at, now),
  }
}

function parseTotp(raw: unknown): TotpEntry {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid TOTP record in vault payload.")
  }
  const obj = raw as Record<string, unknown>
  const now = new Date().toISOString()
  const algRaw = asString(obj.algorithm, "SHA1").toUpperCase()
  const algorithm: TotpAlgorithm =
    algRaw === "SHA256" || algRaw === "SHA512" ? algRaw : "SHA1"
  const digits: TotpDigits = obj.digits === 8 ? 8 : 6
  const periodNum = typeof obj.period === "number" ? obj.period : 30
  const period =
    Number.isFinite(periodNum) && periodNum >= 15 && periodNum <= 120
      ? Math.round(periodNum)
      : 30

  return {
    id: asString(obj.id) || crypto.randomUUID(),
    issuer: asString(obj.issuer, "Authenticator"),
    account: asString(obj.account),
    secret: asString(obj.secret),
    algorithm,
    digits,
    period,
    notes: asString(obj.notes),
    tags: asStringArray(obj.tags),
    favorite: Boolean(obj.favorite),
    created_at: asString(obj.created_at, now),
    updated_at: asString(obj.updated_at, now),
  }
}

export function parseVaultPayload(raw: unknown): VaultPayload {
  if (!raw || typeof raw !== "object") {
    throw new Error("Decrypted vault payload is not an object.")
  }
  const obj = raw as Record<string, unknown>
  if (obj.schema_version !== 1) {
    throw new Error(`Unsupported vault schema version: ${String(obj.schema_version)}`)
  }
  const now = new Date().toISOString()
  const settingsObj =
    obj.settings && typeof obj.settings === "object"
      ? (obj.settings as Record<string, unknown>)
      : {}
  const autoLock =
    typeof settingsObj.auto_lock_minutes === "number" &&
    Number.isFinite(settingsObj.auto_lock_minutes)
      ? Math.max(0, Math.min(240, Math.round(settingsObj.auto_lock_minutes)))
      : DEFAULT_VAULT_PREFERENCES.auto_lock_minutes
  const clipClear =
    typeof settingsObj.clipboard_clear_seconds === "number" &&
    Number.isFinite(settingsObj.clipboard_clear_seconds)
      ? Math.max(0, Math.min(300, Math.round(settingsObj.clipboard_clear_seconds)))
      : DEFAULT_VAULT_PREFERENCES.clipboard_clear_seconds

  return {
    schema_version: 1,
    vault_id: asString(obj.vault_id) || crypto.randomUUID(),
    created_at: asString(obj.created_at, now),
    updated_at: asString(obj.updated_at, now),
    settings: {
      auto_lock_minutes: autoLock,
      clipboard_clear_seconds: clipClear,
    },
    credentials: Array.isArray(obj.credentials)
      ? obj.credentials.map(parseCredential)
      : [],
    totps: Array.isArray(obj.totps) ? obj.totps.map(parseTotp) : [],
  }
}
