"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import {
  CheckIcon,
  ClockIcon,
  CopyIcon,
  FileTextIcon,
  PencilIcon,
  PlusIcon,
  QrCodeIcon,
  Trash2Icon,
} from "lucide-react"

import { CutText } from "@/components/kit/cut-text"
import { FilterBar, FilterField, Filtered } from "@/components/kit/filter-bar"
import { CardGrid } from "@/components/kit/layout"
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
import { clearSearchParam, useSearchState } from "@/hooks/use-search-state"
import { type TotpAlgorithm, buildOtpAuthUri } from "@/lib/crypto/totp"
import type { TotpEntry } from "@/lib/crypto/vault-schema"
import { useSecretCopy } from "@/lib/use-clipboard-clear"
import { type LiveTotpCode, useTotpCodes } from "@/lib/use-totp-codes"
import { cn } from "@/lib/utils"
import { useVault } from "@/lib/vault-store"

import { TotpEditorDialog } from "./totp-dialog"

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
  onUndoDelete: (entry: TotpEntry) => void
}) {
  const [copied, setCopied] = React.useState(false)
  const copyTimerRef = React.useRef<number | null>(null)

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const remaining = live?.remainingSec ?? entry.period
  const pctRemaining = Math.max(
    0,
    Math.min(100, (remaining / entry.period) * 100)
  )
  const isDanger = remaining <= 3
  const isWarn = !isDanger && remaining <= 5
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

  async function handleCopyCode() {
    if (!live) return
    const ok = await onCopy(live.code, `${labelWithAccount} code`)
    if (!ok) return
    setCopied(true)
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false)
      copyTimerRef.current = null
    }, 1600)
  }

  return (
    <Card className="flex flex-col overflow-clip">
      <CardHeader>
        <CardTitle as="h2" className="truncate">
          {entry.issuer}
        </CardTitle>
        {entry.account ? (
          <CardDescription>
            <CutText
              className="text-xs text-muted-foreground"
              translate="no"
            >
              {entry.account}
            </CutText>
          </CardDescription>
        ) : null}
        <CardAction>
          <div className="flex items-center gap-1.5">
            <span
              className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums"
              translate="no"
            >
              {formatAlgorithm(entry.algorithm)} · {entry.digits}d
              {entry.period !== 30 ? ` · ${entry.period}s` : ""}
            </span>
            <RowMenu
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
                    title: `Deleted "${entry.issuer}"`,
                    onUndo: () => onUndoDelete(entry),
                  },
                  onSelect: () => onDelete(entry),
                },
              ]}
            />
          </div>
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col">
        <div className="flex flex-1 flex-col gap-3">
          <div className="grid gap-2">
            {/* Option A click-to-copy rounded-lg code box */}
            <button
              type="button"
              disabled={!live}
              aria-label={`Copy ${labelWithAccount} code`}
              onClick={() => void handleCopyCode()}
              className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-border bg-control px-3 py-2.5 text-left transition-colors hover:bg-control-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-default disabled:opacity-60"
            >
              <span
                className="font-mono text-2xl font-medium tracking-tight text-foreground tabular-nums"
                translate="no"
              >
                {live?.formatted ?? "..."}
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span
                  className={cn(
                    "text-xs font-medium tabular-nums",
                    timerToneClass
                  )}
                >
                  {remaining}s
                </span>
                <span className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-card">
                  <span aria-hidden className="inline-grid place-items-center">
                    <CopyIcon
                      className={cn(
                        "col-start-1 row-start-1 size-3.5 text-muted-foreground transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
                        copied ? "scale-50 opacity-0" : "scale-100 opacity-100"
                      )}
                    />
                    <CheckIcon
                      className={cn(
                        "col-start-1 row-start-1 size-3.5 text-ok-icon transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
                        copied ? "scale-100 opacity-100" : "scale-50 opacity-0"
                      )}
                    />
                  </span>
                </span>
              </span>
            </button>

            {/* Option A draining bar with instant rollover snap and 2-stage urgency */}
            <div
              role="meter"
              aria-label={`${labelWithAccount} code expiry`}
              aria-valuemin={0}
              aria-valuemax={entry.period}
              aria-valuenow={remaining}
              aria-valuetext={`${remaining}s remaining of ${entry.period}s`}
              className="h-1.5 w-full overflow-hidden rounded-full bg-track"
            >
              <div
                className={cn(
                  "h-full rounded-full motion-reduce:transition-none",
                  live?.justRolled
                    ? "transition-none"
                    : "transition-[width,background-color] duration-200 ease-out",
                  barFillClass
                )}
                style={{ width: `${pctRemaining}%` }}
              />
            </div>
          </div>

          {entry.tags.length > 0 || hasNotes ? (
            <div className="mt-auto flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                {entry.tags.length > 0 ? (
                  <OverflowList max={3} noun="tags">
                    {entry.tags.map((tag) => (
                      <Tag key={tag}>{tag}</Tag>
                    ))}
                  </OverflowList>
                ) : null}
              </div>
              {hasNotes ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                  <FileTextIcon className="size-3" aria-hidden />
                  Notes
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}

