import type { Metadata } from "next"
import { Suspense } from "react"

import { CardGrid } from "@/components/kit/layout"
import { PageSkeleton, SkeletonCard } from "@/components/kit/states"

import { AuthenticatorScreen } from "../_components/authenticator-screen"

export const metadata: Metadata = { title: "Authenticator" }

function AuthenticatorFallback() {
  return (
    <PageSkeleton actions filters={1}>
      <CardGrid cols={3} min="20rem" density="entries">
        <SkeletonCard className="h-54" />
        <SkeletonCard className="h-54" />
        <SkeletonCard className="h-54" />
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
