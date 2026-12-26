"use client"

import * as React from "react"
import { ShieldCheckIcon, TagsIcon } from "lucide-react"

import { BarList, type Bar } from "@/components/kit/bar-list"
import { Facts } from "@/components/kit/facts"
import { SplitRow } from "@/components/kit/layout"
import { PageHeader, Section } from "@/components/kit/page-header"
import { EmptyState } from "@/components/kit/states"
import { Time } from "@/components/kit/time"
import { CHART_TONE, ChartCard } from "@/components/widgets/chart-card"
import { DonutChart } from "@/components/widgets/donut-chart"
import { KpiCard, KpiCardGrid } from "@/components/widgets/kpi-card"
import { assessPassphraseStrength } from "@/lib/crypto/password"
import { bytes, plural } from "@/lib/format"
import { useVault } from "@/lib/vault-store"

export function OverviewScreen() {
  const { payload, meta } = useVault()

  const stats = React.useMemo(() => {
    if (!payload) return null

    const creds = payload.credentials
    const totps = payload.totps

    let veryStrong = 0
    let strong = 0
    let fair = 0
    let weak = 0
    const passwordCounts = new Map<string, number>()

    for (const c of creds) {
      // An entry without a password has none to judge.
      if (!c.password) continue
      passwordCounts.set(c.password, (passwordCounts.get(c.password) ?? 0) + 1)
    }

    let passwordCount = 0
    let reusedCount = 0
    for (const [password, count] of passwordCounts) {
      passwordCount += count
      if (count > 1) reusedCount += count
      const { score } = assessPassphraseStrength(password)
      if (score >= 4) veryStrong += count
      else if (score === 3) strong += count
      else if (score === 2) fair += count
      else weak += count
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
      credCount: creds.length,
      totpCount: totps.length,
      serviceCount: new Set(totps.map((t) => t.issuer.trim().toLowerCase()))
        .size,
      veryStrong,
      strong,
      fair,
      weak,
      passwordCount,
      reusedCount,
      untaggedEntries,
      totalUniqueTags: sortedTags.length,
      tagBars,
      strengthParts,
    }
  }, [payload])

  if (!payload || !meta || !stats) return null

  const withoutPassword = stats.credCount - stats.passwordCount
  const { auto_lock_minutes, clipboard_clear_seconds } = payload.settings

  return (
    <>
      <PageHeader title="Overview" />

      <KpiCardGrid>
        <KpiCard
          label="Credentials"
          value={stats.credCount}
          caption={
            stats.credCount === 0
              ? "None yet"
              : withoutPassword > 0
                ? `${withoutPassword} without a password`
                : "Each has a password"
          }
        />
        <KpiCard
          label="One-time codes"
          value={stats.totpCount}
          caption={stats.totpCount === 0 ? "None yet" : `For ${plural(stats.serviceCount, "service")}`}
        />
        <KpiCard
          label="Reused passwords"
          value={stats.reusedCount}
          tone={stats.reusedCount > 0 ? "warn" : "default"}
          caption={
            stats.passwordCount === 0
              ? "No passwords yet"
              : stats.reusedCount > 0
                ? "In several entries"
                : "Each is used once"
          }
        />
        <KpiCard
          label="Vault storage"
          value={bytes(meta.blob_bytes)}
          caption={`v${meta.version} · ${plural(meta.revisions.length, "snapshot")}`}
        />
      </KpiCardGrid>

      <Section title="Passwords and tags">
        {/* 2:3 ratio ensures right BarList clears its 28rem @md horizontal layout at 1440px */}
        <SplitRow ratio="2:3">
          <ChartCard
            title="Password strength"
            titleAs="h3"
          >
            {stats.passwordCount === 0 ? (
              <EmptyState
                icon={ShieldCheckIcon}
                titleAs="h3"
                title="No passwords yet"
                description="Save one to see how strong it is."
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
            description={[
              stats.totalUniqueTags > 6
                ? `Top 6 of ${stats.totalUniqueTags} tags`
                : plural(stats.totalUniqueTags, "tag"),
              stats.untaggedEntries > 0
                ? `${stats.untaggedEntries} untagged`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          >
            <BarList
              label="Entries by tag"
              bars={stats.tagBars}
              empty={
                <EmptyState
                  icon={TagsIcon}
                  titleAs="h3"
                  title="No tags yet"
                  description="Tag an entry to see it counted here."
                />
              }
            />
          </ChartCard>
        </SplitRow>
      </Section>

      <Section title="Vault details">
        <Facts
          items={[
            {
              label: "Lock",
              value:
                auto_lock_minutes > 0
                  ? `After ${plural(auto_lock_minutes, "minute")}`
                  : "Never",
            },
            {
              label: "Clear clipboard",
              value:
                clipboard_clear_seconds > 0
                  ? `After ${plural(clipboard_clear_seconds, "second")}`
                  : "Never",
            },
            {
              label: "Last saved",
              value: <Time iso={meta.updated_at} mode="ago" />,
            },
            {
              label: "Created",
              value: <Time iso={meta.created_at} mode="day" />,
            },
          ]}
        />
      </Section>
    </>
  )
}
