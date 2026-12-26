import {
  type TotpAlgorithm,
  type TotpDigits,
  isValidBase32Secret,
  normalizeBase32Secret,
} from "@/lib/crypto/totp"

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

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v)
}

function asString(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of v) {
    if (typeof item !== "string") continue
    const trimmed = item.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

function parsePreferences(raw: unknown): VaultPreferences {
  if (raw === undefined) {
    return { ...DEFAULT_VAULT_PREFERENCES }
  }
  if (!isPlainObject(raw)) {
    throw new Error("Invalid settings object in vault payload.")
  }
  const autoLock =
    typeof raw.auto_lock_minutes === "number" &&
    Number.isFinite(raw.auto_lock_minutes)
      ? Math.max(0, Math.min(240, Math.round(raw.auto_lock_minutes)))
      : DEFAULT_VAULT_PREFERENCES.auto_lock_minutes
  const clipClear =
    typeof raw.clipboard_clear_seconds === "number" &&
    Number.isFinite(raw.clipboard_clear_seconds)
      ? Math.max(0, Math.min(300, Math.round(raw.clipboard_clear_seconds)))
      : DEFAULT_VAULT_PREFERENCES.clipboard_clear_seconds
  return {
    auto_lock_minutes: autoLock,
    clipboard_clear_seconds: clipClear,
  }
}

function parseCredential(
  raw: unknown,
  uniqueId: (candidate: string) => string
): CredentialEntry {
  if (!isPlainObject(raw)) {
    throw new Error("Invalid credential record in vault payload.")
  }
  const now = new Date().toISOString()
  return {
    id: uniqueId(asString(raw.id)),
    title: asString(raw.title, "Untitled"),
    username: asString(raw.username),
    password: asString(raw.password),
    url: asString(raw.url),
    notes: asString(raw.notes),
    tags: asStringArray(raw.tags),
    favorite: Boolean(raw.favorite),
    created_at: asString(raw.created_at, now),
    updated_at: asString(raw.updated_at, now),
  }
}

function parseTotp(
  raw: unknown,
  uniqueId: (candidate: string) => string
): TotpEntry {
  if (!isPlainObject(raw)) {
    throw new Error("Invalid TOTP record in vault payload.")
  }
  const now = new Date().toISOString()
  const secret = normalizeBase32Secret(asString(raw.secret))
  if (!isValidBase32Secret(secret)) {
    throw new Error("Invalid Base32 TOTP secret in vault payload.")
  }
  const algRaw = asString(raw.algorithm, "SHA1").toUpperCase()
  const algorithm: TotpAlgorithm =
    algRaw === "SHA256" || algRaw === "SHA512" ? algRaw : "SHA1"
  const digits: TotpDigits = raw.digits === 8 ? 8 : 6
  const periodNum = typeof raw.period === "number" ? raw.period : 30
  const period =
    Number.isFinite(periodNum) && periodNum >= 15 && periodNum <= 120
      ? Math.round(periodNum)
      : 30

  return {
    id: uniqueId(asString(raw.id)),
    issuer: asString(raw.issuer, "Authenticator"),
    account: asString(raw.account),
    secret,
    algorithm,
    digits,
    period,
    notes: asString(raw.notes),
    tags: asStringArray(raw.tags),
    favorite: Boolean(raw.favorite),
    created_at: asString(raw.created_at, now),
    updated_at: asString(raw.updated_at, now),
  }
}

/** Written by a Vault that is newer than this one. */
export class NewerVaultError extends Error {}

export function parseVaultPayload(raw: unknown): VaultPayload {
  if (!isPlainObject(raw)) {
    throw new Error("Decrypted vault payload is not a plain object.")
  }
  if (typeof raw.schema_version === "number" && raw.schema_version > 1) {
    throw new NewerVaultError(
      `Newer vault schema version: ${raw.schema_version}`
    )
  }
  if (raw.schema_version !== 1) {
    throw new Error(
      `Unsupported vault schema version: ${String(raw.schema_version)}`
    )
  }
  if (!Array.isArray(raw.credentials)) {
    throw new Error("Vault payload is missing a valid credentials array.")
  }
  if (!Array.isArray(raw.totps)) {
    throw new Error("Vault payload is missing a valid totps array.")
  }

  const now = new Date().toISOString()
  const settings = parsePreferences(raw.settings)
  const seenIds = new Set<string>()
  const uniqueId = (candidate: string): string => {
    let id = candidate.trim()
    while (!id || seenIds.has(id)) {
      id = crypto.randomUUID()
    }
    seenIds.add(id)
    return id
  }

  return {
    schema_version: 1,
    vault_id: asString(raw.vault_id) || crypto.randomUUID(),
    created_at: asString(raw.created_at, now),
    updated_at: asString(raw.updated_at, now),
    settings,
    credentials: raw.credentials.map((item) => parseCredential(item, uniqueId)),
    totps: raw.totps.map((item) => parseTotp(item, uniqueId)),
  }
}
