import {
  fromBase64Url,
  randomBytes,
  toBase64Url,
  utf8Bytes,
  wipeBytes,
} from "@/lib/crypto/encoding"
import {
  type KdfParams,
  deriveMasterKey,
} from "@/lib/crypto/kdf"
import {
  joinLettersFor,
  passphraseFor,
} from "@/lib/crypto/passphrase-forms"
import {
  type VaultPayload,
  parseVaultPayload,
} from "@/lib/crypto/vault-schema"

const HKDF_ENC_INFO = "noblephox-vault:enc:v1"
const HKDF_GATE_INFO = "noblephox-vault:gate:v1"
const AAD_V1_PREFIX = "vault:v1:"
const AAD_V2_PREFIX = "vault:v2:"
const GCM_IV_BYTES = 12

export function aadV1(kdfSaltB64: string): Uint8Array<ArrayBuffer> {
  return utf8Bytes(`${AAD_V1_PREFIX}${kdfSaltB64}`)
}

export function aadV2(
  kdfSaltB64: string,
  params: KdfParams
): Uint8Array<ArrayBuffer> {
  return utf8Bytes(
    `${AAD_V2_PREFIX}${kdfSaltB64}:${params.algorithm}:${params.memory_kib}:${params.iterations}:${params.parallelism}`
  )
}

export type DerivedVaultKeys = {
  encKey: CryptoKey
  gateKey: CryptoKey
  durationMs: number
}

/**
 * Derive non-extractable AES-256-GCM encryption key and HMAC-SHA256 server gate
 * proof key from a passphrase using Argon2id + HKDF-SHA256 domain separation.
 */
export async function deriveVaultKeys(
  passphrase: string,
  kdfSaltB64: string,
  kdfParams: KdfParams,
  options?: { allowTestParams?: boolean }
): Promise<DerivedVaultKeys> {
  const { masterKey, durationMs } = await deriveMasterKey(
    passphraseFor(kdfSaltB64, passphrase),
    kdfSaltB64,
    kdfParams,
    options
  )
  const saltBytes = fromBase64Url(kdfSaltB64)

  try {
    const hkdfBase = await crypto.subtle.importKey(
      "raw",
      masterKey,
      "HKDF",
      false,
      ["deriveKey"]
    )

    const [encKey, gateKey] = await Promise.all([
      crypto.subtle.deriveKey(
        {
          name: "HKDF",
          hash: "SHA-256",
          salt: saltBytes,
          info: utf8Bytes(HKDF_ENC_INFO),
        },
        hkdfBase,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
      ),
      crypto.subtle.deriveKey(
        {
          name: "HKDF",
          hash: "SHA-256",
          salt: saltBytes,
          info: utf8Bytes(HKDF_GATE_INFO),
        },
        hkdfBase,
        { name: "HMAC", hash: "SHA-256", length: 256 },
        false,
        ["sign"]
      ),
    ])

    return { encKey, gateKey, durationMs }
  } finally {
    wipeBytes(masterKey)
  }
}

/**
 * Compute deterministic 32-byte server gate proof over the server-issued random
 * seed using the HKDF-separated gate key. Never exposes the encryption key.
 */
export async function computeGateProof(
  gateKey: CryptoKey,
  gateSeed: string
): Promise<string> {
  const sig = await crypto.subtle.sign("HMAC", gateKey, utf8Bytes(gateSeed))
  return toBase64Url(new Uint8Array(sig))
}

/**
 * Encrypt a VaultPayload with AES-256-GCM and a fresh 96-bit random IV.
 * Output format: base64url(iv[12] || ciphertext || authTag[16]).
 * When `kdfParams` is supplied, binds KDF parameters via canonical v2 AAD.
 */
export async function encryptVaultPayload(
  encKey: CryptoKey,
  kdfSaltB64: string,
  payload: VaultPayload,
  kdfParams?: KdfParams
): Promise<string> {
  const iv = randomBytes(GCM_IV_BYTES)
  const plaintext = utf8Bytes(JSON.stringify(payload))
  const aad = kdfParams ? aadV2(kdfSaltB64, kdfParams) : aadV1(kdfSaltB64)

  try {
    const cipherBuf = await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv,
        additionalData: aad,
        tagLength: 128,
      },
      encKey,
      plaintext
    )
    const cipherBytes = new Uint8Array(cipherBuf)
    const combined = new Uint8Array(iv.byteLength + cipherBytes.byteLength)
    combined.set(iv, 0)
    combined.set(cipherBytes, iv.byteLength)
    return toBase64Url(combined)
  } finally {
    wipeBytes(plaintext)
  }
}

/**
 * Decrypt and authenticate an encrypted vault blob into a validated VaultPayload.
 * When `kdfParams` is provided, tries canonical v2 AAD first and falls back to
 * legacy v1 AAD so older blobs and backups remain readable.
 */
export async function decryptVaultPayload(
  encKey: CryptoKey,
  kdfSaltB64: string,
  encryptedBlobB64: string,
  kdfParams?: KdfParams
): Promise<VaultPayload> {
  const combined = fromBase64Url(encryptedBlobB64)
  if (combined.byteLength < GCM_IV_BYTES + 16) {
    throw new Error("Encrypted vault blob is truncated or corrupted.")
  }

  const iv = combined.slice(0, GCM_IV_BYTES)
  const ciphertext = combined.slice(GCM_IV_BYTES)

  const decryptWithAad = (additionalData: Uint8Array<ArrayBuffer>) =>
    crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv,
        additionalData,
        tagLength: 128,
      },
      encKey,
      ciphertext
    )

  let plainBuf: ArrayBuffer
  if (kdfParams) {
    try {
      plainBuf = await decryptWithAad(aadV2(kdfSaltB64, kdfParams))
    } catch {
      try {
        plainBuf = await decryptWithAad(aadV1(kdfSaltB64))
      } catch {
        throw new Error(
          "Vault decryption failed: authentication tag mismatch or wrong key."
        )
      }
    }
  } else {
    try {
      plainBuf = await decryptWithAad(aadV1(kdfSaltB64))
    } catch {
      throw new Error(
        "Vault decryption failed: authentication tag mismatch or wrong key."
      )
    }
  }

  const plainBytes = new Uint8Array(plainBuf)
  try {
    const json = new TextDecoder().decode(plainBytes)
    const parsed: unknown = JSON.parse(json)
    return parseVaultPayload(parsed)
  } finally {
    wipeBytes(plainBytes)
  }
}

/** The key did not fit (the only sign of a wrong passphrase for a backup file). */
export function isWrongKey(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith("Vault decryption failed")
}

/** A salt for a new key: from here on its passphrase counts in the joined form. */
export function generateSaltB64(): string {
  const salt = toBase64Url(randomBytes(32))
  joinLettersFor(salt)
  return salt
}
