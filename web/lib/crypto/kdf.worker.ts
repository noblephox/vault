import { argon2id } from "hash-wasm"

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
    const key = await argon2id({
      password: req.passphrase,
      salt: req.salt,
      memorySize: req.memoryKiB,
      iterations: req.iterations,
      parallelism: req.parallelism,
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
