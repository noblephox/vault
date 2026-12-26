import { afterEach, describe, expect, it, vi } from "vitest"

import {
  computeGateProof,
  decryptVaultPayload,
  deriveVaultKeys,
  encryptVaultPayload,
  generateSaltB64,
} from "@/lib/crypto/cipher"
import { fromBase64Url, toBase64Url } from "@/lib/crypto/encoding"
import {
  KDF_LIMITS,
  KDF_PRESETS,
  type KdfParams,
  deriveMasterKey,
  validateKdfParams,
  validateSaltBytes,
} from "@/lib/crypto/kdf"
import {
  assessPassphraseStrength,
  generatePassword,
} from "@/lib/crypto/password"
import {
  buildOtpAuthUri,
  decodeBase32,
  generateTotpCode,
  isValidBase32Secret,
  normalizeBase32Secret,
  parseOtpAuthUri,
} from "@/lib/crypto/totp"
import {
  createEmptyVaultPayload,
  parseVaultPayload,
} from "@/lib/crypto/vault-schema"
import { clearTotpCache } from "@/lib/use-totp-codes"
import { createVaultApi } from "@/lib/vault-api"
import { VaultClientError, validateGateSeed } from "@/lib/vault-store"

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
      expect(validateKdfParams(preset.params)).toEqual(preset.params)
    }
  })

  it("enforces KDF parameter and salt bounds (S1-01)", () => {
    expect(
      validateKdfParams({
        algorithm: "argon2id",
        memory_kib: KDF_LIMITS.memoryKiBMin,
        iterations: KDF_LIMITS.iterationsMin,
        parallelism: KDF_LIMITS.parallelismMin,
      })
    ).toEqual({
      algorithm: "argon2id",
      memory_kib: KDF_LIMITS.memoryKiBMin,
      iterations: KDF_LIMITS.iterationsMin,
      parallelism: KDF_LIMITS.parallelismMin,
    })

    // Reject below minimum, above maximum, non-integers, NaN, arrays, wrong algo
    for (const bad of [
      null,
      [],
      { algorithm: "pbkdf2", memory_kib: 65_536, iterations: 4, parallelism: 1 },
      { algorithm: "argon2id", memory_kib: 4096, iterations: 4, parallelism: 1 },
      { algorithm: "argon2id", memory_kib: 1_048_576, iterations: 4, parallelism: 1 },
      { algorithm: "argon2id", memory_kib: 65_536.5, iterations: 4, parallelism: 1 },
      { algorithm: "argon2id", memory_kib: 65_536, iterations: 1, parallelism: 1 },
      { algorithm: "argon2id", memory_kib: 65_536, iterations: 64, parallelism: 1 },
      { algorithm: "argon2id", memory_kib: 65_536, iterations: 4, parallelism: 0 },
      { algorithm: "argon2id", memory_kib: 65_536, iterations: 4, parallelism: 8 },
      { algorithm: "argon2id", memory_kib: Number.NaN, iterations: 4, parallelism: 1 },
    ]) {
      expect(() => validateKdfParams(bad)).toThrow()
    }

    // allowTestParams permits fast unit-test memory/iterations while preserving upper bounds
    expect(validateKdfParams(FAST_TEST_KDF, { allowTestParams: true })).toEqual(
      FAST_TEST_KDF
    )
    expect(() =>
      validateKdfParams(
        { ...FAST_TEST_KDF, memory_kib: KDF_LIMITS.memoryKiBMax + 1 },
        { allowTestParams: true }
      )
    ).toThrow()

    expect(() => validateSaltBytes(new Uint8Array(15))).toThrow()
    expect(() => validateSaltBytes(new Uint8Array(65))).toThrow()
    expect(() => validateSaltBytes(new Uint8Array(32))).not.toThrow()
  })

  it("enforces strict canonical base64url decoding (S1-12)", () => {
    const sample = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255])
    const encoded = toBase64Url(sample)
    expect(fromBase64Url(encoded)).toEqual(sample)

    for (const bad of [
      "",
      "   ",
      `${encoded}=`,
      "abc+def",
      "abc/def",
      "abc def",
      "A", // length % 4 === 1
      "AB", // non-canonical trailing bits (0x01 in unused low 4 bits)
    ]) {
      expect(() => fromBase64Url(bad), bad).toThrow(/base64url/i)
    }
  })

  it("encrypts with v2 AAD, falls back to v1 AAD on decrypt, and verifies deterministic server gate proofs (S1-04)", async () => {
    const salt = generateSaltB64()
    const seed = toBase64Url(new Uint8Array(32).fill(0x5a))
    const passphrase = "correct-horse-battery-99!"

    const keys1 = await deriveVaultKeys(passphrase, salt, FAST_TEST_KDF, {
      allowTestParams: true,
    })
    const keys2 = await deriveVaultKeys(passphrase, salt, FAST_TEST_KDF, {
      allowTestParams: true,
    })
    const wrongKeys = await deriveVaultKeys(
      "wrong-passphrase-123",
      salt,
      FAST_TEST_KDF,
      { allowTestParams: true }
    )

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

    // v2 AAD binds KDF params
    const blobV2a = await encryptVaultPayload(
      keys1.encKey,
      salt,
      payload,
      FAST_TEST_KDF
    )
    const blobV2b = await encryptVaultPayload(
      keys1.encKey,
      salt,
      payload,
      FAST_TEST_KDF
    )
    expect(blobV2a).not.toBe(blobV2b)

    const decryptedV2 = await decryptVaultPayload(
      keys2.encKey,
      salt,
      blobV2a,
      FAST_TEST_KDF
    )
    expect(decryptedV2).toEqual(payload)

    // Mismatched KDF params fail v2 AAD check (and v1 fallback also fails)
    await expect(
      decryptVaultPayload(keys2.encKey, salt, blobV2a, {
        ...FAST_TEST_KDF,
        iterations: FAST_TEST_KDF.iterations + 1,
      })
    ).rejects.toThrow(/decryption failed/i)

    // Legacy v1 blob remains readable when kdfParams is passed (v2 -> v1 fallback)
    const blobV1 = await encryptVaultPayload(keys1.encKey, salt, payload)
    const decryptedLegacy = await decryptVaultPayload(
      keys2.encKey,
      salt,
      blobV1,
      FAST_TEST_KDF
    )
    expect(decryptedLegacy).toEqual(payload)

    // Wrong key fails authentication
    await expect(
      decryptVaultPayload(wrongKeys.encKey, salt, blobV2a, FAST_TEST_KDF)
    ).rejects.toThrow(/decryption failed/i)

    // Tampered ciphertext fails AES-GCM tag check
    const raw = fromBase64Url(blobV2a)
    raw[raw.length - 1] ^= 0xff
    const tampered = toBase64Url(raw)
    await expect(
      decryptVaultPayload(keys2.encKey, salt, tampered, FAST_TEST_KDF)
    ).rejects.toThrow(/decryption failed/i)
  })
})

