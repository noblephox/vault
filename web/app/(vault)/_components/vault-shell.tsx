"use client"

import * as React from "react"
import {
  ClockIcon,
  KeyRoundIcon,
  LayoutDashboardIcon,
  LockIcon,
  PlusIcon,
  SettingsIcon,
} from "lucide-react"

import { AppShell, type NavGroup } from "@/components/kit/app-shell"
import { AshyBreadcrumb } from "@/components/kit/crumbs"
import { useCommands, usePaletteSearch } from "@/hooks/use-commands"
import { kitConfig } from "@/kit.config"
import { hrefShowing } from "@/lib/vault-filters"
import { useVault } from "@/lib/vault-store"

import { VaultGate } from "./vault-gate"

const NAV_GROUPS: NavGroup[] = [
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
        keywords: ["passphrase", "rekey", "backup", "reset", "argon2"],
      },
    ],
  },
]

export function VaultPaletteEffects() {
  const { payload, lockVault } = useVault()

  const commands = React.useMemo(
    () => [
      {
        id: "vault-lock",
        label: "Lock vault now",
        group: "Vault actions",
        icon: <LockIcon aria-hidden />,
        keywords: ["lock", "sign out", "clear"],
        run: () => lockVault("manual"),
      },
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
        label: "Add TOTP key",
        group: "Vault actions",
        icon: <PlusIcon aria-hidden />,
        keywords: ["add", "create", "2fa", "mfa", "totp", "otp", "authenticator"],
        href: "/authenticator?new=1",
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
        const needle = q.trim().toLowerCase()
        if (!payload || !needle) return []
        return payload.credentials
          .filter(
            (c) =>
              c.title.toLowerCase().includes(needle) ||
              c.username.toLowerCase().includes(needle) ||
              c.url.toLowerCase().includes(needle) ||
              c.notes.toLowerCase().includes(needle) ||
              c.tags.some((t) => t.toLowerCase().includes(needle))
          )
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
      name: "TOTP keys",
      icon: <ClockIcon aria-hidden />,
      listHref: (q: string) => hrefShowing("/authenticator", { q }),
      search: async (q: string) => {
        const needle = q.trim().toLowerCase()
        if (!payload || !needle) return []
        return payload.totps
          .filter(
            (t) =>
              t.issuer.toLowerCase().includes(needle) ||
              t.account.toLowerCase().includes(needle) ||
              t.notes.toLowerCase().includes(needle) ||
              t.tags.some((tag) => tag.toLowerCase().includes(needle))
          )
          .slice(0, 6)
          .map((t) => ({
            id: t.id,
            label: t.issuer,
            secondary: t.account || undefined,
            detail: `${t.digits}d · ${t.period}s`,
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
  children,
}: {
  defaultOpen: boolean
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

  if (!unlocked) {
    return <VaultGate />
  }

  return (
    <AppShell
      product={kitConfig.productName}
      icon={kitConfig.icon}
      logo={kitConfig.logo}
      home="/"
      nav={NAV_GROUPS}
      defaultOpen={defaultOpen}
      commandPalette
      breadcrumb={<AshyBreadcrumb groups={NAV_GROUPS} home="/" />}
      effects={<VaultPaletteEffects />}
    >
      {children}
    </AppShell>
  )
}
