import { describe, expect, it } from "vitest"

import {
  computeGateProof,
  decryptVaultPayload,
  deriveVaultKeys,
  encryptVaultPayload,
  generateSaltB64,
} from "@/lib/crypto/cipher"
import { fromBase64Url, toBase64Url } from "@/lib/crypto/encoding"
import { KDF_PRESETS, type KdfParams } from "@/lib/crypto/kdf"
import {
  assessPassphraseStrength,
  generatePassword,
} from "@/lib/crypto/password"
import {
  buildOtpAuthUri,
  decodeBase32,
  generateTotpCode,
  isValidBase32Secret,
  parseOtpAuthUri,
} from "@/lib/crypto/totp"
import { createEmptyVaultPayload } from "@/lib/crypto/vault-schema"

const FAST_TEST_KDF: KdfParams = {
  algorithm: "argon2id",
  memory_kib: 4096,
  iterations: 2,
  parallelism: 1,
}

describe("vault cryptography (Argon2id + HKDF + AES-256-GCM + gate proof)", () => {
  it("ships strong memory-hard KDF presets (>= 64 MiB)", () => {
    for (const preset of KDF_PRESETS) {
      expect(preset.params.algorithm).toBe("argon2id")
      expect(preset.params.memory_kib).toBeGreaterThanOrEqual(65_536)
      expect(preset.params.iterations).toBeGreaterThanOrEqual(4)
    }
  })

  it("encrypts, decrypts, and verifies deterministic server gate proofs", async () => {
    const salt = generateSaltB64()
    const seed = toBase64Url(new Uint8Array(32).fill(0x5a))
    const passphrase = "correct-horse-battery-99!"

    const keys1 = await deriveVaultKeys(passphrase, salt, FAST_TEST_KDF)
    const keys2 = await deriveVaultKeys(passphrase, salt, FAST_TEST_KDF)
    const wrongKeys = await deriveVaultKeys("wrong-passphrase-123", salt, FAST_TEST_KDF)

    const proof1 = await computeGateProof(keys1.gateKey, seed)
    const proof2 = await computeGateProof(keys2.gateKey, seed)
    const wrongProof = await computeGateProof(wrongKeys.gateKey, seed)

    expect(fromBase64Url(proof1).byteLength).toBe(32)
    expect(proof1).toBe(proof2)
    expect(wrongProof).not.toBe(proof1)

    const payload = createEmptyVaultPayload("2026-12-20T12:00:00Z")
    payload.credentials.push({
      id: "cred-1",
      title: "GitHub",
      username: "alice@example.com",
      password: "super-secret-password",
      url: "https://github.com",
      notes: "Recovery note",
      tags: ["work", "git"],
      favorite: true,
      created_at: "2026-12-20T12:00:00Z",
      updated_at: "2026-12-20T12:00:00Z",
    })
    payload.totps.push({
      id: "totp-1",
      issuer: "GitHub",
      account: "alice@example.com",
      secret: "JBSWY3DPEHPK3PXP",
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      notes: "",
      tags: ["work"],
      favorite: false,
      created_at: "2026-12-20T12:00:00Z",
      updated_at: "2026-12-20T12:00:00Z",
    })

    const blob1 = await encryptVaultPayload(keys1.encKey, salt, payload)
    const blob2 = await encryptVaultPayload(keys1.encKey, salt, payload)
    // Fresh random 96-bit IV every save
    expect(blob1).not.toBe(blob2)

    const decrypted = await decryptVaultPayload(keys2.encKey, salt, blob1)
    expect(decrypted).toEqual(payload)

    // Wrong key fails authentication
    await expect(
      decryptVaultPayload(wrongKeys.encKey, salt, blob1)
    ).rejects.toThrow(/decryption failed/i)

    // Tampered ciphertext fails AES-GCM tag check
    const raw = fromBase64Url(blob1)
    raw[raw.length - 1] ^= 0xff
    const tampered = toBase64Url(raw)
    await expect(
      decryptVaultPayload(keys2.encKey, salt, tampered)
    ).rejects.toThrow(/decryption failed/i)
  })
})

describe("TOTP (RFC 6238 vectors + Base32 + otpauth URI)", () => {
  // RFC 6238 Appendix B test secrets encoded in Base32:
  // "12345678901234567890" (20 bytes)
  const SHA1_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
  // "12345678901234567890123456789012" (32 bytes)
  const SHA256_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA"

  it("matches official RFC 6238 SHA-1 and SHA-256 8-digit test vectors", async () => {
    const r1 = await generateTotpCode(
      { secret: SHA1_SECRET, algorithm: "SHA1", digits: 8, period: 30 },
      59 * 1000
    )
    expect(r1.code).toBe("94287082")
    expect(r1.remainingSec).toBe(1)

    const r2 = await generateTotpCode(
      { secret: SHA1_SECRET, algorithm: "SHA1", digits: 8, period: 30 },
      1111111109 * 1000
    )
    expect(r2.code).toBe("07081804")

    const r3 = await generateTotpCode(
      { secret: SHA256_SECRET, algorithm: "SHA256", digits: 8, period: 30 },
      1234567890 * 1000
    )
    expect(r3.code).toBe("91819424")
  })

  it("parses and builds otpauth://totp URIs and validates Base32", () => {
    const uri =
      "otpauth://totp/Cloudflare:ops%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Cloudflare&algorithm=SHA256&digits=6&period=30"
    const parsed = parseOtpAuthUri(uri)
    expect(parsed).toEqual({
      issuer: "Cloudflare",
      account: "ops@example.com",
      secret: "JBSWY3DPEHPK3PXP",
      algorithm: "SHA256",
      digits: 6,
      period: 30,
    })

    const rebuilt = buildOtpAuthUri(parsed)
    expect(parseOtpAuthUri(rebuilt)).toEqual(parsed)

    expect(isValidBase32Secret("JBSW Y3DP EHPK 3PXP")).toBe(true)
    expect(isValidBase32Secret("NOT-VALID-0189!")).toBe(false)
    expect(() => decodeBase32("INVALID01")).toThrow(/Invalid Base32/)
  })
})

describe("password generator & passphrase strength", () => {
  it("generates passwords meeting requested length and character classes", () => {
    const pwd = generatePassword({
      length: 24,
      uppercase: true,
      lowercase: true,
      digits: true,
      symbols: true,
      excludeAmbiguous: true,
    })
    expect(pwd).toHaveLength(24)
    expect(pwd).toMatch(/[A-Z]/)
    expect(pwd).toMatch(/[a-z]/)
    expect(pwd).toMatch(/[0-9]/)
    expect(pwd).not.toMatch(/[Il1O0]/)
  })

  it("assesses passphrase strength across weak to very strong inputs", () => {
    expect(assessPassphraseStrength("").score).toBe(0)
    expect(assessPassphraseStrength("abc123").score).toBe(1)
    expect(assessPassphraseStrength("K9#mP2!vQ8xZ").score).toBeGreaterThanOrEqual(3)
    expect(
      assessPassphraseStrength("amber-cobalt-94!velvet-quartz")
    ).toMatchObject({ score: 4, tone: "ok" })
  })
})