describe("TOTP (RFC 6238 vectors + Base32 + otpauth URI + cache)", () => {
  // RFC 6238 Appendix B test secrets encoded in Base32:
  // "12345678901234567890" (20 bytes)
  const SHA1_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
  // "12345678901234567890123456789012" (32 bytes)
  const SHA256_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA"
  // "1234567890123456789012345678901234567890123456789012345678901234" (64 bytes)
  const SHA512_SECRET =
    "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNA"

  it("matches official RFC 6238 SHA-1, SHA-256, and SHA-512 8-digit test vectors", async () => {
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

    const r4 = await generateTotpCode(
      { secret: SHA512_SECRET, algorithm: "SHA512", digits: 8, period: 30 },
      59 * 1000
    )
    expect(r4.code).toBe("90693936")

    const r5 = await generateTotpCode(
      { secret: SHA512_SECRET, algorithm: "SHA512", digits: 8, period: 30 },
      1234567890 * 1000
    )
    expect(r5.code).toBe("93441116")
  })

  it("parses and builds otpauth://totp URIs including %3A separators and single-account round-trips (S1-10, S4-04)", () => {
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

    // Percent-encoded colon (%3A and %3a) in label
    const pctUpper = parseOtpAuthUri(
      "otpauth://totp/Cloudflare%3Aops%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Cloudflare"
    )
    expect(pctUpper.issuer).toBe("Cloudflare")
    expect(pctUpper.account).toBe("ops@example.com")

    const pctLower = parseOtpAuthUri(
      "otpauth://totp/GitHub%3aalice?secret=JBSWY3DPEHPK3PXP"
    )
    expect(pctLower.issuer).toBe("GitHub")
    expect(pctLower.account).toBe("alice")

    // Single-account export -> import round-trip (empty account)
    const singleAccount = {
      issuer: "Cloudflare",
      account: "",
      secret: "JBSWY3DPEHPK3PXP",
      algorithm: "SHA1" as const,
      digits: 6 as const,
      period: 30,
    }
    const singleUri = buildOtpAuthUri(singleAccount)
    expect(parseOtpAuthUri(singleUri)).toEqual(singleAccount)

    // Issuer containing a literal colon round-trips cleanly (prefers literal ':' over '%3A')
    const colonIssuer = {
      issuer: "AWS: Prod",
      account: "ops@example.com",
      secret: "JBSWY3DPEHPK3PXP",
      algorithm: "SHA1" as const,
      digits: 6 as const,
      period: 30,
    }
    const colonUri = buildOtpAuthUri(colonIssuer)
    expect(parseOtpAuthUri(colonUri)).toEqual(colonIssuer)

    const colonSingleAccount = {
      issuer: "AWS: Prod",
      account: "",
      secret: "JBSWY3DPEHPK3PXP",
      algorithm: "SHA1" as const,
      digits: 6 as const,
      period: 30,
    }
    expect(parseOtpAuthUri(buildOtpAuthUri(colonSingleAccount))).toEqual(
      colonSingleAccount
    )

    // Reject fractional period, extra URI components, control chars, oversized labels
    expect(() =>
      parseOtpAuthUri(
        "otpauth://totp/GitHub:alice?secret=JBSWY3DPEHPK3PXP&period=30.7"
      )
    ).toThrow(/period/i)
    expect(() =>
      parseOtpAuthUri(
        "otpauth://user:pass@totp/GitHub:alice?secret=JBSWY3DPEHPK3PXP"
      )
    ).toThrow(/URI components/i)
    expect(() =>
      parseOtpAuthUri(
        "otpauth://totp:8080/GitHub:alice?secret=JBSWY3DPEHPK3PXP"
      )
    ).toThrow(/URI components/i)
    expect(() =>
      parseOtpAuthUri(
        "otpauth://totp/GitHub:alice?secret=JBSWY3DPEHPK3PXP#frag"
      )
    ).toThrow(/URI components/i)
    expect(() =>
      parseOtpAuthUri(
        "otpauth://totp/GitHub:alice%0Abob?secret=JBSWY3DPEHPK3PXP"
      )
    ).toThrow(/control characters/i)
    expect(() =>
      parseOtpAuthUri(
        `otpauth://totp/${"A".repeat(257)}:alice?secret=JBSWY3DPEHPK3PXP`
      )
    ).toThrow(/256/)
  })

  it("refuses wrong letters and impossible lengths, and lets spare bits be (S1-10)", () => {
    expect(isValidBase32Secret("JBSW Y3DP EHPK 3PXP")).toBe(true)
    expect(isValidBase32Secret("NOT-VALID-0189!")).toBe(false)
    expect(() => decodeBase32("INVALID01")).toThrow(/Invalid Base32/)

    // Invalid unpadded lengths (1, 3, 6 mod 8)
    expect(() => decodeBase32("A")).toThrow(/Invalid Base32 length/)
    expect(() => decodeBase32("AAA")).toThrow(/Invalid Base32 length/)
    expect(() => decodeBase32("AAAAAA")).toThrow(/Invalid Base32 length/)

    // 2 letters = 10 bits: the last 2 are no part of the key, whatever they are.
    expect(decodeBase32("AE")).toEqual(new Uint8Array([0x01]))
    expect(decodeBase32("AF")).toEqual(new Uint8Array([0x01]))
  })

  it("takes a secret with odd spare bits and stores it with those bits at zero", async () => {
    const odd = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    const even = "ABCDEFGHIJKLMNOPQRSTUVWXYY"
    expect(isValidBase32Secret(odd)).toBe(true)
    // What is stored is the form that older builds open, too.
    expect(normalizeBase32Secret(odd)).toBe(even)
    expect(normalizeBase32Secret(even)).toBe(even)
    expect(parseOtpAuthUri(`otpauth://totp/A:b?secret=${odd}`).secret).toBe(even)
    expect(
      parseVaultPayload({
        schema_version: 1,
        credentials: [],
        totps: [{ issuer: "A", secret: odd }],
      }).totps[0].secret
    ).toBe(even)
    const code = (secret: string) =>
      generateTotpCode({ secret, algorithm: "SHA1", digits: 6, period: 30 }, 59_000)
    expect((await code(odd)).code).toBe((await code(even)).code)
    // Every possible length: 2, 4, 5, 7 and 0 letters over a multiple of 8.
    for (const size of [18, 20, 21, 23, 24]) {
      const seven = "7".repeat(size)
      const stored = normalizeBase32Secret(seven)
      expect(decodeBase32(stored)).toEqual(decodeBase32(seven))
      let bits = 0
      for (const c of stored)
        bits = (bits * 32 + "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c)) % 256
      expect(bits % 2 ** ((size * 5) % 8)).toBe(0)
    }
    expect(isValidBase32Secret("ABCDEFGH")).toBe(false)
  })

  it("exports clearTotpCache to purge cached TOTP values on lock (S1-03)", () => {
    expect(typeof clearTotpCache).toBe("function")
    expect(() => clearTotpCache()).not.toThrow()
  })
})

describe("vault schema validation (S1-08, S4-14)", () => {
  it("rejects non-objects, arrays, missing collections, and invalid TOTP secrets", () => {
    expect(() => parseVaultPayload(null)).toThrow(/plain object/i)
    expect(() => parseVaultPayload([])).toThrow(/plain object/i)
    expect(() =>
      parseVaultPayload({ schema_version: 1, totps: [] })
    ).toThrow(/credentials array/i)
    expect(() =>
      parseVaultPayload({ schema_version: 1, credentials: [] })
    ).toThrow(/totps array/i)
    expect(() =>
      parseVaultPayload({
        schema_version: 1,
        settings: [],
        credentials: [],
        totps: [],
      })
    ).toThrow(/settings/i)
    expect(() =>
      parseVaultPayload({
        schema_version: 1,
        credentials: [[]],
        totps: [],
      })
    ).toThrow(/credential/i)
    expect(() =>
      parseVaultPayload({
        schema_version: 1,
        credentials: [],
        totps: [[]],
      })
    ).toThrow(/TOTP record/i)
    expect(() =>
      parseVaultPayload({
        schema_version: 1,
        credentials: [],
        totps: [{ issuer: "Bad", secret: "NOT-BASE32-0189" }],
      })
    ).toThrow(/Base32/i)
  })

  it("deduplicates tags, normalizes TOTP secrets, and regenerates colliding entry IDs", () => {
    const parsed = parseVaultPayload({
      schema_version: 1,
      credentials: [
        { id: "dup-id", title: "One", tags: ["prod", "work", "prod", " "] },
        { id: "dup-id", title: "Two", tags: [] },
      ],
      totps: [
        {
          id: "dup-id",
          issuer: "GitHub",
          secret: "jbsw y3dp-ehpk 3pxp===",
          tags: ["2fa", "2fa"],
        },
      ],
    })
    expect(parsed.credentials[0].tags).toEqual(["prod", "work"])
    expect(parsed.totps[0].tags).toEqual(["2fa"])
    expect(parsed.totps[0].secret).toBe("JBSWY3DPEHPK3PXP")
    const ids = [
      parsed.credentials[0].id,
      parsed.credentials[1].id,
      parsed.totps[0].id,
    ]
    expect(new Set(ids).size).toBe(3)
  })
})

describe("password generator & passphrase strength (S1-11)", () => {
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

    // NaN length falls back to default length (20)
    const fallbackLen = generatePassword({
      length: Number.NaN,
      uppercase: true,
      lowercase: true,
      digits: true,
      symbols: false,
      excludeAmbiguous: false,
    })
    expect(fallbackLen).toHaveLength(20)

    // All toggles off + excludeAmbiguous still excludes ambiguous chars
    const noTogglePwd = generatePassword({
      length: 64,
      uppercase: false,
      lowercase: false,
      digits: false,
      symbols: false,
      excludeAmbiguous: true,
    })
    expect(noTogglePwd).toHaveLength(64)
    expect(noTogglePwd).not.toMatch(/[Il1O0]/)
  })

  it("assesses passphrase strength across weak to very strong inputs without overclaiming", () => {
    expect(assessPassphraseStrength("").score).toBe(0)
    expect(assessPassphraseStrength("abc123").score).toBe(1)
    expect(assessPassphraseStrength("K9#mP2!vQ8xZ").score).toBeGreaterThanOrEqual(
      3
    )
    const strong = assessPassphraseStrength("amber-cobalt-94!velvet-quartz")
    expect(strong).toMatchObject({ score: 4, tone: "ok" })
    expect(strong.hint).not.toMatch(/computationally infeasible/i)
    expect(strong.hint).toMatch(/do not use it anywhere else/i)
  })
})

