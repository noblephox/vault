import { Suspense } from "react"

import { PageSkeleton } from "@/components/kit/states"

import { CredentialsScreen } from "../_components/credentials-screen"

export default function CredentialsPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="list" />}>
      <CredentialsScreen />
    </Suspense>
  )
}
