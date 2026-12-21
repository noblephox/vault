export type KdfParams = {
  algorithm: "argon2id"
  memory_kib: number
  iterations: number
  parallelism: number
}

export const KDF_LIMITS = {
  memoryKiBMin: 32_768,
  memoryKiBMax: 524_288,
  iterationsMin: 2,
  iterationsMax: 32,
  parallelismMin: 1,
  parallelismMax: 4,
  saltMinBytes: 16,
  saltMaxBytes: 64,
} as const

const TEST_MEMORY_KIB_MIN = 1_024
const TEST_ITERATIONS_MIN = 1

export function validateKdfParams(
  params: unknown,
  options?: { allowTestParams?: boolean }
): KdfParams {
  if (!params || typeof params !== "object" || Array.isArray(params)) {
    throw new Error("KDF parameters must be a plain object.")
  }
  const obj = params as Record<string, unknown>
  if (obj.algorithm !== "argon2id") {
    throw new Error(`Unsupported KDF algorithm: ${String(obj.algorithm)}`)
  }

  const minMemory = options?.allowTestParams
    ? TEST_MEMORY_KIB_MIN
    : KDF_LIMITS.memoryKiBMin
  const minIterations = options?.allowTestParams
    ? TEST_ITERATIONS_MIN
    : KDF_LIMITS.iterationsMin

  const memory_kib = obj.memory_kib
  if (
    typeof memory_kib !== "number" ||
    !Number.isInteger(memory_kib) ||
    memory_kib < minMemory ||
    memory_kib > KDF_LIMITS.memoryKiBMax
  ) {
    throw new Error(
      `Invalid KDF memory_kib (${String(memory_kib)}): must be an integer between ${minMemory} and ${KDF_LIMITS.memoryKiBMax}.`
    )
  }

  const iterations = obj.iterations
  if (
    typeof iterations !== "number" ||
    !Number.isInteger(iterations) ||
    iterations < minIterations ||
    iterations > KDF_LIMITS.iterationsMax
  ) {
    throw new Error(
      `Invalid KDF iterations (${String(iterations)}): must be an integer between ${minIterations} and ${KDF_LIMITS.iterationsMax}.`
    )
  }

  const parallelism = obj.parallelism
  if (
    typeof parallelism !== "number" ||
    !Number.isInteger(parallelism) ||
    parallelism < KDF_LIMITS.parallelismMin ||
    parallelism > KDF_LIMITS.parallelismMax
  ) {
    throw new Error(
      `Invalid KDF parallelism (${String(parallelism)}): must be an integer between ${KDF_LIMITS.parallelismMin} and ${KDF_LIMITS.parallelismMax}.`
    )
  }

  return {
    algorithm: "argon2id",
    memory_kib,
    iterations,
    parallelism,
  }
}

export function validateSaltBytes(salt: Uint8Array): void {
  if (
    !(salt instanceof Uint8Array) ||
    salt.byteLength < KDF_LIMITS.saltMinBytes ||
    salt.byteLength > KDF_LIMITS.saltMaxBytes
  ) {
    throw new Error(
      `Invalid KDF salt length: must be between ${KDF_LIMITS.saltMinBytes} and ${KDF_LIMITS.saltMaxBytes} bytes.`
    )
  }
}
