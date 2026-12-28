"use client"

import * as React from "react"

import { Facts } from "@/components/kit/facts"
import { Time } from "@/components/kit/time"
import { assessPassphraseStrength } from "@/lib/crypto/password"
import { bytes } from "@/lib/format"
import { useVault } from "@/lib/vault-store"

/** What the vault holds and which passwords need a look, in one strip. */
export function VaultFacts() {
  const { payload, meta } = useVault()
  const credentials = payload?.credentials

  const { weak, reused } = React.useMemo(() => {
    const uses = new Map<string, number>()
    for (const { password } of credentials ?? [])
      // An entry without a password has none to judge.
      if (password) uses.set(password, (uses.get(password) ?? 0) + 1)
    let weak = 0
    let reused = 0
    for (const [password, count] of uses) {
      if (count > 1) reused += count
      // As on the cards (credentials-screen.tsx).
      if (assessPassphraseStrength(password).score <= 1) weak += count
    }
    return { weak, reused }
  }, [credentials])

  if (!payload || !meta) return null

  return (
    <Facts
      items={[
        { label: "Credentials", value: payload.credentials.length },
        { label: "One-time codes", value: payload.totps.length },
        {
          label: "Weak passwords",
          value: weak,
          tone: weak > 0 ? "warn" : "default",
        },
        {
          label: "Reused passwords",
          value: reused,
          tone: reused > 0 ? "warn" : "default",
        },
        { label: "Vault size", value: bytes(meta.blob_bytes) },
        {
          label: "Last saved",
          value: <Time iso={meta.updated_at} mode="ago" />,
        },
      ]}
    />
  )
}
