import { argon2id } from "hash-wasm"

import { fromBase64Url } from "@/lib/crypto/encoding"
import {
  KDF_LIMITS,
  type KdfParams,
  validateKdfParams,
  validateSaltBytes,
} from "@/lib/crypto/kdf-params"

export { KDF_LIMITS, type KdfParams, validateKdfParams, validateSaltBytes }

export type KdfPresetId = "standard" | "strong" | "paranoid"

export type KdfPreset = {
  id: KdfPresetId
  label: string
  summary: string
  params: KdfParams
}

export const KDF_PRESETS: readonly KdfPreset[] = [
  {
    id: "standard",
    label: "Standard (64 MiB, 8 passes)",
    summary: "Faster unlock (~0.5-1s) for lower-power devices while staying memory-hard.",
    params: {
      algorithm: "argon2id",
      memory_kib: 65_536,
      iterations: 8,
      parallelism: 1,
    },
  },
  {
    id: "strong",
    label: "Strong (128 MiB, 14 passes)",
    summary: "Recommended balance (~1-2.5s) tuned for 10-12 character passphrases.",
    params: {
      algorithm: "argon2id",
      memory_kib: 131_072,
      iterations: 14,
      parallelism: 1,
    },
  },
  {
    id: "paranoid",
    label: "Paranoid (256 MiB, 16 passes)",
    summary: "Maximum brute-force resistance (~2.5-5s per attempt); requires >= 256 MiB free RAM.",
    params: {
      algorithm: "argon2id",
      memory_kib: 262_144,
      iterations: 16,
      parallelism: 1,
    },
  },
] as const

export const DEFAULT_KDF_PRESET: KdfPresetId = "strong"

export function getKdfPreset(id: KdfPresetId): KdfPreset {
  return KDF_PRESETS.find((p) => p.id === id) ?? KDF_PRESETS[1]
}

export function matchKdfPreset(params: KdfParams): KdfPresetId | "custom" {
  const hit = KDF_PRESETS.find(
    (p) =>
      p.params.memory_kib === params.memory_kib &&
      p.params.iterations === params.iterations &&
      p.params.parallelism === params.parallelism
  )
  return hit ? hit.id : "custom"
}

export function formatKdfSummary(params: KdfParams): string {
  const mib = Math.round(params.memory_kib / 1024)
  return `Argon2id ${mib} MiB / ${params.iterations} passes / p=${params.parallelism}`
}

export type DeriveMasterKeyResult = {
  masterKey: Uint8Array<ArrayBuffer>
  durationMs: number
}

let workerSeq = 0

function copyToArrayBuffer(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(bytes.byteLength)
  const out = new Uint8Array(buf)
  out.set(bytes)
  return out
}

/**
 * Derive a 32-byte master key from a user passphrase using Argon2id.
 * Runs in a dedicated Web Worker in browsers so heavy memory-hard KDF work
 * never freezes the UI thread; falls back to in-thread execution in test runners.
 */
export async function deriveMasterKey(
  passphrase: string,
  saltB64: string,
  params: KdfParams,
  options?: { allowTestParams?: boolean }
): Promise<DeriveMasterKeyResult> {
  const validated = validateKdfParams(params, options)
  const salt = fromBase64Url(saltB64)
  validateSaltBytes(salt)

  if (typeof window !== "undefined" && typeof Worker !== "undefined") {
    let worker: Worker | null = null
    try {
      worker = new Worker(new URL("./kdf.worker.ts", import.meta.url), {
        type: "module",
      })
    } catch {
      // Fallback only if worker instantiation itself fails synchronously.
      worker = null
    }
    if (worker) {
      return await deriveInWorker(worker, passphrase, salt, validated)
    }
  }

  const started = performance.now()
  const raw = await argon2id({
    password: passphrase,
    salt,
    memorySize: validated.memory_kib,
    iterations: validated.iterations,
    parallelism: validated.parallelism,
    hashLength: 32,
    outputType: "binary",
  })
  const durationMs = Math.round(performance.now() - started)
  try {
    const masterKey = copyToArrayBuffer(raw)
    return { masterKey, durationMs }
  } finally {
    raw.fill(0)
  }
}

function deriveInWorker(
  worker: Worker,
  passphrase: string,
  salt: Uint8Array,
  params: KdfParams
): Promise<DeriveMasterKeyResult> {
  return new Promise((resolve, reject) => {
    const id = ++workerSeq

    const cleanup = () => {
      worker.terminate()
    }

    worker.onmessage = (
      event: MessageEvent<
        | { id: number; ok: true; key: Uint8Array; durationMs: number }
        | { id: number; ok: false; error: string }
      >
    ) => {
      const msg = event.data
      if (msg.id !== id) return
      cleanup()
      if (!msg.ok) {
        reject(new Error(msg.error))
        return
      }
      const masterKey = copyToArrayBuffer(msg.key)
      msg.key.fill(0)
      resolve({
        masterKey,
        durationMs: msg.durationMs,
      })
    }

    worker.onerror = (err) => {
      cleanup()
      reject(new Error(err.message || "KDF worker error"))
    }

    worker.onmessageerror = () => {
      cleanup()
      reject(new Error("KDF worker message deserialization error"))
    }

    try {
      worker.postMessage({
        id,
        passphrase,
        salt,
        memoryKiB: params.memory_kib,
        iterations: params.iterations,
        parallelism: params.parallelism,
        hashLength: 32,
      })
    } catch (err) {
      cleanup()
      reject(
        err instanceof Error
          ? err
          : new Error("Failed to send message to KDF worker")
      )
    }
  })
}
