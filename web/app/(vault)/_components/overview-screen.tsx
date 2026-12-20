"use client"

import * as React from "react"
import Link from "next/link"
import {
  ClockIcon,
  KeyRoundIcon,
  LockIcon,
  PlusIcon,
} from "lucide-react"

import { CappedList } from "@/components/kit/capped-list"
import { CopyButton } from "@/components/kit/copy-button"
import { Facts } from "@/components/kit/facts"
import { Meter } from "@/components/kit/meter"
import { PageHeader, Section } from "@/components/kit/page-header"
import { EmptyState } from "@/components/kit/states"
import { Time } from "@/components/kit/time"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item"
import { EntityRow } from "@/components/widgets/entity-row"
import { KpiCard, KpiCardGrid } from "@/components/widgets/kpi-card"
import { formatKdfSummary } from "@/lib/crypto/kdf"
import { useTotpCodes } from "@/lib/use-totp-codes"
import { useVault } from "@/lib/vault-store"

function formatBlobSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KiB`
}

export function OverviewScreen() {
  const { payload, meta, lockVault } = useVault()

  const highlightedTotps = React.useMemo(() => {
    if (!payload) return []
    const favs = payload.totps.filter((t) => t.favorite)
    const source = favs.length > 0 ? favs : payload.totps
    return source.slice(0, 6)
  }, [payload])

  const liveCodes = useTotpCodes(highlightedTotps)

  const recentCredentials = React.useMemo(() => {
    if (!payload) return []
    return [...payload.credentials]
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .slice(0, 6)
  }, [payload])

  if (!payload || !meta) return null

  const favoriteCredCount = payload.credentials.filter((c) => c.favorite).length
  const favoriteTotpCount = payload.totps.filter((t) => t.favorite).length

  return (
    <>
      <PageHeader
        title="Overview"
        actions={
          <>
            <Button
              variant="outline"
              render={<Link href="/authenticator?new=1" />}
              nativeButton={false}
            >
              <PlusIcon aria-hidden />
              Add TOTP
            </Button>
            <Button
              render={<Link href="/credentials?new=1" />}
              nativeButton={false}
            >
              <PlusIcon aria-hidden />
              New credential
            </Button>
          </>
        }
      />

      <KpiCardGrid>
        <KpiCard
          label="Credentials"
          value={payload.credentials.length}
          caption={
            favoriteCredCount > 0
              ? `${favoriteCredCount} pinned`
              : "Separate credential store"
          }
        />
        <KpiCard
          label="TOTP keys"
          value={payload.totps.length}
          caption={
            favoriteTotpCount > 0
              ? `${favoriteTotpCount} pinned`
              : "Live RFC 6238 codes"
          }
        />
        <KpiCard
          label="Vault version"
          value={`v${meta.version}`}
          caption={`${meta.revisions.length} encrypted backup snapshots`}
        />
        <KpiCard
          label="Encrypted blob"
          value={formatBlobSize(meta.blob_bytes)}
          caption="AES-256-GCM ciphertext on server"
        />
      </KpiCardGrid>

      <Facts
        items={[
          {
            label: "Key derivation",
            value: (
              <span className="font-mono text-xs" translate="no">
                {formatKdfSummary(meta.kdf_params)}
              </span>
            ),
          },
          {
            label: "Unlock cost",
            value:
              meta.lastKdfDurationMs !== null
                ? `${(meta.lastKdfDurationMs / 1000).toFixed(2)}s`
                : "Verified",
          },
          {
            label: "Auto-lock",
            value:
              payload.settings.auto_lock_minutes > 0
                ? `${payload.settings.auto_lock_minutes} min`
                : "Manual",
          },
          {
            label: "Last saved",
            value: <Time iso={meta.updated_at} mode="ago" />,
          },
        ]}
      />

      <Section
        title="Live authenticator codes"
        note={
          payload.totps.length > 0
            ? `${highlightedTotps.length} of ${payload.totps.length}`
            : undefined
        }
        actions={
          payload.totps.length > 0 ? (
            <Button
              variant="outline"
              size="sm"
              render={<Link href="/authenticator" />}
              nativeButton={false}
            >
              Open authenticator
            </Button>
          ) : undefined
        }
      >
        {highlightedTotps.length === 0 ? (
          <Card>
            <CardContent>
              <EmptyState
                icon={ClockIcon}
                title="No TOTP keys yet"
                description="Add a Base32 secret or paste an otpauth:// URI to generate live verification codes."
                action={
                  <Button
                    variant="outline"
                    render={<Link href="/authenticator?new=1" />}
                    nativeButton={false}
                  >
                    Add TOTP key
                  </Button>
                }
              />
            </CardContent>
          </Card>
        ) : (
          <div className="surface divide-y divide-border overflow-clip">
            {highlightedTotps.map((entry) => {
              const live = liveCodes[entry.id]
              const remaining = live?.remainingSec ?? entry.period
              const warnAt = (entry.period - 5) / entry.period
              return (
                <Item key={entry.id} variant="row">
                  <ItemContent>
                    <ItemTitle>{entry.issuer}</ItemTitle>
                    <ItemDescription>{entry.account}</ItemDescription>
                  </ItemContent>
                  <ItemActions>
                    <div className="flex shrink-0 items-center gap-4">
                      <div className="w-32 shrink-0 max-sm:hidden">
                        <Meter
                          label={`${entry.issuer} time remaining`}
                          value={entry.period - remaining}
                          max={entry.period}
                          warnAt={warnAt}
                          variant="inline"
                          hideLabel
                          format={() => `${remaining}s`}
                        />
                      </div>
                      <span
                        className="shrink-0 whitespace-nowrap font-mono text-sm font-medium text-foreground tabular-nums"
                        translate="no"
                      >
                        {live?.formatted ?? "..."}
                      </span>
                      {live ? (
                        <CopyButton
                          value={live.code}
                          label={`${entry.issuer} code`}
                          size="icon-xs"
                        />
                      ) : null}
                    </div>
                  </ItemActions>
                </Item>
              )
            })}
          </div>
        )}
      </Section>

      <Section
        title="Recent credentials"
        note={
          payload.credentials.length > 0
            ? `${recentCredentials.length} of ${payload.credentials.length}`
            : undefined
        }
        actions={
          <Button variant="outline" size="sm" onClick={lockVault}>
            <LockIcon aria-hidden />
            Lock now
          </Button>
        }
      >
        <CappedList
          items={recentCredentials}
          cap={6}
          total={payload.credentials.length}
          moreHref="/credentials"
          noun="credentials"
          getKey={(item) => item.id}
          empty={
            <Card>
              <CardContent>
                <EmptyState
                  icon={KeyRoundIcon}
                  title="No credentials saved"
                  description="Store logins, passwords, URLs, and encrypted notes inside your vault."
                  action={
                    <Button
                      variant="outline"
                      render={<Link href="/credentials?new=1" />}
                      nativeButton={false}
                    >
                      New credential
                    </Button>
                  }
                />
              </CardContent>
            </Card>
          }
          renderItem={(cred) => (
            <EntityRow
              href={`/credentials?q=${encodeURIComponent(cred.title)}`}
              name={cred.title}
              facts={[
                cred.username || "No username",
                ...(cred.tags.length > 0 ? [cred.tags.slice(0, 2).join(", ")] : []),
              ]}
            >
              <Time
                iso={cred.updated_at}
                mode="ago"
                className="min-w-16 text-end text-xs text-muted-foreground"
              />
            </EntityRow>
          )}
        />
      </Section>
    </>
  )
}
