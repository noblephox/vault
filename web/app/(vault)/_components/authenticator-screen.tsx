"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import {
  ClockIcon,
  CopyIcon,
  EyeIcon,
  PencilIcon,
  PlusIcon,
  StarIcon,
  Trash2Icon,
} from "lucide-react"

import { BulkButton } from "@/components/kit/bulk-bar"
import { ConfirmDialog } from "@/components/kit/confirm-dialog"
import { CopyButton } from "@/components/kit/copy-button"
import { DataTable, type Columns } from "@/components/kit/data-table"
import { FilterBar, FilterField, FilterToggle } from "@/components/kit/filter-bar"
import { Meter } from "@/components/kit/meter"
import { NameLine } from "@/components/kit/name-line"
import { OverflowList } from "@/components/kit/overflow-list"
import { PageHeader } from "@/components/kit/page-header"
import { RowMenu, rowMenuOpeners } from "@/components/kit/row-menu"
import { SearchInput } from "@/components/kit/search-input"
import { SelectField } from "@/components/kit/select-field"
import { EmptyState, NoMatches } from "@/components/kit/states"
import { Tag } from "@/components/kit/tag"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { useRowSelection } from "@/hooks/use-row-selection"
import type { TotpEntry } from "@/lib/crypto/vault-schema"
import { useSecretCopy } from "@/lib/use-clipboard-clear"
import { useTotpCodes } from "@/lib/use-totp-codes"
import { useVault } from "@/lib/vault-store"

import { TotpEditorDialog, TotpInspectDialog } from "./totp-dialog"

