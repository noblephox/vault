"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import {
  ArrowUpDownIcon,
  ClockIcon,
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
import { PageHeader } from "@/components/kit/page-header"
import { RowMenu } from "@/components/kit/row-menu"
import { SearchInput } from "@/components/kit/search-input"
import { SelectField } from "@/components/kit/select-field"
import { EmptyState, NoMatches } from "@/components/kit/states"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { toast } from "@/components/ui/toast"
import { clearSearchParam, useSearchState } from "@/hooks/use-search-state"
import { ApiError } from "@/lib/api"
import {
  type TotpAlgorithm,
  buildOtpAuthUri,
  isValidBase32Secret,
} from "@/lib/crypto/totp"
import type { TotpEntry } from "@/lib/crypto/vault-schema"
import { plural } from "@/lib/format"
import { rankTags } from "@/lib/tag-suggestions"
import { toastUndo } from "@/components/kit/undo-toast"
import { useSecretCopy } from "@/lib/use-clipboard-clear"
import { type LiveTotpCode, useTotpCodes } from "@/lib/use-totp-codes"
import { cn } from "@/lib/utils"
import { describeVaultError, useVault } from "@/lib/vault-store"

import { CopyStateIcon } from "./copy-state-icon"
import { EntryFooter } from "./entry-footer"
import { EntryIcon } from "./entry-icon"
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
}: {
  entry: TotpEntry
  live: LiveTotpCode | undefined
  onEdit: (entry: TotpEntry) => void
  onCopy: (value: string, label: string) => Promise<boolean>
  onDelete: (entry: TotpEntry) => Promise<void>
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

  const invalidSecret = !isValidBase32Secret(entry.secret)
  const effectiveLive = invalidSecret ? undefined : live
  const remaining = effectiveLive?.remainingSec ?? entry.period
  const pctRemaining = effectiveLive
    ? Math.max(0, Math.min(100, effectiveLive.progress))
    : 0
  const isDanger = Boolean(effectiveLive) && remaining <= 3
  const isWarn = Boolean(effectiveLive) && !isDanger && remaining <= 5
  const isNextSoon = Boolean(effectiveLive?.nextCode) && remaining <= 10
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
    <Card>
      <CardHeader>
        <div className="flex min-w-0 items-center gap-3">
          <EntryIcon name={entry.issuer} />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <CardTitle as="h2" className="min-w-0">
              <CutText className="block">{entry.issuer}</CutText>
            </CardTitle>
            <div className="min-w-0 text-xs leading-4 text-muted-foreground">
              <CutText
                className="block"
                translate={entry.account ? "no" : undefined}
              >
                {entry.account || "Single account"}
              </CutText>
            </div>
          </div>
        </div>
        <CardAction className="-mr-1.5">
          <RowMenu
            size="icon-sm"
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
                disabled: invalidSecret,
                hint: invalidSecret ? "Invalid Base32 secret" : undefined,
                onSelect: () => {
                  void onCopy(buildOtpAuthUri(entry), "otpauth URI")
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
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-2">
        {/* Well sits on the card's left/right --card-spacing rails, matching
            the leading icon's left inset. */}
        <div className="grid overflow-clip rounded-lg border border-border bg-control-readonly">
          <button
            type="button"
            disabled={!effectiveLive}
            aria-label={`Copy ${labelWithAccount} code`}
            onClick={() => void handleCopyCode("now")}
            className="group/code flex w-full cursor-pointer items-center gap-1.5 py-2.5 pr-1.5 pl-3 text-left transition-colors hover:bg-control-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset disabled:cursor-default disabled:opacity-(--disabled-opacity)"
          >
            <span
              className={cn(
                "min-w-0 flex-1 leading-8 font-medium",
                invalidSecret
                  ? "text-sm text-danger-fg"
                  : "font-mono text-2xl text-foreground"
              )}
            >
              {invalidSecret
                ? "Invalid secret"
                : renderSplitCode(effectiveLive?.formatted, "gap-2")}
            </span>
            {!invalidSecret ? (
              <span
                className={cn(
                  "shrink-0 text-xs font-medium tabular-nums transition-colors duration-200",
                  timerToneClass
                )}
              >
                {effectiveLive ? `${remaining}s` : "--"}
              </span>
            ) : null}
            <span className="flex size-7 shrink-0 items-center justify-center text-muted-foreground transition-colors group-hover/code:text-foreground">
              <CopyStateIcon copied={copiedTarget === "now"} />
            </span>
          </button>

          {/* The countdown doubles as the divider under the code it times. */}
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
                  ? "Invalid Base32 secret"
                  : "Calculating code"
            }
            className="h-0.5 w-full overflow-hidden bg-track"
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

          <button
            type="button"
            disabled={!effectiveLive?.nextCode}
            aria-label={`Copy next ${labelWithAccount} code`}
            onClick={() => void handleCopyCode("next")}
            className="group/next flex w-full cursor-pointer items-center gap-2 py-1 pr-1.5 pl-3 text-left transition-colors hover:bg-control-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset disabled:cursor-default disabled:opacity-(--disabled-opacity)"
          >
            <span className="text-xs leading-4 text-muted-foreground">
              Next
            </span>
            <span
              className={cn(
                "min-w-0 flex-1 text-sm leading-5 font-medium transition-colors",
                invalidSecret
                  ? "text-muted-foreground"
                  : cn(
                      "font-mono",
                      isNextSoon ? "text-foreground" : "text-muted-foreground"
                    )
              )}
            >
              {invalidSecret
                ? "Edit key to fix"
                : renderSplitCode(effectiveLive?.nextFormatted, "gap-1")}
            </span>
            <span className="flex size-7 shrink-0 items-center justify-center text-muted-foreground transition-colors group-hover/next:text-foreground">
              <CopyStateIcon copied={copiedTarget === "next"} />
            </span>
          </button>
        </div>

        {entry.tags.length > 0 || hasNotes || paramsLabel ? (
          <EntryFooter
            className="mt-auto -mr-1.5 -mb-(--card-spacing) py-1.5"
            name={labelWithAccount}
            tags={entry.tags}
            notes={entry.notes}
            params={paramsLabel}
          />
        ) : null}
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
  const { payload, upsertTotp, deleteTotps, reloadVault } = useVault()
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

  const notifyVaultConflict = React.useCallback(
    (caught: unknown) => {
      let reloading = false
      const id = toast.add({
        title: "Vault updated elsewhere",
        description: describeVaultError(caught),
        type: "error",
        timeout: 10_000,
        actionProps: {
          children: "Reload latest",
          onClick: () => {
            if (reloading) return
            reloading = true
            toast.close(id)
            void reloadVault().catch((err: unknown) => {
              toast.add({
                title: "Couldn’t reload vault",
                description: describeVaultError(err),
                type: "error",
              })
            })
          },
        },
      })
    },
    [reloadVault]
  )

  const notifyVaultMutationError = React.useCallback(
    (title: string, caught: unknown) => {
      if (caught instanceof ApiError && caught.status === 409) {
        notifyVaultConflict(caught)
        return
      }
      toast.add({
        title,
        description: describeVaultError(caught),
        type: "error",
      })
    },
    [notifyVaultConflict]
  )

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
        notifyVaultMutationError(`Couldn’t restore "${target.issuer}"`, caught)
      }
    },
    [upsertTotp, notifyVaultMutationError]
  )

  const handleDeleteTotp = React.useCallback(
    async (target: TotpEntry) => {
      const label = target.account
        ? `${target.issuer} (${target.account})`
        : target.issuer
      try {
        await deleteTotps([target.id])
        toastUndo({
          title: `Deleted "${label}"`,
          onUndo: () => handleRestoreTotp(target),
        })
      } catch (caught) {
        notifyVaultMutationError(`Couldn’t delete "${label}"`, caught)
      }
    },
    [deleteTotps, handleRestoreTotp, notifyVaultMutationError]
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
            <CardGrid cols={3} min="20rem">
              {filtered.map((entry) => (
                <TotpCard
                  key={entry.id}
                  entry={entry}
                  live={liveCodes[entry.id]}
                  onEdit={openEdit}
                  onCopy={copySecret}
                  onDelete={handleDeleteTotp}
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
          try {
            await upsertTotp(data)
          } catch (caught) {
            if (caught instanceof ApiError && caught.status === 409) {
              notifyVaultConflict(caught)
            }
            throw caught
          }
        }}
        onDelete={async (target) => {
          const label = target.account
            ? `${target.issuer} (${target.account})`
            : target.issuer
          try {
            await deleteTotps([target.id])
            toastUndo({
              title: `Deleted "${label}"`,
              onUndo: () => handleRestoreTotp(target),
            })
          } catch (caught) {
            if (caught instanceof ApiError && caught.status === 409) {
              notifyVaultConflict(caught)
            }
            throw caught
          }
        }}
      />
    </>
  )
}