describe("the strength label is honest", () => {
  const score = (text: string) => assessPassphraseStrength(text).score

  it.each([
    "password123",
    "Password123!",
    "PASSWORD2024",
    "P@ssw0rd2024!",
    "passwordpassword",
    "password12",
    "Summer2024",
    "iloveyou2024",
    "1234567890",
    "0987654321",
    "qwertyuiop",
    "1qaz2wsx3edc",
    "q1w2e3r4t5",
    "abcdefghijkl",
    "asdfasdfasdf",
    "letmein letmein",
    "20241226!!",
    "washington1990",
    "пароль12345",
    "correct horse battery staple",
    "CorrectHorseBatteryStaple1!",
    "may the force be with you",
    "to-be-or-not-to-be",
    "a".repeat(30),
    "ab".repeat(40),
  ])("calls %s Weak", (text) => {
    expect(assessPassphraseStrength(text).label).toBe("Weak")
  })

  it("calls random words and generated passwords Strong or better", () => {
    for (const words of [
      "horse lamp green chair",
      "tiger window lemon bridge",
      "battery correct staple horse",
      "batterycorrectstaplehorse",
      "velvet-anchor-pickle-thunder-maple",
    ])
      expect(score(words), words).toBeGreaterThanOrEqual(3)
    for (let i = 0; i < 200; i++) {
      const made = generatePassword({
        length: 16 + (i % 9),
        uppercase: true,
        lowercase: true,
        digits: true,
        symbols: i % 2 === 0,
        excludeAmbiguous: i % 3 === 0,
      })
      expect(score(made), made).toBeGreaterThanOrEqual(3)
    }
  })

  it("judges hundreds of passwords, and very long ones, at once", () => {
    const list = Array.from({ length: 300 }, () => generatePassword())
    list.push("x".repeat(20_000), "ab1!".repeat(5_000))
    const from = performance.now()
    list.forEach(score)
    // About a tenth of a second; the limit leaves room for a busy machine.
    expect(performance.now() - from).toBeLessThan(1500)
  })
})

