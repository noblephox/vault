"use client"

import * as React from "react"
import { TagsIcon } from "lucide-react"

import { BarList, type Bar } from "@/components/kit/bar-list"
import { CopyButton } from "@/components/kit/copy-button"
import { CutText } from "@/components/kit/cut-text"
import { Definition, DefinitionList } from "@/components/kit/definition"
import { Facts } from "@/components/kit/facts"
import { CardStack, SplitRow } from "@/components/kit/layout"
import { PageHeader } from "@/components/kit/page-header"
import { EmptyState } from "@/components/kit/states"
import { Time } from "@/components/kit/time"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { KpiCard, KpiCardGrid } from "@/components/widgets/kpi-card"
import { type KdfParams } from "@/lib/crypto/kdf"
import { bytes, plural } from "@/lib/format"
import { useVault } from "@/lib/vault-store"

function formatCompactKdf(params: KdfParams): string {
  const mib = Math.round(params.memory_kib / 1024)
  return `${mib} MiB · t=${params.iterations}`
}

export function OverviewScreen() {
  const id = React.useId()
  const { payload, meta } = useVault()

  const tagStats = React.useMemo(() => {
    if (!payload) return { bars: [] as Bar[], totalUnique: 0 }
    const counts = new Map<string, number>()
    for (const c of payload.credentials) {
      for (const t of c.tags) counts.set(t, (counts.get(t) ?? 0) + 1)
    }
    for (const t of payload.totps) {
      for (const tag of t.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
    const sorted = [...counts.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
    )
    const top = sorted.slice(0, 6)
    const peak = top[0]?.[1] ?? 1
    const bars: Bar[] = top.map(([tag, count]) => ({
      key: tag,
      label: tag,
      share: count / peak,
      value: count,
    }))
    return { bars, totalUnique: sorted.length }
  }, [payload])

  if (!payload || !meta) return null

  const totalEntries = payload.credentials.length + payload.totps.length
  const withUrlCount = payload.credentials.filter((c) => Boolean(c.url)).length
  const tagsHeadingId = `${id}-tags-title`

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
            value={bytes(meta.blob_bytes)}
            caption="AES-256-GCM ciphertext"
          />
        </KpiCardGrid>

        <Facts
          items={[
            {
              label: "Argon2id KDF",
              value: (
                <CutText className="font-mono text-xs" translate="no">
                  {formatCompactKdf(meta.kdf_params)}
                </CutText>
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

        {/* Option A: SplitRow 3:2 with deduplicated Vault details and copyable Vault ID */}
        <SplitRow ratio="3:2">
          <Card>
            <CardHeader>
              <CardTitle as="h2">Vault details</CardTitle>
            </CardHeader>
            <CardContent>
              <DefinitionList columns={2}>
                <Definition label="Total entries">{totalEntries}</Definition>
                <Definition label="Unique tags">
                  {tagStats.totalUnique}
                </Definition>
                <Definition label="Gate proof" mono>
                  HMAC-SHA256
                </Definition>
                <Definition label="Clipboard clear">
                  {payload.settings.clipboard_clear_seconds > 0
                    ? `${payload.settings.clipboard_clear_seconds}s`
                    : "Disabled"}
                </Definition>
                <Definition label="Created">
                  <Time iso={meta.created_at} mode="day" />
                </Definition>
                <Definition label="Schema" mono>
                  v{payload.schema_version}
                </Definition>
                <Definition label="Vault ID" mono span>
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <CutText className="min-w-0 font-mono text-xs" translate="no">
                      {payload.vault_id}
                    </CutText>
                    <CopyButton
                      value={payload.vault_id}
                      label="Vault ID"
                      size="icon-xs"
                    />
                  </span>
                </Definition>
              </DefinitionList>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle as="h2" id={tagsHeadingId}>
                Entries by tag
              </CardTitle>
              {tagStats.totalUnique > 6 ? (
                <CardAction>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    Top 6 of {tagStats.totalUnique} tags
                  </span>
                </CardAction>
              ) : null}
            </CardHeader>
            <CardContent>
              <BarList
                labelledBy={tagsHeadingId}
                bars={tagStats.bars}
                empty={
                  <EmptyState
                    icon={TagsIcon}
                    titleAs="h3"
                    title="No tags yet"
                    description="Tag distribution across credentials and TOTP keys will appear here."
                  />
                }
              />
            </CardContent>
          </Card>
        </SplitRow>
      </CardStack>
    </>
  )
}
