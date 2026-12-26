import type { Metadata } from "next"
import { Suspense } from "react"

import { CardGrid } from "@/components/kit/layout"
import { PageSkeleton, SkeletonCard } from "@/components/kit/states"

import { CredentialsScreen } from "../_components/credentials-screen"

export const metadata: Metadata = { title: "Credentials" }

function CredentialsFallback() {
  return (
    <PageSkeleton actions filters={1}>
      <CardGrid cols={3} min="20rem" density="entries">
        <SkeletonCard className="h-58" />
        <SkeletonCard className="h-58" />
        <SkeletonCard className="h-58" />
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
