"use client"

import { ErrorState } from "@/components/kit/states"
import { describeVaultError } from "@/lib/vault-store"

export default function VaultError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <ErrorState
      title="Something went wrong"
      message={describeVaultError(error)}
      reference={error.digest}
      onRetry={reset}
    />
  )
}
