import { fromBase64Url } from "@/lib/crypto/encoding"
import {
  type KdfParams,
  validateKdfParams,
  validateSaltBytes,
} from "@/lib/crypto/kdf-params"
import { VaultClientError } from "@/lib/vault-answers"

const FORMAT = "noblephox-vault-backup-v"
/** How the other kind of backup begins, the one `vault-server --backup` makes. */
const SERVER_BACKUP = "SQLite format 3\0"
/** The shortest thing AES-GCM makes: its random start and its tag. */
const MIN_BLOB_BYTES = 12 + 16

export type VaultBackupFile = {
  version: number | null
  exportedAt: string | null
  salt: string
  params: KdfParams
  blob: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value)

/** A backup of the server is a good one, only not for here. */
export function refuseServerBackup(text: string): void {
  if (text.startsWith(SERVER_BACKUP))
    throw new VaultClientError(
      "This is a backup of the whole server. It is restored on the server, not here. The README of Vault says how, under Backup and Restore."
    )
}

/**
 * What a backup file holds, or why it is none. Only a look from outside:
 * whether what is encrypted in it is whole shows when it is opened.
 */
export function readBackup(text: string): VaultBackupFile {
  const damaged = () =>
    new VaultClientError(
      "This backup is damaged or cut off. Try another copy."
    )
  refuseServerBackup(text)
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    if (text.includes(FORMAT)) throw damaged()
  }
  if (
    !isRecord(file) ||
    typeof file.format !== "string" ||
    !file.format.startsWith(FORMAT)
  ) {
    throw new VaultClientError("This is not a Vault backup.")
  }
  if (file.format !== `${FORMAT}1`) {
    throw new VaultClientError(
      "This backup is from a newer version of Vault. Update Vault, then try again."
    )
  }
  try {
    const { kdf_salt: salt, encrypted_blob: blob } = file
    if (typeof salt !== "string" || typeof blob !== "string") throw damaged()
    validateSaltBytes(fromBase64Url(salt))
    if (fromBase64Url(blob).byteLength < MIN_BLOB_BYTES) throw damaged()
    return {
      version: typeof file.version === "number" ? file.version : null,
      exportedAt:
        typeof file.exported_at === "string" ? file.exported_at : null,
      salt,
      params: validateKdfParams(file.kdf_params),
      blob,
    }
  } catch {
    throw damaged()
  }
}