describe("Iteration 2 crypto & API hardening", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("validates canonical 32-byte base64url gate seeds", () => {
    const valid = toBase64Url(new Uint8Array(32).fill(0xab))
    expect(validateGateSeed(valid)).toBe(valid)

    const shortSeed = toBase64Url(new Uint8Array(16).fill(0xab))
    const longSeed = toBase64Url(new Uint8Array(33).fill(0xab))
    for (const bad of [
      "",
      null,
      123,
      `${valid}=`,
      shortSeed,
      longSeed,
      "not+valid/base64",
    ]) {
      expect(() => validateGateSeed(bad)).toThrow(VaultClientError)
    }
  })

  it("handles worker onmessageerror and synchronous postMessage failures cleanly", async () => {
    const terminateA = vi.fn()
    class MessageErrorWorker {
      onmessage: ((e: MessageEvent) => void) | null = null
      onerror: ((e: ErrorEvent) => void) | null = null
      onmessageerror: ((e: MessageEvent) => void) | null = null
      terminate = terminateA
      postMessage() {
        queueMicrotask(() => {
          this.onmessageerror?.(new MessageEvent("messageerror"))
        })
      }
    }
    vi.stubGlobal("Worker", MessageErrorWorker)

    const salt = generateSaltB64()
    await expect(
      deriveMasterKey("passphrase-1234", salt, FAST_TEST_KDF, {
        allowTestParams: true,
      })
    ).rejects.toThrow(/message/i)
    expect(terminateA).toHaveBeenCalledTimes(1)

    const terminateB = vi.fn()
    class ThrowingPostWorker {
      onmessage: ((e: MessageEvent) => void) | null = null
      onerror: ((e: ErrorEvent) => void) | null = null
      onmessageerror: ((e: MessageEvent) => void) | null = null
      terminate = terminateB
      postMessage() {
        throw new Error("DataCloneError")
      }
    }
    vi.stubGlobal("Worker", ThrowingPostWorker)

    await expect(
      deriveMasterKey("passphrase-1234", salt, FAST_TEST_KDF, {
        allowTestParams: true,
      })
    ).rejects.toThrow(/DataCloneError/)
    expect(terminateB).toHaveBeenCalledTimes(1)
  })

  it("requests /v1/vault/status with cache: no-store", async () => {
    const fetcher = vi.fn(async () => ({ initialized: false }))
    const api = createVaultApi(fetcher as never)
    await api.status()
    expect(fetcher).toHaveBeenCalledWith(
      "/v1/vault/status",
      expect.objectContaining({ cache: "no-store" })
    )
  })
})