export function AuthenticatorScreen() {
  const searchParams = useSearchParams()
  const { payload, upsertTotp, deleteTotps } = useVault()
  const copySecret = useSecretCopy()

  const totps = React.useMemo(() => payload?.totps ?? [], [payload])
  const liveCodes = useTotpCodes(totps)

  const [queryText, setQueryText] = React.useState(
    () => searchParams.get("q") ?? ""
  )
  const [tagFilter, setTagFilter] = React.useState("")
  const [onlyFavorites, setOnlyFavorites] = React.useState(false)
  const [menuRowId, setMenuRowId] = React.useState<string | null>(null)

  const [editorOpen, setEditorOpen] = React.useState(
    () => searchParams.get("new") === "1"
  )
  const [editorSession, setEditorSession] = React.useState(1)
  const [editingEntry, setEditingEntry] = React.useState<TotpEntry | null>(null)

  const [inspectOpen, setInspectOpen] = React.useState(false)
  const [inspectId, setInspectId] = React.useState<string | null>(null)

  const [bulkDeleteIds, setBulkDeleteIds] = React.useState<string[]>([])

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
      if (onlyFavorites && !t.favorite) return false
      if (tagFilter && !t.tags.includes(tagFilter)) return false
      if (!needle) return true
      return (
        t.issuer.toLowerCase().includes(needle) ||
        t.account.toLowerCase().includes(needle) ||
        t.tags.some((tag) => tag.toLowerCase().includes(needle))
      )
    })
  }, [totps, queryText, tagFilter, onlyFavorites])

  const activeFilters =
    (queryText.trim() ? 1 : 0) + (tagFilter ? 1 : 0) + (onlyFavorites ? 1 : 0)
  const rowIds = React.useMemo(() => filtered.map((r) => r.id), [filtered])
  const selection = useRowSelection({
    resetKey: `${queryText}|${tagFilter}|${onlyFavorites}`,
    rowIds,
  })

  const inspectEntry = React.useMemo(
    () => totps.find((t) => t.id === inspectId) ?? null,
    [totps, inspectId]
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

  function openInspect(entry: TotpEntry) {
    setInspectId(entry.id)
    setInspectOpen(true)
  }

  const columns = React.useMemo<Columns<TotpEntry>>(
    () => [
      {
        accessorKey: "issuer",
        header: "Issuer",
        meta: { priority: 1, minWidth: 220, grow: 1.4 },
        cell: ({ row }) => {
          const item = row.original
          return (
            <NameLine secondary={item.account || undefined}>
              {item.issuer}
            </NameLine>
          )
        },
      },
      {
        id: "code",
        header: "Code",
        enableSorting: false,
        meta: { priority: 1, width: "w-40" },
        cell: ({ row }) => {
          const live = liveCodes[row.original.id]
          return (
            <div className="flex items-center gap-2">
              <span
                className="font-mono text-sm font-medium text-foreground tabular-nums"
                translate="no"
              >
                {live?.formatted ?? "..."}
              </span>
              {live ? (
                <CopyButton
                  value={live.code}
                  label={`${row.original.issuer} code`}
                  size="icon-xs"
                />
              ) : null}
            </div>
          )
        },
      },
      {
        id: "expires",
        header: "Expires",
        enableSorting: false,
        meta: { priority: 1, width: "w-32" },
        cell: ({ row }) => {
          const item = row.original
          const live = liveCodes[item.id]
          const remaining = live?.remainingSec ?? item.period
          const warnAt = (item.period - 5) / item.period
          return (
            <Meter
              label={`${item.issuer} expiry`}
              value={item.period - remaining}
              max={item.period}
              warnAt={warnAt}
              variant="inline"
              hideLabel
              format={() => `${remaining}s`}
            />
          )
        },
      },
      {
        id: "params",
        header: "Spec",
        enableSorting: false,
        meta: { priority: 3, width: "w-36" },
        cell: ({ row }) => (
          <span
            className="font-mono text-xs text-muted-foreground tabular-nums"
            translate="no"
          >
            {row.original.algorithm} · {row.original.digits}d ·{" "}
            {row.original.period}s
          </span>
        ),
      },
      {
        id: "tags",
        header: "Tags",
        enableSorting: false,
        meta: { priority: 2, minWidth: 160, grow: 1 },
        cell: ({ row }) =>
          row.original.tags.length > 0 ? (
            <OverflowList max={3}>
              {row.original.tags.map((tag) => (
                <Tag key={tag}>{tag}</Tag>
              ))}
            </OverflowList>
          ) : (
            <span className="text-xs text-muted-foreground">-</span>
          ),
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        meta: { cellKind: "menu", priority: 1, hideable: false },
        cell: ({ row }) => {
          const item = row.original
          const live = liveCodes[item.id]
          return (
            <RowMenu
              open={menuRowId === item.id}
              onOpenChange={(open) => setMenuRowId(open ? item.id : null)}
              label={`Actions for ${item.issuer}`}
              items={[
                {
                  label: "Copy code",
                  icon: CopyIcon,
                  disabled: !live,
                  onSelect: () => {
                    if (live) return copySecret(live.code, "TOTP code")
                  },
                },
                {
                  label: "Inspect secret and URI",
                  icon: EyeIcon,
                  onSelect: () => openInspect(item),
                },
                {
                  label: "Edit",
                  icon: PencilIcon,
                  separatorBefore: true,
                  onSelect: () => openEdit(item),
                },
                {
                  label: item.favorite
                    ? "Unpin from overview"
                    : "Pin to overview",
                  icon: StarIcon,
                  onSelect: async () => {
                    await upsertTotp({
                      ...item,
                      favorite: !item.favorite,
                    })
                  },
                },
                {
                  label: "Delete",
                  icon: Trash2Icon,
                  destructive: {
                    title: `Deleted "${item.issuer}"`,
                    onUndo: () => {
                      void upsertTotp(item)
                    },
                  },
                  onSelect: () => deleteTotps([item.id]),
                },
              ]}
            />
          )
        },
      },
    ],
    [liveCodes, menuRowId, copySecret, upsertTotp, deleteTotps]
  )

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

      <DataTable
        data={filtered}
        columns={columns}
        getRowId={(row) => row.id}
        pageSizeKey="vault-authenticator"
        urlState
        initialSorting={[{ id: "issuer", desc: false }]}
        selection={selection}
        selectionNoun={{ one: "TOTP key", other: "TOTP keys" }}
        rowEvents={(row) =>
          rowMenuOpeners((open) => setMenuRowId(open ? row.id : null))
        }
        bulkActions={(ids) => (
          <BulkButton
            destructive
            icon={<Trash2Icon aria-hidden />}
            onClick={() => setBulkDeleteIds([...ids])}
          >
            Delete ({ids.length})
          </BulkButton>
        )}
        filters={
          <FilterBar
            active={activeFilters}
            onClear={() => {
              setQueryText("")
              setTagFilter("")
              setOnlyFavorites(false)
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
            <FilterToggle
              checked={onlyFavorites}
              onCheckedChange={setOnlyFavorites}
            >
              Pinned
            </FilterToggle>
          </FilterBar>
        }
        empty={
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
        }
      />

      <TotpEditorDialog
        open={editorOpen}
        session={editorSession}
        entry={editingEntry}
        onOpenChange={setEditorOpen}
        onSave={async (data) => {
          await upsertTotp(data)
        }}
      />

      <TotpInspectDialog
        open={inspectOpen}
        entry={inspectEntry}
        liveCode={inspectEntry ? liveCodes[inspectEntry.id] : undefined}
        onOpenChange={setInspectOpen}
        onEdit={(item) => openEdit(item)}
      />

      <ConfirmDialog
        open={bulkDeleteIds.length > 0}
        onOpenChange={(open) => {
          if (!open) setBulkDeleteIds([])
        }}
        title={`Delete ${bulkDeleteIds.length} TOTP keys?`}
        description="Removed TOTP keys can still be recovered from an encrypted server revision snapshot."
        action="Delete TOTP keys"
        destructive
        onConfirm={async () => {
          const ids = [...bulkDeleteIds]
          await deleteTotps(ids)
          selection.set(selection.ids.filter((id) => !ids.includes(id)))
          setBulkDeleteIds([])
          toast.add({
            title: `Deleted ${ids.length} TOTP keys`,
            type: "success",
          })
        }}
      />
    </>
  )
}
