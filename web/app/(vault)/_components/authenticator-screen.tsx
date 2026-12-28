"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import {
  ClockIcon,
  CopyIcon,
  PencilIcon,
  PlusIcon,
  TagIcon,
  Trash2Icon,
} from "lucide-react"

import { CardList, type CardSort } from "@/components/kit/card-list"
import { CutText } from "@/components/kit/cut-text"
import { FilterBar, FilterField } from "@/components/kit/filter-bar"
import { MultiSelect } from "@/components/kit/multi-select"
import { PageHeader } from "@/components/kit/page-header"
import { RowMenu } from "@/components/kit/row-menu"
import { SearchInput } from "@/components/kit/search-input"
import { EmptyState, NoMatches } from "@/components/kit/states"
import { Button } from "@/components/ui/button"
import { clearSearchParam } from "@/hooks/use-search-state"
import {
  type TotpAlgorithm,
  buildOtpAuthUri,
  isValidBase32Secret,
} from "@/lib/crypto/totp"
import type { TotpEntry } from "@/lib/crypto/vault-schema"
import { rankTags } from "@/lib/tag-suggestions"
import { searchEntries, totpTexts, useVaultFilters } from "@/lib/vault-filters"
import { useSecretCopy } from "@/lib/use-clipboard-clear"
import { type LiveTotpCode, useTotpCodes } from "@/lib/use-totp-codes"
import { cn } from "@/lib/utils"
import { useVault } from "@/lib/vault-store"

import { CopyStateIcon } from "./copy-state-icon"
import { ENTRY_LIST, EntryCard } from "./entry-card"
import { TotpEditorDialog } from "./totp-dialog"
import { useHeldPlace } from "./use-held-place"
import { useVaultNotices } from "./use-vault-notices"

/** The list opens by issuer; a choice says what comes first instead. */
const SORTS: readonly CardSort<TotpEntry>[] = [
  { id: "issuer", label: "Issuer", value: (entry) => entry.issuer },
  {
    id: "updated",
    label: "Updated",
    value: (entry) => entry.updated_at,
    first: "desc",
  },
]
const byWords = (a: string, b: string) =>
  a.localeCompare(b, "en", { numeric: true })

function formatAlgorithm(alg: TotpAlgorithm): string {
  switch (alg) {
    case "SHA1":
      return "SHA-1"
    case "SHA256":
      return "SHA-256"
    case "SHA512":
      return "SHA-512"
  }
}

