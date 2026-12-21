import { Suspense } from "react"

import { CardGrid } from "@/components/kit/layout"
import { PageSkeleton, SkeletonCard } from "@/components/kit/states"

import { AuthenticatorScreen } from "../_components/authenticator-screen"

function AuthenticatorFallback() {
  return (
    <PageSkeleton actions filters={1}>
      <CardGrid density="entries" cols={3} min="16rem">
        <SkeletonCard className="h-44" />
        <SkeletonCard className="h-44" />
        <SkeletonCard className="h-44" />
      </CardGrid>
    </PageSkeleton>
  )
}

export default function AuthenticatorPage() {
  return (
    <Suspense fallback={<AuthenticatorFallback />}>
      <AuthenticatorScreen />
    </Suspense>
  )
}
