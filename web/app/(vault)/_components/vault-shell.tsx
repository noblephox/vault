"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import {
  ClockIcon,
  KeyRoundIcon,
  LayoutDashboardIcon,
  LockIcon,
  SettingsIcon,
} from "lucide-react"

import { AppShell, type NavGroup } from "@/components/kit/app-shell"
import { AshyBreadcrumb } from "@/components/kit/crumbs"
import { StatusChip } from "@/components/kit/status-chip"
import { Button } from "@/components/ui/button"
import { kitConfig } from "@/kit.config"
import { useCommands, usePaletteSearch } from "@/hooks/use-commands"
import { formatKdfSummary } from "@/lib/crypto/kdf"
import { useVault } from "@/lib/vault-store"

import { VaultGate } from "./vault-gate"

const VAULT_CRUMBS: Record<string, string> = {
  credentials: "Credentials",
  authenticator: "Authenticator",
  settings: "Settings",
}

function VaultPaletteEffects() {
  const router = useRouter()
  const { payload, lockVault } = useVault()

  const commands = React.useMemo(
    () => [
      {
        id: "vault-lock",
        label: "Lock vault now",
        group: "Security",
        icon: <LockIcon aria-hidden />,
        keywords: ["lock", "sign out", "clear"],
        run: () => lockVault(),
      },
      {
        id: "vault-go-credentials",
        label: "Open credentials",
        group: "Navigate",
        icon: <KeyRoundIcon aria-hidden />,
        keywords: ["passwords", "logins", "creds"],
        run: () => router.push("/credentials"),
      },
      {
        id: "vault-go-totp",
        label: "Open authenticator (TOTP)",
        group: "Navigate",
        icon: <ClockIcon aria-hidden />,
        keywords: ["2fa", "mfa", "totp", "otp", "codes"],
        run: () => router.push("/authenticator"),
      },
    ],
    [lockVault, router]
  )

  useCommands(commands)

  const credentialsSearch = React.useMemo(
    () => ({
      id: "credentials",
      name: "Credentials",
      icon: <KeyRoundIcon aria-hidden />,
      listHref: (q: string) => `/credentials?q=${encodeURIComponent(q)}`,
      search: async (q: string) => {
        const needle = q.trim().toLowerCase()
        if (!payload || !needle) return []
        return payload.credentials
          .filter(
            (c) =>
              c.title.toLowerCase().includes(needle) ||
              c.username.toLowerCase().includes(needle) ||
              c.url.toLowerCase().includes(needle) ||
              c.tags.some((t) => t.toLowerCase().includes(needle))
          )
          .slice(0, 6)
          .map((c) => ({
            id: c.id,
            label: c.title,
            secondary: c.username || undefined,
            detail: c.tags[0],
            href: `/credentials?q=${encodeURIComponent(c.title)}`,
          }))
      },
    }),
    [payload]
  )

  const totpsSearch = React.useMemo(
    () => ({
      id: "totps",
      name: "Authenticator",
      icon: <ClockIcon aria-hidden />,
      listHref: (q: string) => `/authenticator?q=${encodeURIComponent(q)}`,
      search: async (q: string) => {
        const needle = q.trim().toLowerCase()
        if (!payload || !needle) return []
        return payload.totps
          .filter(
            (t) =>
              t.issuer.toLowerCase().includes(needle) ||
              t.account.toLowerCase().includes(needle) ||
              t.tags.some((tag) => tag.toLowerCase().includes(needle))
          )
          .slice(0, 6)
          .map((t) => ({
            id: t.id,
            label: t.issuer,
            secondary: t.account || undefined,
            detail: `${t.digits}d · ${t.period}s`,
            href: `/authenticator?q=${encodeURIComponent(t.issuer)}`,
          }))
      },
    }),
    [payload]
  )

  usePaletteSearch(credentialsSearch)
  usePaletteSearch(totpsSearch)

  return null
}

function VaultStatusAction() {
  const { meta, payload, saving, lockVault } = useVault()
  if (!meta || !payload) return null

  return (
    <div className="flex items-center gap-1.5">
      <StatusChip
        tone="ok"
        label={saving ? "Encrypting" : "Unlocked"}
        detail={`v${meta.version}`}
        busy={saving}
        title="Encrypted vault session"
        description="Plaintext keys live only in browser memory and are wiped on lock or reload."
        actions={
          <Button size="sm" variant="outline" onClick={lockVault}>
            <LockIcon aria-hidden />
            Lock vault
          </Button>
        }
      >
        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
          <div>
            KDF:{" "}
            <span className="font-mono text-foreground" translate="no">
              {formatKdfSummary(meta.kdf_params)}
            </span>
          </div>
          {meta.lastKdfDurationMs !== null ? (
            <div>
              Last key derivation:{" "}
              <span className="text-foreground tabular-nums">
                {(meta.lastKdfDurationMs / 1000).toFixed(2)}s
              </span>
            </div>
          ) : null}
          <div>
            Auto-lock:{" "}
            <span className="text-foreground tabular-nums">
              {payload.settings.auto_lock_minutes > 0
                ? `${payload.settings.auto_lock_minutes} min idle`
                : "Disabled"}
            </span>
          </div>
        </div>
      </StatusChip>

      <Button
        variant="outline"
        size="icon"
        aria-label="Lock vault"
        onClick={lockVault}
      >
        <LockIcon aria-hidden />
      </Button>
    </div>
  )
}

export function VaultShell({
  defaultOpen,
  children,
}: {
  defaultOpen: boolean
  children: React.ReactNode
}) {
  const { unlocked, payload } = useVault()

  const nav = React.useMemo<NavGroup[]>(() => {
    const credCount = payload?.credentials.length ?? 0
    const totpCount = payload?.totps.length ?? 0
    return [
      {
        label: "Vault",
        items: [
          {
            href: "/",
            label: "Overview",
            icon: <LayoutDashboardIcon aria-hidden />,
            keywords: ["home", "dashboard", "summary"],
          },
          {
            href: "/credentials",
            label: "Credentials",
            icon: <KeyRoundIcon aria-hidden />,
            badge: credCount > 0 ? credCount : undefined,
            keywords: ["passwords", "logins", "secrets"],
          },
          {
            href: "/authenticator",
            label: "Authenticator",
            icon: <ClockIcon aria-hidden />,
            badge: totpCount > 0 ? totpCount : undefined,
            keywords: ["totp", "2fa", "mfa", "otp", "codes"],
          },
        ],
      },
      {
        label: "Security",
        items: [
          {
            href: "/settings",
            label: "Settings",
            icon: <SettingsIcon aria-hidden />,
            keywords: ["passphrase", "rekey", "backup", "reset", "argon2"],
          },
        ],
      },
    ]
  }, [payload])

  if (!unlocked) {
    return <VaultGate />
  }

  return (
    <AppShell
      product={kitConfig.productName}
      icon={kitConfig.icon}
      logo={kitConfig.logo}
      home="/"
      nav={nav}
      defaultOpen={defaultOpen}
      commandPalette
      breadcrumb={
        <AshyBreadcrumb groups={nav} home="/" labels={VAULT_CRUMBS} />
      }
      actions={<VaultStatusAction />}
      effects={<VaultPaletteEffects />}
    >
      {children}
    </AppShell>
  )
}
