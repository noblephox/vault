import { argon2id } from "hash-wasm"

import { validateKdfParams, validateSaltBytes } from "./kdf-params"

type WorkerRequest = {
  id: number
  passphrase: string
  salt: Uint8Array
  memoryKiB: number
  iterations: number
  parallelism: number
  hashLength: number
}

type WorkerResponse =
  | { id: number; ok: true; key: Uint8Array; durationMs: number }
  | { id: number; ok: false; error: string }

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data
  const started = performance.now()
  try {
    const valid = validateKdfParams({
      algorithm: "argon2id",
      memory_kib: req.memoryKiB,
      iterations: req.iterations,
      parallelism: req.parallelism,
    })
    validateSaltBytes(req.salt)
    if (req.hashLength !== 32) {
      throw new Error("Unsupported Argon2id hash length.")
    }

    const key = await argon2id({
      password: req.passphrase,
      salt: req.salt,
      memorySize: valid.memory_kib,
      iterations: valid.iterations,
      parallelism: valid.parallelism,
      hashLength: req.hashLength,
      outputType: "binary",
    })
    const durationMs = Math.round(performance.now() - started)
    const msg: WorkerResponse = { id: req.id, ok: true, key, durationMs }
    self.postMessage(msg, { transfer: [key.buffer] })
  } catch (err) {
    const msg: WorkerResponse = {
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : "Argon2id derivation failed",
    }
    self.postMessage(msg)
  }
}
