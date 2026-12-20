"use client"

import { ErrorState } from "@/components/kit/states"
import { describeError } from "@/lib/api"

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
      message={describeError(error)}
      reference={error.digest}
      onRetry={reset}
    />
  )
}
