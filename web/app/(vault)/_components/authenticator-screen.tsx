"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import { CheckIcon, ClockIcon, CopyIcon, PlusIcon } from "lucide-react"

import { CutText } from "@/components/kit/cut-text"
import { FilterBar, FilterField } from "@/components/kit/filter-bar"
import { CardGrid } from "@/components/kit/layout"
import { Meter } from "@/components/kit/meter"
import { OverflowList } from "@/components/kit/overflow-list"
import { PageHeader } from "@/components/kit/page-header"
import { SearchInput } from "@/components/kit/search-input"
import { SelectField } from "@/components/kit/select-field"
import { EmptyState, NoMatches } from "@/components/kit/states"
import { Tag } from "@/components/kit/tag"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import type { TotpCodeResult } from "@/lib/crypto/totp"
import type { TotpEntry } from "@/lib/crypto/vault-schema"
import { useSecretCopy } from "@/lib/use-clipboard-clear"
import { useTotpCodes } from "@/lib/use-totp-codes"
import { useVault } from "@/lib/vault-store"

import { TotpEditorDialog } from "./totp-dialog"

function TotpCard({
  entry,
  live,
  onEdit,
  onCopy,
}: {
  entry: TotpEntry
  live: TotpCodeResult | undefined
  onEdit: (entry: TotpEntry) => void
  onCopy: (value: string, label: string) => Promise<void>
}) {
  const [copied, setCopied] = React.useState(false)
  const remaining = live?.remainingSec ?? entry.period
  const warnAt = (entry.period - 5) / entry.period

  async function handleCopyCode() {
    if (!live) return
    await onCopy(live.code, `${entry.issuer} code`)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Card className="relative overflow-clip transition-colors hover:bg-table-hover">
      <button
        type="button"
        aria-label={`Edit ${entry.issuer}`}
        onClick={() => onEdit(entry)}
        className="absolute inset-0 cursor-pointer rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <CardHeader>
        <div className="flex min-w-0 items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <CardTitle className="truncate">{entry.issuer}</CardTitle>
            {entry.account ? (
              <CutText
                className="mt-0.5 text-xs text-muted-foreground"
                translate="no"
              >
                {entry.account}
              </CutText>
            ) : null}
          </div>
          <span
            className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums"
            translate="no"
          >
            {entry.algorithm} · {entry.digits}d
          </span>
        </div>
      </CardHeader>

      <CardContent>
        <div className="flex flex-col gap-3">
          <div className="relative z-10 flex items-center justify-between gap-3 rounded-md border border-border bg-muted px-3 py-2.5">
            <span
              className="font-mono text-2xl font-medium tracking-tight text-foreground tabular-nums"
              translate="no"
            >
              {live?.formatted ?? "..."}
            </span>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              disabled={!live}
              aria-label={`Copy ${entry.issuer} code`}
              onClick={() => void handleCopyCode()}
            >
              {copied ? (
                <CheckIcon className="text-ok-icon" aria-hidden />
              ) : (
                <CopyIcon aria-hidden />
              )}
            </Button>
          </div>

          <Meter
            label={`${entry.issuer} expiry`}
            value={entry.period - remaining}
            max={entry.period}
            warnAt={warnAt}
            variant="inline"
            hideLabel
            className="max-w-none"
            format={() => `${remaining}s`}
          />

          {entry.tags.length > 0 ? (
            <OverflowList max={3}>
              {entry.tags.map((tag) => (
                <Tag key={tag}>{tag}</Tag>
              ))}
            </OverflowList>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}

export function AuthenticatorScreen() {
  const searchParams = useSearchParams()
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

  const [queryText, setQueryText] = React.useState(
    () => searchParams.get("q") ?? ""
  )
  const [tagFilter, setTagFilter] = React.useState("")

  const [editorOpen, setEditorOpen] = React.useState(
    () => searchParams.get("new") === "1"
  )
  const [editorSession, setEditorSession] = React.useState(1)
  const [editingEntry, setEditingEntry] = React.useState<TotpEntry | null>(null)

  const allTags = React.useMemo(() => {
    const set = new Set<string>()
    for (const t of totps) {
      for (const tag of t.tags) set.add(tag)
    }
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [totps])

  const filtered = React.useMemo(() => {
    const needle = queryText.trim().toLowerCase()
    return totps.filter((t) => {
      if (tagFilter && !t.tags.includes(tagFilter)) return false
      if (!needle) return true
      return (
        t.issuer.toLowerCase().includes(needle) ||
        t.account.toLowerCase().includes(needle) ||
        t.tags.some((tag) => tag.toLowerCase().includes(needle))
      )
    })
  }, [totps, queryText, tagFilter])

  const activeFilters = (queryText.trim() ? 1 : 0) + (tagFilter ? 1 : 0)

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
            <PlusIcon aria-hidden />
            Add TOTP key
          </Button>
        }
      />

      <FilterBar
        active={activeFilters}
        onClear={() => {
          setQueryText("")
          setTagFilter("")
        }}
        search={
          <SearchInput
            aria-label="Search TOTP keys"
            placeholder="Search issuer, account, tag..."
            value={queryText}
            onChange={setQueryText}
          />
        }
      >
        {allTags.length > 0 ? (
          <FilterField
            id="totp-tag"
            label="Tag"
            active={Boolean(tagFilter)}
            onClear={() => setTagFilter("")}
          >
            <SelectField
              id="totp-tag"
              labelledBy="totp-tag-label"
              value={tagFilter || null}
              options={allTags.map((t) => ({ value: t, label: t }))}
              onValueChange={(val) => setTagFilter(val ?? "")}
            />
          </FilterField>
        ) : null}
      </FilterBar>

      {filtered.length === 0 ? (
        activeFilters > 0 ? (
          <NoMatches what="TOTP keys" />
        ) : (
          <EmptyState
            icon={ClockIcon}
            title="No TOTP keys yet"
            description="Add a Base32 secret or import an otpauth:// URI to generate live 2FA codes."
            action={
              <Button onClick={openCreate}>
                <PlusIcon aria-hidden />
                Add TOTP key
              </Button>
            }
          />
        )
      ) : (
        <CardGrid density="entries" cols={3}>
          {filtered.map((entry) => (
            <TotpCard
              key={entry.id}
              entry={entry}
              live={liveCodes[entry.id]}
              onEdit={openEdit}
              onCopy={copySecret}
            />
          ))}
        </CardGrid>
      )}

      <TotpEditorDialog
        open={editorOpen}
        session={editorSession}
        entry={editingEntry}
        onOpenChange={setEditorOpen}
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
