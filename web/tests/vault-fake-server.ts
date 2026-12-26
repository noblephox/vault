import { vi } from "vitest"

import { ApiError } from "@/lib/api"
import * as cipher from "@/lib/crypto/cipher"
import { toBase64Url } from "@/lib/crypto/encoding"
import type { KdfParams } from "@/lib/crypto/kdf"
import {
  type CredentialEntry,
  type TotpEntry,
  type VaultPayload,
  createEmptyVaultPayload,
} from "@/lib/crypto/vault-schema"
import {
  type RevisionSummary,
  type VaultStatusResponse,
  vaultApi,
} from "@/lib/vault-api"

const KDF: KdfParams = {
  algorithm: "argon2id",
  memory_kib: 65_536,
  iterations: 8,
  parallelism: 1,
}
const AT = "2026-12-20T00:00:00Z"
const bytes32 = (fill: number) => toBase64Url(new Uint8Array(32).fill(fill))

export function credential(
  id: string,
  over: Partial<CredentialEntry> = {}
): CredentialEntry {
  return {
    id,
    title: id,
    username: "alice",
    password: `pw-${id}`,
    url: "",
    notes: "",
    tags: [],
    favorite: false,
    created_at: AT,
    updated_at: AT,
    ...over,
  }
}

export function totp(id: string, over: Partial<TotpEntry> = {}): TotpEntry {
  return {
    id,
    issuer: id,
    account: "me@example.com",
    secret: "JBSWY3DPEHPK3PXP",
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    notes: "",
    tags: [],
    favorite: false,
    created_at: AT,
    updated_at: AT,
    ...over,
  }
}

/** What a request meets on its way; each is used once. */
export type Fault =
  /** The server does it, its answer never arrives. */
  | "answer-lost"
  /** It never arrives at the server. */
  | "request-lost"
  /** The sign-in in front of Vault answers with its page. */
  | "sign-in" | "refused"
  /** The server has no room for it. */
  | "disk-full"
  /** Done, the answer lost, and the browser sent it again by itself. */
  | "resent"
  /** The same, and then the server is out of reach, or the sign-in ended. */
  | "resent-down" | "resent-signed-out"

export const lost = () =>
  new ApiError(0, "No connection to the server.", undefined, true)
const signIn = () => new ApiError(401, "401 Unauthorized")

/**
 * A Vault server in memory behind `vaultApi`, with cryptography that only
 * wraps: an "encrypted" blob is JSON with a number that makes each one
 * different, as the random IV does.
 */
