"use client"

import * as React from "react"
import { ShieldCheckIcon, TagsIcon } from "lucide-react"

import { BarList, type Bar } from "@/components/kit/bar-list"
import { CopyButton } from "@/components/kit/copy-button"
import { CutText } from "@/components/kit/cut-text"
import { Definition, DefinitionList } from "@/components/kit/definition"
import { Facts } from "@/components/kit/facts"
import { CardStack, SplitRow } from "@/components/kit/layout"
import { PageHeader, Section } from "@/components/kit/page-header"
import { EmptyState } from "@/components/kit/states"
import { Time } from "@/components/kit/time"
import { Card, CardContent } from "@/components/ui/card"
import { CHART_TONE, ChartCard } from "@/components/widgets/chart-card"
import { DonutChart } from "@/components/widgets/donut-chart"
import { KpiCard, KpiCardGrid } from "@/components/widgets/kpi-card"
import { formatKdfSummary } from "@/lib/crypto/kdf"
import { assessPassphraseStrength } from "@/lib/crypto/password"
import { DASH, bytes, decimal, plural, share } from "@/lib/format"
import { useVault } from "@/lib/vault-store"

export function OverviewScreen() {
  const { payload, meta } = useVault()

  const stats = React.useMemo(() => {
    if (!payload) return null

    const creds = payload.credentials
    const totps = payload.totps
    const totalEntries = creds.length + totps.length

    let veryStrong = 0
    let strong = 0
    let fair = 0
    let weak = 0
    let withoutUrl = 0
    const passwordCounts = new Map<string, number>()

    for (const c of creds) {
      if (!c.url.trim()) withoutUrl += 1
      if (c.password) {
        passwordCounts.set(c.password, (passwordCounts.get(c.password) ?? 0) + 1)
      }
      const { score } = assessPassphraseStrength(c.password)
      if (score >= 4) veryStrong += 1
      else if (score === 3) strong += 1
      else if (score === 2) fair += 1
      else weak += 1
    }

    let reusedCount = 0
    for (const c of creds) {
      if (c.password && (passwordCounts.get(c.password) ?? 0) > 1) {
        reusedCount += 1
      }
    }

    // Deduplicate tags per entry so imported duplicate tags never double-count.
    const tagMap = new Map<string, number>()
    let untaggedEntries = 0
    for (const c of creds) {
      const unique = new Set(c.tags.map((t) => t.trim()).filter(Boolean))
      if (unique.size === 0) untaggedEntries += 1
      for (const tag of unique) tagMap.set(tag, (tagMap.get(tag) ?? 0) + 1)
    }
    for (const t of totps) {
      const unique = new Set(t.tags.map((tag) => tag.trim()).filter(Boolean))
      if (unique.size === 0) untaggedEntries += 1
      for (const tag of unique) tagMap.set(tag, (tagMap.get(tag) ?? 0) + 1)
    }

    const sortedTags = [...tagMap.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
    )
    const topTags = sortedTags.slice(0, 6)
    const peak = topTags[0]?.[1] ?? 1
    const tagBars: Bar[] = topTags.map(([tag, count]) => ({
      key: tag,
      label: tag,
      share: count / peak,
      value: count,
    }))

    const strengthParts = [
      {
        key: "very_strong",
        label: "Very strong",
        value: veryStrong,
        color: CHART_TONE.ok,
      },
      {
        key: "strong",
        label: "Strong",
        value: strong,
        color: CHART_TONE.info,
      },
      {
        key: "fair",
        label: "Fair",
        value: fair,
        color: CHART_TONE.warn,
      },
      {
        key: "weak",
        label: "Weak",
        value: weak,
        color: CHART_TONE.danger,
      },
    ]

    return {
      totalEntries,
      credCount: creds.length,
      totpCount: totps.length,
      veryStrong,
      strong,
      fair,
      weak,
      strongTotal: veryStrong + strong,
      reusedCount,
      withoutUrl,
      untaggedEntries,
      taggedEntries: totalEntries - untaggedEntries,
      totalUniqueTags: sortedTags.length,
      tagBars,
      strengthParts,
    }
  }, [payload])

  if (!payload || !meta || !stats) return null

  const strongRatio =
    stats.credCount > 0 ? stats.strongTotal / stats.credCount : null
  const twoFaRatio =
    stats.credCount > 0
      ? Math.min(1, stats.totpCount / stats.credCount)
      : null

  const credCaption =
    stats.credCount === 0
      ? "No credentials stored"
      : stats.reusedCount > 0 || stats.weak > 0
        ? `${stats.reusedCount} reused · ${stats.weak} weak`
        : plural(stats.credCount, "unique password")

  const totpCaption =
    stats.totpCount === 0
      ? "No keys configured"
      : twoFaRatio !== null
        ? `${share(twoFaRatio)} 2FA ratio`
        : plural(stats.totpCount, "active generator")

  const healthTone =
    stats.credCount === 0
      ? "default"
      : stats.weak > 0 || stats.reusedCount > 0
        ? "warn"
        : "ok"

  const unlockCost =
    meta.lastKdfDurationMs !== null
      ? `${decimal(meta.lastKdfDurationMs / 1000, 2)}s`
      : DASH

  const lockPart =
    payload.settings.auto_lock_minutes > 0
      ? `${payload.settings.auto_lock_minutes}m lock`
      : "Manual lock"
  const clipPart =
    payload.settings.clipboard_clear_seconds > 0
      ? `${payload.settings.clipboard_clear_seconds}s clip`
      : "No auto-clear"

  const strengthFooterParts = [
    stats.reusedCount > 0
      ? `${plural(stats.reusedCount, "reused password")}`
      : "No reused passwords",
    stats.withoutUrl > 0 ? `${stats.withoutUrl} without URL` : null,
    stats.untaggedEntries > 0 ? `${stats.untaggedEntries} untagged` : null,
  ].filter(Boolean)

  return (
    <>
      <PageHeader title="Overview" />

      <KpiCardGrid>
        <KpiCard
          label="Credentials"
          value={stats.credCount}
          caption={credCaption}
        />
        <KpiCard
          label="TOTP keys"
          value={stats.totpCount}
          caption={totpCaption}
        />
        <KpiCard
          label="Strong passwords"
          value={strongRatio !== null ? share(strongRatio) : DASH}
          tone={healthTone}
          caption={
            stats.credCount > 0
              ? `${stats.strongTotal} of ${plural(stats.credCount, "credential")}`
              : "No passwords yet"
          }
        />
        <KpiCard
          label="Vault storage"
          value={bytes(meta.blob_bytes)}
          caption={`v${meta.version} · ${plural(meta.revisions.length, "snapshot")}`}
        />
      </KpiCardGrid>

      <Section title="Security posture" note="Computed locally in memory">
        {/* 2:3 ratio ensures right BarList clears its 28rem @md horizontal layout at 1440px */}
        <SplitRow ratio="2:3">
          <ChartCard
            title="Password strength"
            titleAs="h3"
            description={plural(stats.credCount, "credential")}
            footer={
              stats.credCount > 0 ? strengthFooterParts.join(" · ") : undefined
            }
          >
            {stats.credCount === 0 ? (
              <EmptyState
                icon={ShieldCheckIcon}
                titleAs="h3"
                title="No passwords yet"
                description="Strength distribution and reuse metrics appear once credentials are stored."
              />
            ) : (
              <DonutChart
                parts={stats.strengthParts}
                totalLabel="Passwords"
                summary={`${stats.veryStrong} very strong, ${stats.strong} strong, ${stats.fair} fair, ${stats.weak} weak`}
              />
            )}
          </ChartCard>

          <ChartCard
            title="Entries by tag"
            titleAs="h3"
            description={
              stats.totalUniqueTags > 6
                ? `Top 6 of ${stats.totalUniqueTags} tags`
                : plural(stats.totalUniqueTags, "tag")
            }
            footer={
              stats.totalEntries > 0
                ? `${stats.taggedEntries} tagged · ${stats.untaggedEntries} untagged across ${plural(stats.totalEntries, "entry", "entries")}`
                : undefined
            }
          >
            <BarList
              label="Entries by tag"
              bars={stats.tagBars}
              empty={
                <EmptyState
                  icon={TagsIcon}
                  titleAs="h3"
                  title="No tags yet"
                  description="Tag distribution across credentials and TOTP keys will appear here."
                />
              }
            />
          </ChartCard>
        </SplitRow>
      </Section>

      <Section title="Vault details">
        <CardStack>
          <Facts
            items={[
              {
                label: "Argon2id KDF",
                value: formatKdfSummary(meta.kdf_params),
                mono: true,
              },
              {
                label: "Unlock cost",
                value: unlockCost,
              },
              {
                label: "Session policy",
                value: `${lockPart} · ${clipPart}`,
              },
              {
                label: "Last saved",
                value: <Time iso={meta.updated_at} mode="ago" />,
              },
            ]}
          />

          <Card>
            <CardContent>
              <DefinitionList columns={3}>
                <Definition label="Created">
                  <Time iso={meta.created_at} mode="day" />
                </Definition>
                <Definition label="Gate proof" mono>
                  HMAC-SHA256
                </Definition>
                <Definition label="Schema" mono>
                  v{payload.schema_version}
                </Definition>
                <Definition label="Vault ID" mono span>
                  <span className="inline-flex max-w-full min-w-0 items-center gap-1.5">
                    <CutText className="min-w-0">{payload.vault_id}</CutText>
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
        </CardStack>
      </Section>
    </>
  )
}
