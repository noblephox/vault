"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  EyeIcon,
  EyeOffIcon,
  FileTextIcon,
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
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { clearSearchParam, useSearchState } from "@/hooks/use-search-state"
import type { CredentialEntry } from "@/lib/crypto/vault-schema"
import { useSecretCopy } from "@/lib/use-clipboard-clear"
import { cn } from "@/lib/utils"
import { useVault } from "@/lib/vault-store"

import { CredentialEditorDialog } from "./credential-dialog"

const PASSWORD_AUTO_MASK_MS = 15_000

function safeExternalUrl(raw: string): string | null {
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString()
    }
    return null
  } catch {
    return null
  }
}

function hostOf(raw: string): string | null {
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    return parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname
  } catch {
    return raw
  }
}

function CopyStateIcon({ copied }: { copied: boolean }) {
  return (
    <span aria-hidden className="inline-grid place-items-center">
      <CopyIcon
        className={cn(
          "col-start-1 row-start-1 size-3.5 transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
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
  )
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
  onCopy: (value: string, label: string) => Promise<boolean>
  onDelete: (entry: CredentialEntry) => Promise<void>
  onUndoDelete: (entry: CredentialEntry) => void
}) {
  const [revealed, setRevealed] = React.useState(false)
  const [copiedField, setCopiedField] = React.useState<"user" | "pass" | null>(
    null
  )
  const copyTimerRef = React.useRef<number | null>(null)
  const maskTimerRef = React.useRef<number | null>(null)

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      if (maskTimerRef.current !== null) {
        window.clearTimeout(maskTimerRef.current)
      }
    }
  }, [])

  const host = hostOf(entry.url)
  const externalHref = safeExternalUrl(entry.url)
  const hasNotes = entry.notes.trim().length > 0

  function toggleReveal() {
    setRevealed((prev) => {
      const next = !prev
      if (maskTimerRef.current !== null) {
        window.clearTimeout(maskTimerRef.current)
        maskTimerRef.current = null
      }
      if (next) {
        maskTimerRef.current = window.setTimeout(() => {
          setRevealed(false)
          maskTimerRef.current = null
        }, PASSWORD_AUTO_MASK_MS)
      }
      return next
    })
  }

  async function handleCopy(
    field: "user" | "pass",
    value: string,
    label: string
  ) {
    const ok = await onCopy(value, label)
    if (!ok) return
    setCopiedField(field)
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedField(null)
      copyTimerRef.current = null
    }, 1600)
  }

  return (
    <Card className="flex flex-col overflow-clip">
      <CardHeader>
        <CardTitle as="h2" className="truncate">
          {entry.title}
        </CardTitle>
        <CardDescription>
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {host ? (
              <>
                <GlobeIcon className="size-3 shrink-0" aria-hidden />
                <CutText
                  className="min-w-0 text-xs text-muted-foreground"
                  translate="no"
                >
                  {host}
                </CutText>
                <span aria-hidden>·</span>
              </>
            ) : null}
            <Time
              iso={entry.updated_at}
              mode="ago"
              className="shrink-0 text-xs text-muted-foreground"
            />
          </span>
        </CardDescription>
        <CardAction>
          <div className="flex items-center gap-1">
            {externalHref && host ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      nativeButton={false}
                      render={
                        <a
                          href={externalHref}
                          target="_blank"
                          rel="noopener noreferrer"
                        />
                      }
                      aria-label={`Open ${host} in new tab`}
                    >
                      <ExternalLinkIcon aria-hidden />
                    </Button>
                  }
                />
                <TooltipContent>Open {host}</TooltipContent>
              </Tooltip>
            ) : null}
            <RowMenu
              label={`Actions for ${entry.title}`}
              items={[
                {
                  label: "Edit",
                  icon: PencilIcon,
                  onSelect: () => onEdit(entry),
                },
                ...(entry.url
                  ? [
                      {
                        label: "Copy URL",
                        icon: CopyIcon,
                        onSelect: () => {
                          void onCopy(entry.url, "URL")
                        },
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
          </div>
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col">
        <div className="flex flex-1 flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            {entry.username ? (
              <button
                type="button"
                aria-label={`Copy ${entry.title} username`}
                onClick={() =>
                  void handleCopy("user", entry.username, "username")
                }
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-border bg-control px-2.5 py-1.5 text-left transition-colors hover:bg-control-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-xs text-muted-foreground">
                    Username
                  </span>
                  <CutText
                    className="block font-mono text-xs text-foreground"
                    translate="no"
                  >
                    {entry.username}
                  </CutText>
                </span>
                <span className="flex size-6 shrink-0 items-center justify-center text-muted-foreground">
                  <CopyStateIcon copied={copiedField === "user"} />
                </span>
              </button>
            ) : null}

            {/* Option B click-to-copy row with both Eye and Copy inside the same field */}
            <div className="flex items-center gap-1 rounded-lg border border-border bg-control transition-colors hover:bg-control-hover">
              <button
                type="button"
                aria-label={`Copy ${entry.title} password`}
                onClick={() =>
                  void handleCopy("pass", entry.password, "password")
                }
                className="min-w-0 flex-1 cursor-pointer rounded-l-lg px-2.5 py-1.5 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
              >
                <span className="block text-xs text-muted-foreground">
                  Password
                </span>
                <CutText
                  className="block font-mono text-xs text-foreground"
                  translate="no"
                >
                  {revealed ? entry.password : "••••••••••••"}
                </CutText>
              </button>
              <div className="flex shrink-0 items-center gap-1 pr-1.5 pointer-coarse:gap-2">
                <Tooltip>
                  <TooltipTrigger
                    render={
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
                        onClick={toggleReveal}
                      >
                        {revealed ? (
                          <EyeOffIcon aria-hidden />
                        ) : (
                          <EyeIcon aria-hidden />
                        )}
                      </Button>
                    }
                  />
                  <TooltipContent>
                    {revealed ? "Hide password" : "Show password (15s)"}
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger
                    closeOnClick={false}
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Copy ${entry.title} password`}
                        onClick={() =>
                          void handleCopy("pass", entry.password, "password")
                        }
                      >
                        <CopyStateIcon copied={copiedField === "pass"} />
                      </Button>
                    }
                  />
                  <TooltipContent>
                    {copiedField === "pass" ? "Copied" : "Copy password"}
                  </TooltipContent>
                </Tooltip>
              </div>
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

export function CredentialsScreen() {
  const searchParams = useSearchParams()
  const [params, setParams, resetFilters] = useSearchState({ q: "", tag: "" })
  const { payload, upsertCredential, deleteCredentials } = useVault()
  const copySecret = useSecretCopy()

  const credentials = React.useMemo(
    () =>
      [...(payload?.credentials ?? [])].sort((a, b) =>
        a.title.localeCompare(b.title)
      ),
    [payload]
  )

  const [editorOpen, setEditorOpen] = React.useState(false)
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

  // Clear orphaned tag filter if the last credential holding that tag was removed.
  React.useEffect(() => {
    if (params.tag && !allTags.includes(params.tag)) {
      setParams({ tag: "" })
    }
  }, [params.tag, allTags, setParams])

  // Open create dialog when navigated via `/credentials?new=1` (e.g. from ⌘K)
  // and immediately strip `?new=1` so page reload does not re-open it.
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
    return credentials.filter((c) => {
      if (params.tag && !c.tags.includes(params.tag)) return false
      if (!needle) return true
      return (
        c.title.toLowerCase().includes(needle) ||
        c.username.toLowerCase().includes(needle) ||
        c.url.toLowerCase().includes(needle) ||
        c.notes.toLowerCase().includes(needle) ||
        c.tags.some((t) => t.toLowerCase().includes(needle))
      )
    })
  }, [credentials, params.q, params.tag])

  const activeFilters = (params.q.trim() ? 1 : 0) + (params.tag ? 1 : 0)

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
            <PlusIcon data-icon="inline-start" aria-hidden />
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
              <PlusIcon data-icon="inline-start" aria-hidden />
              New credential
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
                  aria-label="Search credentials"
                  placeholder="Search credentials..."
                  value={params.q}
                  onChange={(next) => setParams({ q: next })}
                />
              }
            >
              {allTags.length > 0 ? (
                <FilterField
                  id="cred-tag"
                  label="Tag"
                  active={Boolean(params.tag)}
                  onClear={() => setParams({ tag: "" })}
                >
                  <SelectField
                    id="cred-tag"
                    labelledBy="cred-tag-label"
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
        existingTags={allTags}
        onOpenChange={setEditorOpen}
        onExited={() => setEditingEntry(null)}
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
