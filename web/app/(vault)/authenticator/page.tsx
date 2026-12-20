import { Suspense } from "react"

import { PageSkeleton } from "@/components/kit/states"

import { AuthenticatorScreen } from "../_components/authenticator-screen"

export default function AuthenticatorPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="list" />}>
      <AuthenticatorScreen />
    </Suspense>
  )
}