function TotpCard({
  entry,
  live,
  onEdit,
  onCopy,
  onDelete,
}: {
  entry: TotpEntry
  live: LiveTotpCode | undefined
  onEdit: (entry: TotpEntry) => void
  onCopy: (value: string, label: string) => Promise<boolean>
  onDelete: (entry: TotpEntry) => Promise<void>
}) {
  // A label takes the place of a button's text, so the code describes it.
  const codeId = React.useId()
  const [copiedTarget, setCopiedTarget] = React.useState<"now" | "next" | null>(
    null
  )
  const copyTimerRef = React.useRef<number | null>(null)

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const invalidSecret = !isValidBase32Secret(entry.secret)
  const effectiveLive = invalidSecret ? undefined : live
  const remaining = effectiveLive?.remainingSec ?? entry.period
  const pctRemaining = effectiveLive
    ? Math.max(0, Math.min(100, effectiveLive.progress))
    : 0
  const isDanger = Boolean(effectiveLive) && remaining <= 3
  const isWarn = Boolean(effectiveLive) && !isDanger && remaining <= 5
  const barFillClass = isDanger
    ? "bg-danger-label dark:bg-chart-danger"
    : isWarn
      ? "bg-warn-label dark:bg-chart-warn"
      : "bg-chart-2"
  const timerToneClass = isDanger
    ? "text-danger-label"
    : isWarn
      ? "text-warn-label"
      : "text-muted-foreground"
  const labelWithAccount = entry.account
    ? `${entry.issuer} (${entry.account})`
    : entry.issuer

  // Only what is not usual: SHA-1, 6 digits, 30 seconds go without saying.
  const paramsLabel = [
    entry.algorithm !== "SHA1" ? formatAlgorithm(entry.algorithm) : null,
    entry.digits !== 6 ? `${entry.digits} digits` : null,
    entry.period !== 30 ? `${entry.period}s` : null,
  ]
    .filter(Boolean)
    .join(" · ")

  async function handleCopyCode(kind: "now" | "next") {
    if (!effectiveLive) return
    const code = kind === "next" ? effectiveLive.nextCode : effectiveLive.code
    if (!code) return
    const label =
      kind === "next"
        ? `next ${labelWithAccount} code`
        : `${labelWithAccount} code`
    const ok = await onCopy(code, label)
    if (!ok) return
    setCopiedTarget(kind)
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedTarget(null)
      copyTimerRef.current = null
    }, 1600)
  }

  const isEightDigits = entry.digits === 8
  const splitHalves = (formatted: string | undefined): [string, string] => {
    if (!formatted) return isEightDigits ? ["••••", "••••"] : ["•••", "•••"]
    const parts = formatted.trim().split(/\s+/)
    if (parts.length >= 2) return [parts[0], parts.slice(1).join(" ")]
    const mid = Math.ceil(formatted.length / 2)
    return [formatted.slice(0, mid), formatted.slice(mid)]
  }
  const renderSplitCode = (
    formatted: string | undefined,
    gapClass: "gap-1" | "gap-2"
  ) => {
    const [left, right] = splitHalves(formatted)
    return (
      <span
        className={cn(
          "inline-flex items-baseline whitespace-nowrap tabular-nums",
          gapClass
        )}
        translate="no"
      >
        <span>{left}</span>
        <span>{right}</span>
      </span>
    )
  }

  return (
    <EntryCard
      id={entry.id}
      name={entry.issuer}
      facts={[
        <CutText
          key="account"
          className="block"
          translate={entry.account ? "no" : undefined}
        >
          {entry.account || "Single account"}
        </CutText>,
      ]}
      actions={
        <RowMenu
          size="icon"
          label={`Actions for ${labelWithAccount}`}
          items={[
            {
              label: "Edit",
              icon: PencilIcon,
              onSelect: () => onEdit(entry),
            },
            {
              label: "Copy setup link",
              icon: CopyIcon,
              disabled: invalidSecret,
              hint: invalidSecret ? "Invalid secret key" : undefined,
              onSelect: () => {
                void onCopy(buildOtpAuthUri(entry), "setup link")
              },
            },
            {
              label: "Delete",
              icon: Trash2Icon,
              destructive: "dialog",
              onSelect: () => onDelete(entry),
            },
          ]}
        />
      }
      status={
        copiedTarget === "now"
          ? `Copied ${labelWithAccount} code`
          : copiedTarget === "next"
            ? `Copied next ${labelWithAccount} code`
            : ""
      }
      label={labelWithAccount}
      tags={entry.tags}
      notes={entry.notes}
      note={paramsLabel ? <span translate="no">{paramsLabel}</span> : null}
      rule={
        <div
          role="meter"
          data-slot="progress-track"
          aria-label={`${labelWithAccount} code expiry`}
          aria-valuemin={0}
          aria-valuemax={entry.period}
          aria-valuenow={effectiveLive ? remaining : 0}
          aria-valuetext={
            effectiveLive
              ? `${remaining}s remaining of ${entry.period}s`
              : invalidSecret
                ? "Invalid secret key"
                : "Calculating code"
          }
          className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-track"
        >
          <div
            className={cn(
              "h-full motion-reduce:transition-none",
              !effectiveLive || effectiveLive.justRolled
                ? "transition-none"
                : "transition-[width,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
              barFillClass
            )}
            style={{ width: `${pctRemaining}%` }}
          />
        </div>
      }
    >
      {invalidSecret ? (
        <p className="flex h-12 items-center gap-2 text-sm">
          <span className="font-medium text-danger-label">
            Invalid secret key
          </span>
          <span className="text-muted-foreground">Edit it to fix</span>
        </p>
      ) : (
        <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-2">
          <Button
            variant="outline"
            disabled={!effectiveLive}
            aria-label={`Copy ${labelWithAccount} code`}
            aria-describedby={codeId}
            onClick={() => void handleCopyCode("now")}
            className="h-12 justify-between"
          >
            <span
              id={codeId}
              className={cn(
                // Mono by its family, not `font-mono`: in a card the kit sizes
                // that class for identifiers (13px).
                "[font-family:var(--font-mono)] text-2xl font-medium slashed-zero",
                isEightDigits && "text-xl @min-[22rem]/foot:text-2xl"
              )}
            >
              {renderSplitCode(effectiveLive?.formatted, "gap-2")}
            </span>
            <CopyStateIcon copied={copiedTarget === "now"} />
          </Button>
          <Button
            variant="outline"
            disabled={!effectiveLive?.nextCode}
            aria-label={`Copy next ${labelWithAccount} code`}
            aria-describedby={`${codeId}-next`}
            onClick={() => void handleCopyCode("next")}
            className="h-12 justify-between"
          >
            <span className="min-w-0 text-left text-muted-foreground">
              <span className="block text-xs leading-4">
                Next in{" "}
                <span className={cn("tabular-nums", timerToneClass)}>
                  {effectiveLive ? `${remaining}s` : "--"}
                </span>
              </span>
              <span
                id={`${codeId}-next`}
                className="block font-mono text-sm leading-5"
              >
                {renderSplitCode(effectiveLive?.nextFormatted, "gap-1")}
              </span>
            </span>
            <CopyStateIcon copied={copiedTarget === "next"} />
          </Button>
        </div>
      )}
    </EntryCard>
  )
}

