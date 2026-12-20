"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import {
  CopyIcon,
  EyeIcon,
  KeyRoundIcon,
  PencilIcon,
  PlusIcon,
  StarIcon,
  Trash2Icon,
} from "lucide-react"

import { BulkButton } from "@/components/kit/bulk-bar"
import { ConfirmDialog } from "@/components/kit/confirm-dialog"
import { CutText } from "@/components/kit/cut-text"
import { DataTable, type Columns } from "@/components/kit/data-table"
import { FilterBar, FilterField, FilterToggle } from "@/components/kit/filter-bar"
import { NameLine } from "@/components/kit/name-line"
import { OverflowList } from "@/components/kit/overflow-list"
import { PageHeader } from "@/components/kit/page-header"
import { RowMenu, rowMenuOpeners } from "@/components/kit/row-menu"
import { SearchInput } from "@/components/kit/search-input"
import { SelectField } from "@/components/kit/select-field"
import { EmptyState, NoMatches } from "@/components/kit/states"
import { Tag } from "@/components/kit/tag"
import { Time } from "@/components/kit/time"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { useRowSelection } from "@/hooks/use-row-selection"
import type { CredentialEntry } from "@/lib/crypto/vault-schema"
import { useSecretCopy } from "@/lib/use-clipboard-clear"
import { useVault } from "@/lib/vault-store"

import {
  CredentialEditorDialog,
  CredentialInspectDialog,
} from "./credential-dialog"

