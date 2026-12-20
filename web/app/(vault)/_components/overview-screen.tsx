"use client"

import * as React from "react"
import { TagsIcon } from "lucide-react"

import { BarList, type Bar } from "@/components/kit/bar-list"
import { Definition, DefinitionList } from "@/components/kit/definition"
import { Facts } from "@/components/kit/facts"
import { CardGrid, CardStack } from "@/components/kit/layout"
import { PageHeader } from "@/components/kit/page-header"
import { EmptyState } from "@/components/kit/states"
import { Time } from "@/components/kit/time"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { KpiCard, KpiCardGrid } from "@/components/widgets/kpi-card"
import { formatKdfSummary } from "@/lib/crypto/kdf"
import { plural } from "@/lib/format"
import { useVault } from "@/lib/vault-store"

function formatBlobSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KiB`
}

export function OverviewScreen() {
  const { payload, meta } = useVault()

  const tagBars = React.useMemo<Bar[]>(() => {
    if (!payload) return []
    const counts = new Map<string, number>()
    for (const c of payload.credentials) {
      for (const t of c.tags) counts.set(t, (counts.get(t) ?? 0) + 1)
    }
    for (const t of payload.totps) {
      for (const tag of t.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
    const sorted = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 6)
    const peak = sorted[0]?.[1] ?? 1
    return sorted.map(([tag, count]) => ({
      key: tag,
      label: tag,
      share: count / peak,
      value: count,
    }))
  }, [payload])

  if (!payload || !meta) return null

  const totalEntries = payload.credentials.length + payload.totps.length
  const withUrlCount = payload.credentials.filter((c) => Boolean(c.url)).length
  const uniqueTagCount = new Set([
    ...payload.credentials.flatMap((c) => c.tags),
    ...payload.totps.flatMap((t) => t.tags),
  ]).size

  return (
    <>
      <PageHeader title="Overview" />

      <CardStack>
        <KpiCardGrid>
          <KpiCard
            label="Credentials"
            value={payload.credentials.length}
            caption={
              withUrlCount > 0 ? `${withUrlCount} with URL` : "Credential store"
            }
          />
          <KpiCard
            label="TOTP keys"
            value={payload.totps.length}
            caption="RFC 6238 authenticator"
          />
          <KpiCard
            label="Vault version"
            value={`v${meta.version}`}
            caption={plural(meta.revisions.length, "encrypted snapshot")}
          />
          <KpiCard
            label="Encrypted blob"
            value={formatBlobSize(meta.blob_bytes)}
            caption="AES-256-GCM ciphertext"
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

        <CardGrid cols={2}>
          <Card>
            <CardHeader>
              <CardTitle>Vault details</CardTitle>
            </CardHeader>
            <CardContent>
              <DefinitionList columns={2}>
                <Definition label="Total entries">{totalEntries}</Definition>
                <Definition label="Unique tags">{uniqueTagCount}</Definition>
                <Definition label="Cipher">
                  <span className="font-mono text-xs" translate="no">
                    AES-256-GCM
                  </span>
                </Definition>
                <Definition label="Gate proof">
                  <span className="font-mono text-xs" translate="no">
                    HMAC-SHA256
                  </span>
                </Definition>
                <Definition label="Clipboard clear">
                  {payload.settings.clipboard_clear_seconds > 0
                    ? `${payload.settings.clipboard_clear_seconds}s`
                    : "Disabled"}
                </Definition>
                <Definition label="Revisions">{meta.revisions.length}</Definition>
                <Definition label="Created">
                  <Time iso={meta.created_at} mode="stamp" />
                </Definition>
                <Definition label="Schema">
                  <span className="font-mono text-xs" translate="no">
                    v{payload.schema_version}
                  </span>
                </Definition>
                <Definition label="Vault ID" span>
                  <span className="font-mono text-xs" translate="no">
                    {payload.vault_id}
                  </span>
                </Definition>
              </DefinitionList>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Entries by tag</CardTitle>
            </CardHeader>
            <CardContent>
              <BarList
                label="Entries by tag"
                bars={tagBars}
                empty={
                  <EmptyState
                    icon={TagsIcon}
                    title="No tags yet"
                    description="Tag distribution across credentials and TOTP keys will appear here."
                  />
                }
              />
            </CardContent>
          </Card>
        </CardGrid>
      </CardStack>
    </>
  )
}
