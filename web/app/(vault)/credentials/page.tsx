import { Suspense } from "react"

import { CardGrid } from "@/components/kit/layout"
import { PageSkeleton, SkeletonCard } from "@/components/kit/states"

import { CredentialsScreen } from "../_components/credentials-screen"

function CredentialsFallback() {
  return (
    <PageSkeleton actions filters={1}>
      <CardGrid density="entries" cols={3} min="16rem">
        <SkeletonCard className="h-52" />
        <SkeletonCard className="h-52" />
        <SkeletonCard className="h-52" />
      </CardGrid>
    </PageSkeleton>
  )
}

export default function CredentialsPage() {
  return (
    <Suspense fallback={<CredentialsFallback />}>
      <CredentialsScreen />
    </Suspense>
  )
}