export function CredentialsScreen() {
  const searchParams = useSearchParams()
  const { payload, upsertCredential, deleteCredentials } = useVault()
  const copySecret = useSecretCopy()

  const credentials = React.useMemo(
    () => payload?.credentials ?? [],
    [payload]
  )

  const [queryText, setQueryText] = React.useState(
    () => searchParams.get("q") ?? ""
  )
  const [tagFilter, setTagFilter] = React.useState<string>("")
  const [onlyFavorites, setOnlyFavorites] = React.useState(false)
  const [menuRowId, setMenuRowId] = React.useState<string | null>(null)

  const [editorOpen, setEditorOpen] = React.useState(
    () => searchParams.get("new") === "1"
  )
  const [editorSession, setEditorSession] = React.useState(1)
  const [editingEntry, setEditingEntry] =
    React.useState<CredentialEntry | null>(null)

  const [inspectOpen, setInspectOpen] = React.useState(false)
  const [inspectEntry, setInspectEntry] =
    React.useState<CredentialEntry | null>(null)

  const [bulkDeleteIds, setBulkDeleteIds] = React.useState<string[]>([])

  const allTags = React.useMemo(() => {
    const set = new Set<string>()
    for (const c of credentials) {
      for (const t of c.tags) set.add(t)
    }
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [credentials])

  const filtered = React.useMemo(() => {
    const needle = queryText.trim().toLowerCase()
    return credentials.filter((c) => {
      if (onlyFavorites && !c.favorite) return false
      if (tagFilter && !c.tags.includes(tagFilter)) return false
      if (!needle) return true
      return (
        c.title.toLowerCase().includes(needle) ||
        c.username.toLowerCase().includes(needle) ||
        c.url.toLowerCase().includes(needle) ||
        c.tags.some((t) => t.toLowerCase().includes(needle))
      )
    })
  }, [credentials, queryText, tagFilter, onlyFavorites])

  const activeFilters =
    (queryText.trim() ? 1 : 0) + (tagFilter ? 1 : 0) + (onlyFavorites ? 1 : 0)
  const rowIds = React.useMemo(() => filtered.map((r) => r.id), [filtered])
  const selection = useRowSelection({
    resetKey: `${queryText}|${tagFilter}|${onlyFavorites}`,
    rowIds,
  })

  function openCreate() {
    setEditingEntry(null)
    setEditorSession((n) => n + 1)
    setEditorOpen(true)
  }

  function openEdit(entry: CredentialEntry) {
    setEditingEntry(entry)
    setEditorSession((n) => n + 1)
    setEditorOpen(true)
  }

  function openInspect(entry: CredentialEntry) {
    setInspectEntry(entry)
    setInspectOpen(true)
  }

  const columns = React.useMemo<Columns<CredentialEntry>>(
    () => [
      {
        accessorKey: "title",
        header: "Title",
        meta: { priority: 1, minWidth: 220, grow: 1.5 },
        cell: ({ row }) => {
          const item = row.original
          return (
            <NameLine secondary={item.favorite ? "Pinned" : undefined}>
              {item.title}
            </NameLine>
          )
        },
      },
      {
        accessorKey: "username",
        header: "Username",
        meta: { priority: 1, minWidth: 180, grow: 1 },
        cell: ({ row }) => (
          <CutText
            className="font-mono text-xs text-muted-foreground"
            translate="no"
          >
            {row.original.username || "-"}
          </CutText>
        ),
      },
      {
        accessorKey: "url",
        header: "URL",
        meta: { priority: 3, minWidth: 160, grow: 1 },
        cell: ({ row }) => {
          const raw = row.original.url
          if (!raw)
            return <span className="text-xs text-muted-foreground">-</span>
          let display = raw
          try {
            display = new URL(raw).hostname
          } catch {
            // keep raw string
          }
          return (
            <CutText className="text-xs text-muted-foreground" text={raw}>
              {display}
            </CutText>
          )
        },
      },
      {
        id: "tags",
        header: "Tags",
        enableSorting: false,
        meta: { priority: 2, minWidth: 180, grow: 1 },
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
        accessorKey: "updated_at",
        header: "Updated",
        meta: { priority: 2, width: "w-32", align: "end" },
        cell: ({ row }) => <Time iso={row.original.updated_at} mode="ago" />,
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        meta: { cellKind: "menu", priority: 1, hideable: false },
        cell: ({ row }) => {
          const item = row.original
          return (
            <RowMenu
              open={menuRowId === item.id}
              onOpenChange={(open) => setMenuRowId(open ? item.id : null)}
              label={`Actions for ${item.title}`}
              items={[
                {
                  label: "Inspect",
                  icon: EyeIcon,
                  onSelect: () => openInspect(item),
                },
                {
                  label: "Copy password",
                  icon: CopyIcon,
                  onSelect: () => copySecret(item.password, "password"),
                },
                ...(item.username
                  ? [
                      {
                        label: "Copy username",
                        icon: CopyIcon,
                        onSelect: () => copySecret(item.username, "username"),
                      },
                    ]
                  : []),
                {
                  label: "Edit",
                  icon: PencilIcon,
                  separatorBefore: true,
                  onSelect: () => openEdit(item),
                },
                {
                  label: item.favorite ? "Unpin favorite" : "Pin favorite",
                  icon: StarIcon,
                  onSelect: async () => {
                    await upsertCredential({
                      ...item,
                      favorite: !item.favorite,
                    })
                  },
                },
                {
                  label: "Delete",
                  icon: Trash2Icon,
                  destructive: {
                    title: `Deleted "${item.title}"`,
                    onUndo: () => {
                      void upsertCredential(item)
                    },
                  },
                  onSelect: () => deleteCredentials([item.id]),
                },
              ]}
            />
          )
        },
      },
    ],
    [menuRowId, copySecret, upsertCredential, deleteCredentials]
  )

  return (
    <>
      <PageHeader
        title="Credentials"
        actions={
          <Button onClick={openCreate}>
            <PlusIcon aria-hidden />
            New credential
          </Button>
        }
      />

      <DataTable
        data={filtered}
        columns={columns}
        getRowId={(row) => row.id}
        pageSizeKey="vault-credentials"
        urlState
        initialSorting={[{ id: "title", desc: false }]}
        selection={selection}
        selectionNoun={{ one: "credential", other: "credentials" }}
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
                aria-label="Search credentials"
                placeholder="Search title, username, URL, tag..."
                value={queryText}
                onChange={setQueryText}
              />
            }
          >
            {allTags.length > 0 ? (
              <FilterField
                id="cred-tag"
                label="Tag"
                active={Boolean(tagFilter)}
                onClear={() => setTagFilter("")}
              >
                <SelectField
                  id="cred-tag"
                  labelledBy="cred-tag-label"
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
            <NoMatches what="credentials" />
          ) : (
            <EmptyState
              icon={KeyRoundIcon}
              title="No credentials yet"
              description="Add your first encrypted login or secret to the vault."
              action={
                <Button onClick={openCreate}>
                  <PlusIcon aria-hidden />
                  New credential
                </Button>
              }
            />
          )
        }
      />

      <CredentialEditorDialog
        open={editorOpen}
        session={editorSession}
        entry={editingEntry}
        onOpenChange={setEditorOpen}
        onSave={async (data) => {
          await upsertCredential(data)
        }}
      />

      <CredentialInspectDialog
        open={inspectOpen}
        entry={inspectEntry}
        onOpenChange={setInspectOpen}
        onEdit={(item) => openEdit(item)}
      />

      <ConfirmDialog
        open={bulkDeleteIds.length > 0}
        onOpenChange={(open) => {
          if (!open) setBulkDeleteIds([])
        }}
        title={`Delete ${bulkDeleteIds.length} credentials?`}
        description="Removed credentials can still be recovered from an encrypted server revision snapshot."
        action="Delete credentials"
        destructive
        onConfirm={async () => {
          const ids = [...bulkDeleteIds]
          await deleteCredentials(ids)
          selection.set(selection.ids.filter((id) => !ids.includes(id)))
          setBulkDeleteIds([])
          toast.add({
            title: `Deleted ${ids.length} credentials`,
            type: "success",
          })
        }}
      />
    </>
  )
}
