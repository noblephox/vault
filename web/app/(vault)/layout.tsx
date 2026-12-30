import { cookies, headers } from "next/headers"

import { AshyProvider } from "@/components/kit/ashy-context"
import { getAuthConfig, signOutFor } from "@/lib/auth"
import { getAuthMethod, getOperatorName } from "@/lib/operator"
import { fromProxy } from "@/lib/proxy-trust"
import { backend } from "@/lib/server-api"
import { createVaultApi, type VaultStatusResponse } from "@/lib/vault-api"
import { VaultProvider } from "@/lib/vault-store"

import type { Account } from "./_components/account"
import { VaultShell } from "./_components/vault-shell"

export const dynamic = "force-dynamic"

const METHOD: Record<string, string> = {
  mtls: "Certificate",
  sso: "SSO",
  basic: "Password",
  token: "Token",
}

const serverVaultApi = createVaultApi(backend)

export default async function VaultLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const [cookieStore, requestHeaders, auth] = await Promise.all([
    cookies(),
    headers(),
    Promise.resolve(getAuthConfig()),
  ])
  const defaultOpen = cookieStore.get("sidebar_state")?.value !== "false"

  let account: Account | null = null
  if (auth.mode !== "public") {
    const [name, method] = await Promise.all([
      getOperatorName(),
      getAuthMethod(),
    ])
    account = {
      name,
      method: METHOD[method ?? ""],
      signOut: signOutFor(auth, method),
    }
  }

  let initialStatus: VaultStatusResponse | null = null
  if (fromProxy(requestHeaders)) {
    try {
      initialStatus = await serverVaultApi.status({ timeoutMs: 4000 })
    } catch {
      // Client VaultProvider will retry via /api/v1/vault/status and surface a clean retryable state.
    }
  }

  // Server request time for hydration-safe timestamps (never called during client render).
  const now = new Date().toISOString()

  return (
    <AshyProvider now={now} auth={auth}>
      <VaultProvider initialStatus={initialStatus}>
        <VaultShell defaultOpen={defaultOpen} account={account}>
          {children}
        </VaultShell>
      </VaultProvider>
    </AshyProvider>
  )
}
