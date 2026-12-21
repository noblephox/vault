"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import {
  ArrowUpDownIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  PencilIcon,
  PlusIcon,
  QrCodeIcon,
  TagIcon,
  Trash2Icon,
} from "lucide-react"

import { CutText } from "@/components/kit/cut-text"
import { FilterBar, FilterField, Filtered } from "@/components/kit/filter-bar"
import { CardGrid } from "@/components/kit/layout"
import { MultiSelect } from "@/components/kit/multi-select"
import { OverflowList } from "@/components/kit/overflow-list"
import { PageHeader } from "@/components/kit/page-header"
import { RowMenu } from "@/components/kit/row-menu"
import { SearchInput } from "@/components/kit/search-input"
import { SelectField } from "@/components/kit/select-field"
import { EmptyState, NoMatches } from "@/components/kit/states"
import { Tag } from "@/components/kit/tag"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { toast } from "@/components/ui/toast"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { clearSearchParam, useSearchState } from "@/hooks/use-search-state"
import { type TotpAlgorithm, buildOtpAuthUri } from "@/lib/crypto/totp"
import type { TotpEntry } from "@/lib/crypto/vault-schema"
import { plural } from "@/lib/format"
import { rankTags } from "@/lib/tag-suggestions"
import { toastUndo } from "@/components/kit/undo-toast"
import { useSecretCopy } from "@/lib/use-clipboard-clear"
import { type LiveTotpCode, useTotpCodes } from "@/lib/use-totp-codes"
import { cn } from "@/lib/utils"
import { describeVaultError, useVault } from "@/lib/vault-store"

import { EntryIcon } from "./entry-icon"
import { EntryNotes } from "./entry-notes"
import { TotpEditorDialog } from "./totp-dialog"

