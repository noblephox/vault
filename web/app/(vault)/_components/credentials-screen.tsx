"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import {
  CheckIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  GlobeIcon,
  KeyRoundIcon,
  PencilIcon,
  PlusIcon,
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
import { Time } from "@/components/kit/time"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import type { CredentialEntry } from "@/lib/crypto/vault-schema"
import { useSecretCopy } from "@/lib/use-clipboard-clear"
import { useVault } from "@/lib/vault-store"

import { CredentialEditorDialog } from "./credential-dialog"

function hostOf(raw: string): string | null {
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    return parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname
  } catch {
    return raw
  }
}

function CredentialCard({
  entry,
  onEdit,
  onCopy,
  onDelete,
  onUndoDelete,
}: {
  entry: CredentialEntry
  onEdit: (entry: CredentialEntry) => void
  onCopy: (value: string, label: string) => Promise<void>
  onDelete: (entry: CredentialEntry) => Promise<void>
  onUndoDelete: (entry: CredentialEntry) => void
}) {
  const [revealed, setRevealed] = React.useState(false)
  const [copiedField, setCopiedField] = React.useState<"user" | "pass" | null>(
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

  const host = hostOf(entry.url)

  async function handleCopy(
    field: "user" | "pass",
    value: string,
    label: string
  ) {
    try {
      await onCopy(value, label)
      setCopiedField(field)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedField(null)
        copyTimerRef.current = null
      }, 1500)
    } catch {
      // Clipboard error handled gracefully.
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="min-w-0">
          <CardTitle as="h2" className="truncate">
            {entry.title}
          </CardTitle>
          {host ? (
            <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
              <GlobeIcon className="size-3 shrink-0" aria-hidden />
              <CutText
                className="text-xs text-muted-foreground"
                translate="no"
              >
                {host}
              </CutText>
            </div>
          ) : null}
        </div>
        <CardAction>
          <RowMenu
            label={`Actions for ${entry.title}`}
            items={[
              {
                label: "Edit",
                icon: PencilIcon,
                onSelect: () => onEdit(entry),
              },
              {
                label: "Copy password",
                icon: CopyIcon,
                onSelect: () => onCopy(entry.password, "password"),
              },
              ...(entry.username
                ? [
                    {
                      label: "Copy username",
                      icon: CopyIcon,
                      onSelect: () => onCopy(entry.username, "username"),
                    },
                  ]
                : []),
              ...(entry.url
                ? [
                    {
                      label: "Copy URL",
                      icon: CopyIcon,
                      onSelect: () => onCopy(entry.url, "URL"),
                    },
                  ]
                : []),
              {
                label: "Delete",
                icon: Trash2Icon,
                destructive: {
                  title: `Deleted "${entry.title}"`,
                  onUndo: () => onUndoDelete(entry),
                },
                onSelect: () => onDelete(entry),
              },
            ]}
          />
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          {entry.username ? (
            <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted px-2.5 py-1.5">
              <div className="min-w-0 flex-1">
                <div className="text-xs text-muted-foreground">Username</div>
                <CutText
                  className="font-mono text-xs text-foreground"
                  translate="no"
                >
                  {entry.username}
                </CutText>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Copy ${entry.title} username`}
                onClick={() =>
                  void handleCopy("user", entry.username, "username")
                }
              >
                {copiedField === "user" ? (
                  <CheckIcon className="text-ok-icon" aria-hidden />
                ) : (
                  <CopyIcon aria-hidden />
                )}
              </Button>
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted px-2.5 py-1.5">
            <div className="min-w-0 flex-1">
              <div className="text-xs text-muted-foreground">Password</div>
              <CutText
                className="font-mono text-xs text-foreground"
                translate="no"
              >
                {revealed ? entry.password : "••••••••••••"}
              </CutText>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={
                  revealed
                    ? `Hide ${entry.title} password`
                    : `Show ${entry.title} password`
                }
                aria-pressed={revealed}
                onClick={() => setRevealed((v) => !v)}
              >
                {revealed ? (
                  <EyeOffIcon aria-hidden />
                ) : (
                  <EyeIcon aria-hidden />
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Copy ${entry.title} password`}
                onClick={() =>
                  void handleCopy("pass", entry.password, "password")
                }
              >
                {copiedField === "pass" ? (
                  <CheckIcon className="text-ok-icon" aria-hidden />
                ) : (
                  <CopyIcon aria-hidden />
                )}
              </Button>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            {entry.tags.length > 0 ? (
              <OverflowList max={3} noun="tags">
                {entry.tags.map((tag) => (
                  <Tag key={tag}>{tag}</Tag>
                ))}
              </OverflowList>
            ) : null}
          </div>
          <Time
            iso={entry.updated_at}
            mode="ago"
            className="shrink-0 text-xs text-muted-foreground"
          />
        </div>
      </CardContent>
    </Card>
  )
}

export function CredentialsScreen() {
  const searchParams = useSearchParams()
  const { payload, upsertCredential, deleteCredentials } = useVault()
  const copySecret = useSecretCopy()

  const credentials = React.useMemo(
    () =>
      [...(payload?.credentials ?? [])].sort((a, b) =>
        a.title.localeCompare(b.title)
      ),
    [payload]
  )

  const [queryText, setQueryText] = React.useState(
    () => searchParams.get("q") ?? ""
  )
  const [tagFilter, setTagFilter] = React.useState("")

  const [editorOpen, setEditorOpen] = React.useState(
    () => searchParams.get("new") === "1"
  )
  const [editorSession, setEditorSession] = React.useState(1)
  const [editingEntry, setEditingEntry] =
    React.useState<CredentialEntry | null>(null)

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
      if (tagFilter && !c.tags.includes(tagFilter)) return false
      if (!needle) return true
      return (
        c.title.toLowerCase().includes(needle) ||
        c.username.toLowerCase().includes(needle) ||
        c.url.toLowerCase().includes(needle) ||
        c.tags.some((t) => t.toLowerCase().includes(needle))
      )
    })
  }, [credentials, queryText, tagFilter])

  const activeFilters = (queryText.trim() ? 1 : 0) + (tagFilter ? 1 : 0)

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

      {credentials.length === 0 ? (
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
      ) : (
        <Filtered
          by={
            <FilterBar
              active={activeFilters}
              onClear={() => {
                setQueryText("")
                setTagFilter("")
              }}
              search={
                <SearchInput
                  aria-label="Search credentials"
                  placeholder="Search credentials..."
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
            </FilterBar>
          }
        >
          {filtered.length === 0 ? (
            <NoMatches what="credentials" />
          ) : (
            <CardGrid density="entries" cols={3}>
              {filtered.map((entry) => (
                <CredentialCard
                  key={entry.id}
                  entry={entry}
                  onEdit={openEdit}
                  onCopy={copySecret}
                  onDelete={(target) => deleteCredentials([target.id])}
                  onUndoDelete={(target) => {
                    void upsertCredential(target)
                  }}
                />
              ))}
            </CardGrid>
          )}
        </Filtered>
      )}

      <CredentialEditorDialog
        open={editorOpen}
        session={editorSession}
        entry={editingEntry}
        onOpenChange={setEditorOpen}
        onSave={async (data) => {
          await upsertCredential(data)
        }}
        onDelete={async (target) => {
          await deleteCredentials([target.id])
        }}
      />
    </>
  )
}
