import { describe, expect, it, vi } from "vitest"

import { ApiError } from "@/lib/api"
import {
  computeGateProof,
  decryptVaultPayload,
  deriveVaultKeys,
  encryptVaultPayload,
  generateSaltB64,
  isWrongKey,
} from "@/lib/crypto/cipher"
import * as cipher from "@/lib/crypto/cipher"
import * as forms from "@/lib/crypto/passphrase-forms"
import { tryBothForms } from "@/lib/crypto/passphrase-forms"
import type { KdfParams } from "@/lib/crypto/kdf"
import { createEmptyVaultPayload } from "@/lib/crypto/vault-schema"

import before from "./fixtures/vaults-before-joined-letters.json"

const SEPARATE = "Cafe\u0301 de la cre\u0300me"
const JOINED = "Caf\u00e9 de la cr\u00e8me"
const SEED = "IiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiI"
const FAST: KdfParams = {
  algorithm: "argon2id",
  memory_kib: 32_768,
  iterations: 2,
  parallelism: 1,
}

/** Open a backup file the way the import does. */
const openBackup = (
  { deriveVaultKeys, decryptVaultPayload }: typeof cipher,
  { tryBothForms }: typeof forms,
  typed: string,
  salt: string,
  blob: string
) =>
  tryBothForms(
    salt,
    typed,
    async () => {
      const { encKey } = await deriveVaultKeys(typed, salt, FAST)
      return decryptVaultPayload(encKey, salt, blob, FAST)
    },
    isWrongKey
  )

/** A server that knows one proof and lets nobody in while it waits. */
function server(proof: string) {
  const s = { tries: 0, waiting: false, waitAfter: Infinity }
  const unlock = (salt: string, typed: string) =>
    tryBothForms(
      salt,
      typed,
      async () => {
        const { gateKey } = await deriveVaultKeys(typed, salt, FAST)
        if (s.waiting) throw new ApiError(429, "wait")
        s.tries++
        if ((await computeGateProof(gateKey, SEED)) === proof) return "open"
        if (s.tries >= s.waitAfter) s.waiting = true
        throw new ApiError(401, "Incorrect passphrase")
      },
      (e) => e instanceof ApiError && e.status === 401
    )
  return { s, unlock }
}

describe("one passphrase, two ways to write an accent", () => {
  it("opens a new vault with either form", async () => {
    for (const made of [SEPARATE, JOINED]) {
      const salt = generateSaltB64()
      const { encKey, gateKey } = await deriveVaultKeys(made, salt, FAST)
      const blob = await encryptVaultPayload(
        encKey,
        salt,
        createEmptyVaultPayload(),
        FAST
      )
      const proof = await computeGateProof(gateKey, SEED)
      // Another tab: nothing is known about the salt there.
      vi.resetModules()
      const fresh = await import("@/lib/crypto/cipher")
      const freshForms = await import("@/lib/crypto/passphrase-forms")
      for (const typed of [SEPARATE, JOINED]) {
        const { unlock } = server(proof)
        await expect(unlock(salt, typed)).resolves.toBe("open")
        await expect(
          openBackup(fresh, freshForms, typed, salt, blob)
        ).resolves.toMatchObject({ schema_version: 1 })
      }
      await expect(
        openBackup(fresh, freshForms, "Cafe de la creme", salt, blob)
      ).rejects.toThrow(/decryption failed/)
    }
  })

  it("opens vaults and backups made before, with what was typed then", async () => {
    for (const old of before) {
      const typed = old.typed === "separate" ? SEPARATE : JOINED
      const params = old.kdf_params as KdfParams
      const { s, unlock } = server(old.gate_proof)
      await expect(unlock(old.kdf_salt, typed)).resolves.toBe("open")
      // At the first try, as before: no wrong try is counted on the way.
      expect(s.tries).toBe(1)
      const { encKey } = await deriveVaultKeys(typed, old.kdf_salt, params)
      await expect(
        decryptVaultPayload(encKey, old.kdf_salt, old.encrypted_blob, params)
      ).resolves.toMatchObject({
        vault_id: expect.stringMatching(/^made-before/),
      })
      await expect(
        openBackup(cipher, forms, typed, old.kdf_salt, old.encrypted_blob)
      ).resolves.toBeTruthy()
    }
  })

  it("goes on with the other form after a wait, so nobody stays locked out", async () => {
    const salt = "Q0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0M"
    const { gateKey } = await deriveVaultKeys(JOINED, salt, FAST)
    const { s, unlock } = server(await computeGateProof(gateKey, SEED))
    s.waitAfter = 1
    await expect(unlock(salt, SEPARATE)).rejects.toMatchObject({ status: 429 })
    s.waiting = false
    await expect(unlock(salt, SEPARATE)).resolves.toBe("open")
    expect(s.tries).toBe(2)
  })

  it("asks once when the two forms are the same", async () => {
    const attempt = vi.fn().mockRejectedValue(new ApiError(401, "no"))
    await expect(
      tryBothForms("salt", "plain words", attempt, () => true)
    ).rejects.toThrow()
    expect(attempt).toHaveBeenCalledTimes(1)
  })
})