export function fakeServer(start: Partial<VaultPayload> = {}) {
  let nonce = 0
  let seeds = 0x40
  const seal = (payload: VaultPayload) =>
    JSON.stringify({ n: (nonce += 1), payload })
  const open = (blob: string) =>
    (JSON.parse(blob) as { payload: VaultPayload }).payload
  const proofOf = (passphrase: string, salt: string, seed: string) =>
    `${passphrase}|${salt}|${seed}`

  const server = {
    initialized: true,
    version: 3,
    salt: bytes32(0x11),
    seed: bytes32(0x22),
    proof: "",
    blob: seal({ ...createEmptyVaultPayload(AT), ...start }),
    down: false,
    signedOut: false,
    faults: [] as Fault[],
    calls: [] as string[],
    /** Wrong proofs, which the real server counts towards a longer wait. */
    wrong: 0,
    /** Set to a list, it keeps the version before each save. */
    revisions: null as null | (RevisionSummary & { blob: string })[],
    get payload() {
      return open(server.blob)
    },
    /** Another browser saves something. */
    elsewhere(change: (payload: VaultPayload) => Partial<VaultPayload>) {
      const now = open(server.blob)
      keep()
      server.blob = seal({ ...now, ...change(now) })
      server.version += 1
    },
    /** Another browser changes the passphrase. */
    rekeyElsewhere(passphrase = "other passphrase") {
      server.salt = bytes32((seeds += 1))
      server.seed = bytes32((seeds += 1))
      server.proof = proofOf(passphrase, server.salt, server.seed)
      server.version += 1
    },
    /** Somebody restores a backup of the server: an older blob, a new version. */
    restore(blob: string) {
      server.blob = blob
      server.version += 1
    },
    status(): VaultStatusResponse {
      if (!server.initialized) return { initialized: false }
      return {
        initialized: true,
        version: server.version,
        kdf_salt: server.salt,
        kdf_params: KDF,
        gate_seed: server.seed,
        blob_bytes: server.blob.length,
        revisions_count: 0,
        created_at: AT,
        updated_at: AT,
      }
    },
  }
  server.proof = proofOf("master", server.salt, server.seed)

  async function reach<T>(name: string, answer: () => T): Promise<T> {
    server.calls.push(name)
    if (server.down) throw lost()
    if (server.signedOut) throw signIn()
    const fault = name === "status" ? undefined : server.faults.shift()
    if (fault === "request-lost") throw lost()
    if (fault === "sign-in") throw signIn()
    if (fault === "refused") throw new ApiError(401, "Sign in required")
    if (fault === "disk-full")
      throw new ApiError(
        507,
        "The server's disk is full. The change was not saved. Free some space on the server, then try again."
      )
    const result = answer()
    if (fault === "answer-lost") throw lost()
    if (fault === "resent-signed-out") {
      server.signedOut = true
      throw signIn()
    }
    if (fault === "resent" || fault === "resent-down") {
      server.down = fault === "resent-down"
      return answer()
    }
    return result
  }
  const check = (proof: string) => {
    if (!server.initialized)
      throw new ApiError(404, "Vault is not initialized yet.")
    if (proof !== server.proof) {
      server.wrong += 1
      throw new ApiError(401, "Vault gate verification failed.")
    }
    server.wrong = 0
  }
  /** Keeps the version that is about to be replaced. */
  const keep = () =>
    server.revisions?.unshift({
      id: server.version,
      version: server.version,
      blob_bytes: server.blob.length,
      created_at: AT,
      blob: server.blob,
    })
  const expect = (version: number) => {
    if (version !== server.version)
      throw new ApiError(409, "Vault version conflict.")
  }
  const stored = () => ({
    version: server.version,
    updated_at: AT,
    blob_bytes: server.blob.length,
    revisions: (server.revisions ?? []).map(
      ({ id, version, blob_bytes, created_at }) => ({
        id,
        version,
        blob_bytes,
        created_at,
      })
    ),
  })

  vi.spyOn(vaultApi, "status").mockImplementation(() =>
    reach("status", server.status)
  )
  vi.spyOn(vaultApi, "challenge").mockImplementation(async () => ({
    gate_seed: bytes32((seeds += 1)),
    expires_at: AT,
  }))
  vi.spyOn(vaultApi, "initVault").mockImplementation((sent) =>
    reach("init", () => {
      if (server.initialized)
        throw new ApiError(409, "Vault is already initialized.")
      server.initialized = true
      server.version = 1
      server.salt = sent.kdf_salt
      server.seed = sent.gate_seed
      server.proof = sent.gate_proof
      server.blob = sent.encrypted_blob
      return { ...stored(), created_at: AT }
    })
  )
  vi.spyOn(vaultApi, "unlock").mockImplementation((proof) =>
    reach("unlock", () => {
      check(proof)
      return {
        ...stored(),
        kdf_salt: server.salt,
        kdf_params: KDF,
        gate_seed: server.seed,
        encrypted_blob: server.blob,
        created_at: AT,
      }
    })
  )
  vi.spyOn(vaultApi, "update").mockImplementation((sent) =>
    reach("update", () => {
      check(sent.gate_proof)
      expect(sent.expected_version)
      keep()
      server.version += 1
      server.blob = sent.encrypted_blob
      return stored()
    })
  )
  vi.spyOn(vaultApi, "rekey").mockImplementation((sent) =>
    reach("rekey", () => {
      check(sent.current_gate_proof)
      expect(sent.expected_version)
      server.version += 1
      server.salt = sent.new_kdf_salt
      server.seed = sent.new_gate_seed
      server.proof = sent.new_gate_proof
      server.blob = sent.new_encrypted_blob
      return { ...stored(), gate_seed: server.seed }
    })
  )
  vi.spyOn(vaultApi, "fetchRevision").mockImplementation((id, proof) =>
    reach("revision", () => {
      check(proof)
      const rev = server.revisions?.find((one) => one.id === id)
      if (!rev) throw new ApiError(404, "Revision not found.")
      return { ...rev, encrypted_blob: rev.blob }
    })
  )
  vi.spyOn(vaultApi, "reset").mockImplementation((proof) =>
    reach("reset", () => {
      check(proof)
      server.initialized = false
      return { reset: true }
    })
  )

  vi.spyOn(cipher, "generateSaltB64").mockImplementation(() =>
    bytes32((seeds += 1))
  )
  vi.spyOn(cipher, "deriveVaultKeys").mockImplementation(
    async (passphrase, salt) => ({
      encKey: {} as CryptoKey,
      gateKey: `${passphrase}|${salt}` as unknown as CryptoKey,
      durationMs: 1,
    })
  )
  vi.spyOn(cipher, "computeGateProof").mockImplementation(
    async (key, seed) => `${String(key)}|${seed}`
  )
  vi.spyOn(cipher, "encryptVaultPayload").mockImplementation(
    async (_key, _salt, payload) => seal(payload)
  )
  vi.spyOn(cipher, "decryptVaultPayload").mockImplementation(
    async (_key, _salt, blob) => open(blob)
  )
  return server
}