const SORT_OPTIONS = [
  { value: "name", label: "Issuer A-Z" },
  { value: "updated", label: "Recently updated" },
]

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
  onUndoDelete,
}: {
  entry: TotpEntry
  live: LiveTotpCode | undefined
  onEdit: (entry: TotpEntry) => void
  onCopy: (value: string, label: string) => Promise<boolean>
  onDelete: (entry: TotpEntry) => Promise<void>
  onUndoDelete: (entry: TotpEntry) => Promise<void>
}) {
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

  const remaining = live?.remainingSec ?? entry.period
  const pctRemaining = live ? Math.max(0, Math.min(100, live.progress)) : 0
  const isDanger = Boolean(live) && remaining <= 3
  const isWarn = Boolean(live) && !isDanger && remaining <= 5
  const showNextPill = Boolean(live?.nextCode) && remaining <= 10
  const barFillClass = isDanger
    ? "bg-chart-danger"
    : isWarn
      ? "bg-chart-warn"
      : "bg-chart-value"
  const timerToneClass = isDanger
    ? "text-danger-label"
    : isWarn
      ? "text-warn-label"
      : "text-muted-foreground"
  const labelWithAccount = entry.account
    ? `${entry.issuer} (${entry.account})`
    : entry.issuer
  const hasNotes = entry.notes.trim().length > 0

  // Non-default RFC 6238 parameters moved to footer so headers never crush.
  const paramsLabel = [
    entry.algorithm !== "SHA1" ? formatAlgorithm(entry.algorithm) : null,
    entry.digits !== 6 ? `${entry.digits}d` : null,
    entry.period !== 30 ? `${entry.period}s` : null,
  ]
    .filter(Boolean)
    .join(" · ")

  async function handleCopyCode(kind: "now" | "next") {
    if (!live) return
    const code = kind === "next" ? live.nextCode : live.code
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

  return (
    <Card className="flex flex-col overflow-clip">
      <CardHeader>
        <div className="flex min-w-0 items-center gap-2.5">
          <EntryIcon name={entry.issuer} />
          <div className="flex min-w-0 flex-1 flex-col">
            <CardTitle as="h2" className="min-w-0">
              <CutText className="block">{entry.issuer}</CutText>
            </CardTitle>
            <CardDescription className="leading-4">
              <CutText
                className="block text-xs text-muted-foreground"
                translate={entry.account ? "no" : undefined}
              >
                {entry.account || "Single account"}
              </CutText>
            </CardDescription>
          </div>
        </div>
        <CardAction className="self-center">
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
                label: "Copy otpauth URI",
                icon: QrCodeIcon,
                onSelect: () => {
                  void onCopy(buildOtpAuthUri(entry), "otpauth URI")
                },
              },
              {
                label: "Delete",
                icon: Trash2Icon,
                destructive: {
                  title: `Deleted "${labelWithAccount}"`,
                  onUndo: () => onUndoDelete(entry),
                },
                onSelect: () => onDelete(entry),
              },
            ]}
          />
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col">
        <div className="flex flex-1 flex-col gap-3">
          {/* Option A: Recessed bg-control-readonly well + contextual Next copy pill + h-1.5 draining bar */}
          <div className="grid gap-1.5 overflow-clip rounded-lg border border-border bg-control-readonly p-1.5">
            <Tooltip>
              <TooltipTrigger
                closeOnClick={false}
                render={
                  <button
                    type="button"
                    disabled={!live}
                    aria-label={`Copy ${labelWithAccount} code`}
                    onClick={() => void handleCopyCode("now")}
                    className="group/code flex w-full cursor-pointer items-center justify-between gap-2 rounded-md p-1.5 text-left transition-colors hover:bg-control-hover focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-halo focus-visible:outline-none disabled:cursor-default disabled:opacity-(--disabled-opacity)"
                  >
                    <span
                      className={cn(
                        "min-w-0 font-mono font-medium whitespace-nowrap text-foreground tabular-nums transition-colors duration-200",
                        isEightDigits
                          ? "text-2xl [word-spacing:0.12em]"
                          : "text-3xl [word-spacing:0.2em]"
                      )}
                      translate="no"
                    >
                      {live?.formatted ?? (isEightDigits ? "•••• ••••" : "••• •••")}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span
                        className={cn(
                          "min-w-8 text-right text-xs font-medium tabular-nums transition-colors duration-200",
                          timerToneClass
                        )}
                      >
                        {live ? `${remaining}s` : "--"}
                      </span>
                      <span className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-control text-muted-foreground transition-colors group-hover/code:bg-control-hover group-hover/code:text-foreground">
                        <span
                          aria-hidden
                          className="inline-grid place-items-center"
                        >
                          <CopyIcon
                            className={cn(
                              "col-start-1 row-start-1 size-3.5 transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
                              copiedTarget === "now"
                                ? "scale-50 opacity-0"
                                : "scale-100 opacity-100"
                            )}
                          />
                          <CheckIcon
                            data-copy-tick=""
                            className={cn(
                              "col-start-1 row-start-1 size-3.5 text-ok-icon transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
                              copiedTarget === "now"
                                ? "scale-100 opacity-100"
                                : "scale-50 opacity-0"
                            )}
                          />
                        </span>
                      </span>
                    </span>
                  </button>
                }
              />
              <TooltipContent>
                {copiedTarget === "now" ? "Copied" : "Copy current code"}
              </TooltipContent>
            </Tooltip>

            <div className="grid gap-1.5 px-1.5 pb-1">
              <div className="flex min-h-5 items-center justify-between gap-2">
                {showNextPill ? (
                  <button
                    type="button"
                    aria-label={`Copy next ${labelWithAccount} code`}
                    onClick={() => void handleCopyCode("next")}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-control px-1.5 py-0.5 font-mono text-xs text-foreground tabular-nums transition-colors hover:bg-control-hover focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-halo focus-visible:outline-none"
                    translate="no"
                  >
                    <span className="font-sans text-muted-foreground">Next</span>
                    <span className="[word-spacing:0.15em]">
                      {live?.nextFormatted}
                    </span>
                    {copiedTarget === "next" ? (
                      <CheckIcon
                        data-copy-tick=""
                        className="size-3 text-ok-icon"
                        aria-hidden
                      />
                    ) : (
                      <CopyIcon
                        className="size-3 text-muted-foreground"
                        aria-hidden
                      />
                    )}
                  </button>
                ) : (
                  <span
                    className="truncate font-mono text-xs text-muted-foreground tabular-nums [word-spacing:0.15em]"
                    translate="no"
                  >
                    Next{" "}
                    {live?.nextFormatted ??
                      (isEightDigits ? "•••• ••••" : "••• •••")}
                  </span>
                )}
              </div>

              <div
                role="meter"
                aria-label={`${labelWithAccount} code expiry`}
                aria-valuemin={0}
                aria-valuemax={entry.period}
                aria-valuenow={live ? remaining : 0}
                aria-valuetext={
                  live
                    ? `${remaining}s remaining of ${entry.period}s`
                    : "Calculating code"
                }
                className="h-1.5 w-full overflow-hidden rounded-full bg-track"
              >
                <div
                  className={cn(
                    "h-full rounded-full motion-reduce:transition-none",
                    !live || live.justRolled
                      ? "transition-none"
                      : "transition-[width,background-color] duration-200 ease-out",
                    barFillClass
                  )}
                  style={{ width: `${pctRemaining}%` }}
                />
              </div>
            </div>
          </div>

          {entry.tags.length > 0 || hasNotes || paramsLabel ? (
            <div className="mt-auto flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                {entry.tags.length > 0 ? (
                  <OverflowList max={3} lines={1} noun="tags">
                    {entry.tags.map((tag) => (
                      <Tag key={tag}>{tag}</Tag>
                    ))}
                  </OverflowList>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {paramsLabel ? (
                  <span
                    className="font-mono text-xs text-muted-foreground tabular-nums"
                    translate="no"
                  >
                    {paramsLabel}
                  </span>
                ) : null}
                {hasNotes ? (
                  <EntryNotes name={labelWithAccount} notes={entry.notes} />
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
        <span className="sr-only" aria-live="polite">
          {copiedTarget === "now"
            ? `Copied ${labelWithAccount} code`
            : copiedTarget === "next"
              ? `Copied next ${labelWithAccount} code`
              : ""}
        </span>
      </CardContent>
    </Card>
  )
}

export function AuthenticatorScreen() {
  const searchParams = useSearchParams()
  const [params, setParams, resetFilters] = useSearchState({
    q: "",
    tags: "",
    sort: "name",
  })
  const { payload, upsertTotp, deleteTotps } = useVault()
  const copySecret = useSecretCopy()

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

  const selectedTags = React.useMemo(
    () =>
      params.tags
        ? params.tags
            .split(",")
            .map((t) => t.trim())
            .filter((t) => t && allTagNames.includes(t))
        : [],
    [params.tags, allTagNames]
  )

  React.useEffect(() => {
    const cleaned = selectedTags.join(",")
    if (params.tags !== cleaned) {
      setParams({ tags: cleaned })
    }
  }, [params.tags, selectedTags, setParams])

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

  const sortMode = params.sort === "updated" ? "updated" : "name"

  const filtered = React.useMemo(() => {
    const needle = params.q.trim().toLowerCase()
    const list = totps.filter((t) => {
      if (
        selectedTags.length > 0 &&
        !selectedTags.some((tag) => t.tags.includes(tag))
      ) {
        return false
      }
      if (!needle) return true
      return (
        t.issuer.toLowerCase().includes(needle) ||
        t.account.toLowerCase().includes(needle) ||
        t.notes.toLowerCase().includes(needle) ||
        t.tags.some((tag) => tag.toLowerCase().includes(needle))
      )
    })
    return [...list].sort((a, b) => {
      if (sortMode === "updated") {
        const cmp = b.updated_at.localeCompare(a.updated_at)
        if (cmp !== 0) return cmp
      }
      const byIssuer = a.issuer.localeCompare(b.issuer)
      if (byIssuer !== 0) return byIssuer
      return a.account.localeCompare(b.account)
    })
  }, [totps, params.q, selectedTags, sortMode])

  const activeFilters =
    (params.q.trim() ? 1 : 0) + (selectedTags.length > 0 ? 1 : 0)

  const handleRestoreTotp = React.useCallback(
    async (target: TotpEntry) => {
      try {
        await upsertTotp({
          id: target.id,
          issuer: target.issuer,
          account: target.account,
          secret: target.secret,
          algorithm: target.algorithm,
          digits: target.digits,
          period: target.period,
          notes: target.notes,
          tags: target.tags,
          favorite: target.favorite,
          created_at: target.created_at,
          updated_at: target.updated_at,
        })
      } catch (caught) {
        toast.add({
          title: `Couldn’t restore "${target.issuer}"`,
          description: describeVaultError(caught),
          type: "error",
        })
      }
    },
    [upsertTotp]
  )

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

  const countLabel =
    totps.length === 0
      ? null
      : activeFilters > 0
        ? `${filtered.length} of ${totps.length}`
        : plural(totps.length, "TOTP key")

  return (
    <>
      <PageHeader
        title="Authenticator"
        meta={
          countLabel ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              {countLabel}
            </span>
          ) : undefined
        }
        actions={
          <Button onClick={openCreate}>
            <PlusIcon data-icon="inline-start" aria-hidden />
            Add TOTP key
          </Button>
        }
      />

      {totps.length === 0 ? (
        <EmptyState
          icon={ClockIcon}
          title="No TOTP keys yet"
          description="Add a Base32 secret or import an otpauth:// URI to generate live 2FA codes."
          action={
            <Button onClick={openCreate}>
              <PlusIcon data-icon="inline-start" aria-hidden />
              Add TOTP key
            </Button>
          }
        />
      ) : (
        <Filtered
          by={
            <FilterBar
              active={activeFilters}
              onClear={resetFilters}
              search={
                <SearchInput
                  aria-label="Search TOTP keys"
                  placeholder="Search authenticator..."
                  value={params.q}
                  onChange={(next) => setParams({ q: next })}
                />
              }
            >
              {tagCounts.length > 0 ? (
                <FilterField
                  id="totp-tag"
                  label="Tags"
                  active={selectedTags.length > 0}
                  onClear={() => setParams({ tags: "" })}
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
                    onChange={(next) => setParams({ tags: next.join(",") })}
                  />
                </FilterField>
              ) : null}

              <FilterField id="totp-sort" label="Sort" active>
                <SelectField
                  id="totp-sort"
                  labelledBy="totp-sort-label"
                  icon={<ArrowUpDownIcon aria-hidden />}
                  value={sortMode}
                  options={SORT_OPTIONS}
                  onValueChange={(val) =>
                    setParams({ sort: val === "updated" ? "updated" : "name" })
                  }
                />
              </FilterField>
            </FilterBar>
          }
        >
          {filtered.length === 0 ? (
            <NoMatches what="TOTP keys" />
          ) : (
            <CardGrid density="entries" cols={4} min="16rem">
              {filtered.map((entry) => (
                <TotpCard
                  key={entry.id}
                  entry={entry}
                  live={liveCodes[entry.id]}
                  onEdit={openEdit}
                  onCopy={copySecret}
                  onDelete={(target) => deleteTotps([target.id])}
                  onUndoDelete={handleRestoreTotp}
                />
              ))}
            </CardGrid>
          )}
        </Filtered>
      )}

      <TotpEditorDialog
        open={editorOpen}
        session={editorSession}
        entry={editingEntry}
        existingTags={rankedTags}
        onOpenChange={setEditorOpen}
        onExited={() => setEditingEntry(null)}
        onSave={async (data) => {
          await upsertTotp(data)
        }}
        onDelete={async (target) => {
          const label = target.account
            ? `${target.issuer} (${target.account})`
            : target.issuer
          await deleteTotps([target.id])
          toastUndo({
            title: `Deleted "${label}"`,
            onUndo: () => handleRestoreTotp(target),
          })
        }}
      />
    </>
  )
}
