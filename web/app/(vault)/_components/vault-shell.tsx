"use client"

import * as React from "react"
import {
  ClockIcon,
  KeyRoundIcon,
  LockIcon,
  PlusIcon,
  SettingsIcon,
} from "lucide-react"

import { AppShell, type NavGroup } from "@/components/kit/app-shell"
import { AshyBreadcrumb } from "@/components/kit/crumbs"
import { useCommands, usePaletteSearch } from "@/hooks/use-commands"
import { kitConfig } from "@/kit.config"
import { loadBrandIcons } from "@/lib/brand-icons"
import {
  credentialTexts,
  hrefShowing,
  searchEntries,
  totpTexts,
} from "@/lib/vault-filters"
import { useVault } from "@/lib/vault-store"

import { type Account, AccountBadge } from "./account"
import { VaultGate } from "./vault-gate"

const NAV_GROUPS: NavGroup[] = [
  {
    label: "Vault",
    items: [
      {
        href: "/credentials",
        label: "Credentials",
        icon: <KeyRoundIcon aria-hidden />,
        keywords: ["passwords", "logins", "secrets"],
      },
      {
        href: "/authenticator",
        label: "Authenticator",
        icon: <ClockIcon aria-hidden />,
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
        keywords: [
          "passphrase",
          "rekey",
          "backup",
          "reset",
          "argon2",
          "weak",
          "reused",
        ],
      },
    ],
  },
]

export function VaultPaletteEffects() {
  const { payload, lockVault } = useVault()

  const commands = React.useMemo(
    () => [
      {
        id: "vault-new-credential",
        label: "New credential",
        group: "Vault actions",
        icon: <PlusIcon aria-hidden />,
        keywords: ["add", "create", "password", "login"],
        href: "/credentials?new=1",
      },
      {
        id: "vault-new-totp",
        label: "New one-time code",
        group: "Vault actions",
        icon: <PlusIcon aria-hidden />,
        keywords: ["add", "create", "2fa", "mfa", "totp", "otp", "authenticator"],
        href: "/authenticator?new=1",
      },
      {
        id: "vault-lock",
        label: "Lock vault now",
        group: "Vault actions",
        icon: <LockIcon aria-hidden />,
        keywords: ["lock", "sign out", "clear"],
        run: () => lockVault("manual"),
      },
    ],
    [lockVault]
  )

  useCommands(commands)

  const credentialsSearch = React.useMemo(
    () => ({
      id: "credentials",
      name: "Credentials",
      icon: <KeyRoundIcon aria-hidden />,
      listHref: (q: string) => hrefShowing("/credentials", { q }),
      search: async (q: string) => {
        if (!payload || !q.trim()) return []
        return searchEntries(payload.credentials, q, credentialTexts)
          .slice(0, 6)
          .map((c) => ({
            id: c.id,
            label: c.title,
            secondary: c.username || undefined,
            detail: c.tags[0],
            href: hrefShowing("/credentials", { q: c.title, first: c.id }),
          }))
      },
    }),
    [payload]
  )

  const totpsSearch = React.useMemo(
    () => ({
      id: "totps",
      name: "One-time codes",
      icon: <ClockIcon aria-hidden />,
      listHref: (q: string) => hrefShowing("/authenticator", { q }),
      search: async (q: string) => {
        if (!payload || !q.trim()) return []
        return searchEntries(payload.totps, q, totpTexts)
          .slice(0, 6)
          .map((t) => ({
            id: t.id,
            label: t.issuer,
            secondary: t.account || undefined,
            detail: `${t.digits} digits · ${t.period}s`,
            href: hrefShowing("/authenticator", { q: t.issuer, first: t.id }),
          }))
      },
    }),
    [payload]
  )

  usePaletteSearch(credentialsSearch)
  usePaletteSearch(totpsSearch)

  return null
}

export function VaultShell({
  defaultOpen,
  account = null,
  children,
}: {
  defaultOpen: boolean
  /** Null when nobody signs in at all (`AUTH_MODE=public`). */
  account?: Account | null
  children: React.ReactNode
}) {
  const { unlocked } = useVault()
  const wasUnlockedRef = React.useRef(unlocked)

  // When transitioning from the locked gate into the unlocked app shell, move
  // keyboard focus to `#main` so screen readers and keyboard users land inside.
  React.useEffect(() => {
    if (unlocked && !wasUnlockedRef.current) {
      const main = document.getElementById("main")
      main?.focus({ preventScroll: true })
    }
    wasUnlockedRef.current = unlocked
  }, [unlocked])

  // Neither the unlock nor the first page waits for them.
  React.useEffect(() => {
    if (unlocked) loadBrandIcons()
  }, [unlocked])

  if (!unlocked) {
    return <VaultGate account={account} />
  }

  return (
    <AppShell
      product={kitConfig.productName}
      icon={kitConfig.icon}
      logo={kitConfig.logo}
      home="/credentials"
      nav={NAV_GROUPS}
      defaultOpen={defaultOpen}
      commandPalette
      breadcrumb={<AshyBreadcrumb groups={NAV_GROUPS} home="/credentials" />}
      effects={<VaultPaletteEffects />}
      footer={account ? <AccountBadge account={account} /> : undefined}
    >
      {children}
    </AppShell>
  )
}