export function AuthenticatorScreen() {
  const searchParams = useSearchParams()
  const [params, setParams, resetFilters] = useSearchState({ q: "", tag: "" })
  const { payload, upsertTotp, deleteTotps } = useVault()
  const copySecret = useSecretCopy()

  const totps = React.useMemo(
    () =>
      [...(payload?.totps ?? [])].sort((a, b) =>
        a.issuer.localeCompare(b.issuer)
      ),
    [payload]
  )
  const liveCodes = useTotpCodes(totps)

  const [editorOpen, setEditorOpen] = React.useState(false)
  const [editorSession, setEditorSession] = React.useState(1)
  const [editingEntry, setEditingEntry] = React.useState<TotpEntry | null>(null)

  const allTags = React.useMemo(() => {
    const set = new Set<string>()
    for (const t of totps) {
      for (const tag of t.tags) set.add(tag)
    }
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [totps])

  React.useEffect(() => {
    if (params.tag && !allTags.includes(params.tag)) {
      setParams({ tag: "" })
    }
  }, [params.tag, allTags, setParams])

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
    const needle = params.q.trim().toLowerCase()
    return totps.filter((t) => {
      if (params.tag && !t.tags.includes(params.tag)) return false
      if (!needle) return true
      return (
        t.issuer.toLowerCase().includes(needle) ||
        t.account.toLowerCase().includes(needle) ||
        t.notes.toLowerCase().includes(needle) ||
        t.tags.some((tag) => tag.toLowerCase().includes(needle))
      )
    })
  }, [totps, params.q, params.tag])

  const activeFilters = (params.q.trim() ? 1 : 0) + (params.tag ? 1 : 0)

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
              {allTags.length > 0 ? (
                <FilterField
                  id="totp-tag"
                  label="Tag"
                  active={Boolean(params.tag)}
                  onClear={() => setParams({ tag: "" })}
                >
                  <SelectField
                    id="totp-tag"
                    labelledBy="totp-tag-label"
                    value={params.tag || null}
                    options={allTags.map((t) => ({ value: t, label: t }))}
                    onValueChange={(val) => setParams({ tag: val ?? "" })}
                  />
                </FilterField>
              ) : null}
            </FilterBar>
          }
        >
          {filtered.length === 0 ? (
            <NoMatches what="TOTP keys" />
          ) : (
            <CardGrid density="entries" cols={3}>
              {filtered.map((entry) => (
                <TotpCard
                  key={entry.id}
                  entry={entry}
                  live={liveCodes[entry.id]}
                  onEdit={openEdit}
                  onCopy={copySecret}
                  onDelete={(target) => deleteTotps([target.id])}
                  onUndoDelete={(target) => {
                    void upsertTotp(target)
                  }}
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
        existingTags={allTags}
        onOpenChange={setEditorOpen}
        onExited={() => setEditingEntry(null)}
        onSave={async (data) => {
          await upsertTotp(data)
        }}
        onDelete={async (target) => {
          await deleteTotps([target.id])
        }}
      />
    </>
  )
}
