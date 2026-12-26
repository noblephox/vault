import { type Fetcher, type RequestOptions, request, segment } from "@/lib/api"
import type { KdfParams } from "@/lib/crypto/kdf"

/**
 * Request bodies larger than this are refused before they are forwarded:
 * a 12 MiB vault and the JSON around it. No backup is larger, so Import reads
 * all that Export writes.
 */
export const MAX_BODY_BYTES = 12 * 1024 * 1024 + 64 * 1024

export type RevisionSummary = {
  id: number
  version: number
  blob_bytes: number
  created_at: string
}

export type RevisionDetail = RevisionSummary & {
  encrypted_blob: string
}

export type VaultStatusResponse =
  | { initialized: false }
  | {
      initialized: true
      version: number
      kdf_salt: string
      kdf_params: KdfParams
      gate_seed: string
      blob_bytes: number
      revisions_count: number
      created_at: string
      updated_at: string
    }

export type ChallengeResponse = {
  gate_seed: string
  expires_at: string
}

export type InitVaultRequest = {
  gate_seed: string
  gate_proof: string
  kdf_salt: string
  kdf_params: KdfParams
  encrypted_blob: string
}

export type InitVaultResponse = {
  version: number
  created_at: string
  updated_at: string
  blob_bytes: number
}

export type UnlockVaultResponse = {
  version: number
  kdf_salt: string
  kdf_params: KdfParams
  gate_seed: string
  encrypted_blob: string
  blob_bytes: number
  created_at: string
  updated_at: string
  revisions: RevisionSummary[]
}

export type UpdateVaultResponse = {
  version: number
  updated_at: string
  blob_bytes: number
  revisions: RevisionSummary[]
}

export type RekeyVaultRequest = {
  current_gate_proof: string
  expected_version: number
  new_gate_seed: string
  new_gate_proof: string
  new_kdf_salt: string
  new_kdf_params: KdfParams
  new_encrypted_blob: string
}

export type RekeyVaultResponse = {
  version: number
  updated_at: string
  blob_bytes: number
  gate_seed: string
  revisions: RevisionSummary[]
}

export function createVaultApi(fetcher: Fetcher) {
  return {
    status: (init?: RequestOptions) =>
      fetcher<VaultStatusResponse>("/v1/vault/status", {
        ...init,
        cache: "no-store",
      }),

    challenge: (init?: RequestOptions) =>
      fetcher<ChallengeResponse>("/v1/vault/challenge", {
        ...init,
        method: "POST",
        body: JSON.stringify({}),
      }),

    initVault: (payload: InitVaultRequest, init?: RequestOptions) =>
      fetcher<InitVaultResponse>("/v1/vault/init", {
        ...init,
        method: "POST",
        body: JSON.stringify(payload),
      }),

    unlock: (gate_proof: string, init?: RequestOptions) =>
      fetcher<UnlockVaultResponse>("/v1/vault/unlock", {
        ...init,
        method: "POST",
        body: JSON.stringify({ gate_proof }),
        skipUnauthorizedRedirect: true,
      }),

    update: (
      payload: {
        gate_proof: string
        expected_version: number
        encrypted_blob: string
      },
      init?: RequestOptions
    ) =>
      fetcher<UpdateVaultResponse>("/v1/vault", {
        ...init,
        method: "PUT",
        body: JSON.stringify(payload),
        skipUnauthorizedRedirect: true,
      }),

    rekey: (payload: RekeyVaultRequest, init?: RequestOptions) =>
      fetcher<RekeyVaultResponse>("/v1/vault/rekey", {
        ...init,
        method: "POST",
        body: JSON.stringify(payload),
        skipUnauthorizedRedirect: true,
      }),

    reset: (gate_proof: string, init?: RequestOptions) =>
      fetcher<{ reset: boolean }>("/v1/vault", {
        ...init,
        method: "DELETE",
        body: JSON.stringify({ gate_proof, confirm: "RESET_VAULT" }),
        skipUnauthorizedRedirect: true,
      }),

    fetchRevision: (
      id: number,
      gate_proof: string,
      init?: RequestOptions
    ) =>
      fetcher<RevisionDetail>(`/v1/vault/revisions/${segment(String(id))}`, {
        ...init,
        method: "POST",
        body: JSON.stringify({ gate_proof }),
        skipUnauthorizedRedirect: true,
      }),
  }
}

export const vaultApi = createVaultApi(request)
