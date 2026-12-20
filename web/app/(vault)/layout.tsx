import { cookies } from "next/headers"

import { AshyProvider } from "@/components/kit/ashy-context"
import { getAuthConfig } from "@/lib/auth"
import { backend } from "@/lib/server-api"
import { createVaultApi, type VaultStatusResponse } from "@/lib/vault-api"
import { VaultProvider } from "@/lib/vault-store"

import { VaultShell } from "./_components/vault-shell"

export const dynamic = "force-dynamic"

const serverVaultApi = createVaultApi(backend)

export default async function VaultLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const [cookieStore, auth] = await Promise.all([
    cookies(),
    Promise.resolve(getAuthConfig()),
  ])
  const defaultOpen = cookieStore.get("sidebar_state")?.value !== "false"

  let initialStatus: VaultStatusResponse | null = null
  try {
    initialStatus = await serverVaultApi.status({ timeoutMs: 4000 })
  } catch {
    // Client VaultProvider will retry via /api/v1/vault/status and surface a clean retryable state.
  }

  // Server request time for hydration-safe timestamps (never called during client render).
  const now = new Date().toISOString()

  return (
    <AshyProvider now={now} auth={auth}>
      <VaultProvider initialStatus={initialStatus}>
        <VaultShell defaultOpen={defaultOpen}>{children}</VaultShell>
      </VaultProvider>
    </AshyProvider>
  )
}