export function AuthenticatorScreen() {
  const searchParams = useSearchParams()
  const [filters, setFilters, resetFilters] = useVaultFilters(
    "/authenticator",
    searchParams.get("show")
  )
  const { payload, upsertTotp, deleteTotps, restoreTotp } = useVault()
  const { tellFailure, tellDeleted } = useVaultNotices()
  const copySecret = useSecretCopy()
  const place = useHeldPlace()

  const totps = React.useMemo(() => payload?.totps ?? [], [payload])
  const liveCodes = useTotpCodes(totps)

  const [editorOpen, setEditorOpen] = React.useState(false)
  const [editorSession, setEditorSession] = React.useState(1)
  const [editingEntry, setEditingEntry] = React.useState<TotpEntry | null>(null)

  const tagCounts = React.useMemo(() => {
    const counts = new Map<string, number>()
    for (const t of totps) {
      for (const tag of new Set(t.tags)) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1)
      }
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [totps])

  const allTagNames = React.useMemo(
    () => tagCounts.map(([tag]) => tag),
    [tagCounts]
  )

  // A tag whose last entry is gone filters nothing.
  const selectedTags = React.useMemo(
    () => filters.tags.filter((t) => allTagNames.includes(t)),
    [filters.tags, allTagNames]
  )

  const rankedTags = React.useMemo(
    () => rankTags(totps.map((e) => e.tags)),
    [totps]
  )

  const wantNew = searchParams.get("new") === "1"
  const [prevWantNew, setPrevWantNew] = React.useState(false)
  if (wantNew !== prevWantNew) {
    setPrevWantNew(wantNew)
    if (wantNew) {
      setEditingEntry(null)
      setEditorSession((n) => n + 1)
      setEditorOpen(true)
    }
  }
  React.useEffect(() => {
    if (wantNew) clearSearchParam("new")
  }, [wantNew])

  const filtered = React.useMemo(() => {
    const sorted = [...totps].sort(
      (a, b) => byWords(a.issuer, b.issuer) || byWords(a.account, b.account)
    )
    const list = searchEntries(sorted, filters.q, totpTexts).filter(
      (entry) =>
        selectedTags.length === 0 ||
        selectedTags.some((tag) => entry.tags.includes(tag))
    )
    const picked = list.filter((entry) => entry.id === filters.first)
    return picked.length === 0
      ? list
      : [...picked, ...list.filter((entry) => entry.id !== filters.first)]
  }, [totps, filters.q, filters.first, selectedTags])

  const activeFilters =
    (filters.q.trim() ? 1 : 0) + (selectedTags.length > 0 ? 1 : 0)

  const nameOf = (entry: TotpEntry) =>
    entry.account ? `${entry.issuer} (${entry.account})` : entry.issuer

  async function remove(target: TotpEntry) {
    const toNeighbour = place.hold(target.id)
    const [taken = target] = await deleteTotps([target.id])
    toNeighbour()
    tellDeleted(nameOf(taken), () => restoreTotp(taken))
  }

  async function handleDeleteTotp(target: TotpEntry) {
    try {
      await remove(target)
    } catch (caught) {
      tellFailure(`Could not delete "${nameOf(target)}"`, caught)
    }
  }

  function openCreate() {
    setEditingEntry(null)
    setEditorSession((n) => n + 1)
    setEditorOpen(true)
  }

  function openEdit(entry: TotpEntry) {
    setEditingEntry(entry)
    setEditorSession((n) => n + 1)
    setEditorOpen(true)
  }

  return (
    <>
      <PageHeader
        title="Authenticator"
        actions={
          <Button onClick={openCreate}>
            <PlusIcon data-icon="inline-start" aria-hidden />
            New one-time code
          </Button>
        }
      />

      {totps.length === 0 ? (
        <EmptyState
          icon={ClockIcon}
          title="No one-time codes yet"
          description="Add the secret key or the setup link that a service gives you."
          action={
            <Button onClick={openCreate}>
              <PlusIcon data-icon="inline-start" aria-hidden />
              New one-time code
            </Button>
          }
        />
      ) : (
        <CardList
          // Opened afresh, or by a pick in the palette that stands first: at
          // page 1 and in the opening order.
          key={filters.opened}
          label="One-time codes"
          rows={filtered}
          getRowId={(entry) => entry.id}
          filterKey={JSON.stringify([filters.q, selectedTags, filters.first])}
          sorts={SORTS}
          pageSizeKey="vault-authenticator"
          noun="one-time code"
          steady={false}
          className={ENTRY_LIST}
          cols={3}
          min="20rem"
          empty={<NoMatches what="one-time codes" />}
          renderCard={(entry) => (
            <TotpCard
              entry={entry}
              live={liveCodes[entry.id]}
              onEdit={openEdit}
              onCopy={copySecret}
              onDelete={handleDeleteTotp}
            />
          )}
          filters={
            <FilterBar
              active={activeFilters}
              onClear={resetFilters}
              search={
                <SearchInput
                  aria-label="Search one-time codes"
                  placeholder="Search one-time codes..."
                  value={filters.q}
                  onChange={(next) => setFilters({ q: next })}
                />
              }
            >
              {tagCounts.length > 0 ? (
                <FilterField
                  id="totp-tag"
                  label="Tags"
                  active={selectedTags.length > 0}
                  onClear={() => setFilters({ tags: [] })}
                >
                  <MultiSelect
                    id="totp-tag"
                    labelledBy="totp-tag-label"
                    noun="tags"
                    icon={<TagIcon aria-hidden />}
                    value={selectedTags}
                    options={tagCounts.map(([tag, count]) => ({
                      value: tag,
                      label: tag,
                      count,
                    }))}
                    onChange={(next) => setFilters({ tags: next })}
                  />
                </FilterField>
              ) : null}
            </FilterBar>
          }
        />
      )}

      <TotpEditorDialog
        open={editorOpen}
        session={editorSession}
        entry={editingEntry}
        entries={totps}
        existingTags={rankedTags}
        onOpenChange={setEditorOpen}
        onExited={() => setEditingEntry(null)}
        onSave={upsertTotp}
        onDelete={remove}
        focusAfterDelete={place.neighbour}
      />
    </>
  )
}
