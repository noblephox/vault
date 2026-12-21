"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import {
  ArrowUpDownIcon,
  CopyIcon,
  ExternalLinkIcon,
  EyeIcon,
  EyeOffIcon,
  KeyRoundIcon,
  PencilIcon,
  PlusIcon,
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
import { Time } from "@/components/kit/time"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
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
import { ApiError } from "@/lib/api"
import type { CredentialEntry } from "@/lib/crypto/vault-schema"
import { plural } from "@/lib/format"
import { safeExternalUrl } from "@/lib/safe-href"
import { rankTags } from "@/lib/tag-suggestions"
import { toastUndo } from "@/components/kit/undo-toast"
import { useSecretCopy } from "@/lib/use-clipboard-clear"
import { describeVaultError, useVault } from "@/lib/vault-store"

import { CopyStateIcon } from "./copy-state-icon"
import { CredentialEditorDialog } from "./credential-dialog"
import { EntryIcon } from "./entry-icon"
import { EntryFooter } from "./entry-footer"

const PASSWORD_AUTO_MASK_MS = 15_000

const SORT_OPTIONS = [
  { value: "name", label: "Name A-Z" },
  { value: "updated", label: "Recently updated" },
]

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
}: {
  entry: CredentialEntry
  onEdit: (entry: CredentialEntry) => void
  onCopy: (value: string, label: string) => Promise<boolean>
  onDelete: (entry: CredentialEntry) => Promise<void>
}) {
  const [revealed, setRevealed] = React.useState(false)
  const [revealSecondsLeft, setRevealSecondsLeft] = React.useState(
    Math.round(PASSWORD_AUTO_MASK_MS / 1000)
  )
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

  React.useEffect(() => {
    if (!revealed) return
    const totalSec = Math.round(PASSWORD_AUTO_MASK_MS / 1000)
    const expiresAt = Date.now() + PASSWORD_AUTO_MASK_MS

    const id = window.setInterval(() => {
      const left = Math.ceil((expiresAt - Date.now()) / 1000)
      if (left <= 0) {
        setRevealed(false)
        setRevealSecondsLeft(totalSec)
        window.clearInterval(id)
      } else {
        setRevealSecondsLeft(left)
      }
    }, 250)

    return () => {
      window.clearInterval(id)
    }
  }, [revealed])

  const host = hostOf(entry.url)
  const externalHref = safeExternalUrl(entry.url)
  const hasNotes = entry.notes.trim().length > 0

  function toggleReveal() {
    setRevealSecondsLeft(Math.round(PASSWORD_AUTO_MASK_MS / 1000))
    setRevealed((prev) => !prev)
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
    <Card>
      <CardHeader>
        <div className="flex min-w-0 items-center gap-3">
          <EntryIcon name={entry.title} url={entry.url} />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <CardTitle as="h2" className="min-w-0">
              <CutText className="block">{entry.title}</CutText>
            </CardTitle>
            <div className="flex min-w-0 items-center gap-1.5 text-xs leading-4 text-muted-foreground">
              {host ? (
                <>
                  <CutText className="min-w-0" translate="no">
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
            </div>
          </div>
        </div>
        <CardAction className="-mr-1.5">
          <div className="flex items-center gap-0.5 pointer-coarse:gap-2">
            {externalHref && host ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-muted-foreground hover:text-foreground"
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
              size="icon-sm"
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
                  destructive: "dialog",
                  onSelect: () => onDelete(entry),
                },
              ]}
            />
          </div>
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col">
        {/* Full-bleed rows: labels start on the header's left edge and every
            trailing icon shares the RowMenu's column (24px from the edge). */}
        <div className="-mx-(--card-spacing) -mb-(--card-spacing) flex flex-1 flex-col divide-y divide-border border-t border-border">
          {entry.username ? (
            <button
              type="button"
              aria-label={`Copy ${entry.title} username`}
              onClick={() =>
                void handleCopy("user", entry.username, "username")
              }
              className="group/row flex w-full cursor-pointer items-center justify-between gap-1.5 py-2 pr-2.5 pl-4 text-left transition-colors hover:bg-control-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
            >
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="block text-xs leading-4 text-muted-foreground">
                  Username
                </span>
                <CutText
                  className="block font-mono text-sm leading-5 font-medium text-foreground"
                  translate="no"
                >
                  {entry.username}
                </CutText>
              </span>
              <span className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors group-hover/row:text-foreground">
                <CopyStateIcon copied={copiedField === "user"} />
              </span>
            </button>
          ) : null}

          {/* Password row: full-row click-to-copy when masked; selectable/scrollable
              span with sibling Eye + Copy icon buttons when revealed (0px shift). */}
          <div className="relative">
            {revealed ? (
              <div className="flex w-full items-center justify-between gap-1.5 py-2 pr-2.5 pl-4">
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="flex items-center gap-1.5 text-xs leading-4 text-muted-foreground">
                    <span>Password</span>
                    <span className="text-xs text-warn-label tabular-nums">
                      · {revealSecondsLeft}s
                    </span>
                  </span>
                  <span
                    className="block overflow-x-auto font-mono text-sm leading-5 font-medium whitespace-nowrap text-foreground select-text"
                    translate="no"
                  >
                    {entry.password}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-0.5 pointer-coarse:gap-2.5">
                  <span aria-hidden className="size-7 shrink-0" />
                  <Tooltip>
                    <TooltipTrigger
                      closeOnClick={false}
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="text-muted-foreground hover:text-foreground"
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
                </span>
              </div>
            ) : (
              <button
                type="button"
                aria-label={`Copy ${entry.title} password`}
                onClick={() =>
                  void handleCopy("pass", entry.password, "password")
                }
                className="group/row flex w-full cursor-pointer items-center justify-between gap-1.5 py-2 pr-2.5 pl-4 text-left transition-colors hover:bg-control-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
              >
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="flex items-center gap-1.5 text-xs leading-4 text-muted-foreground">
                    <span>Password</span>
                  </span>
                  <span
                    className="block font-mono text-sm leading-5 font-medium text-foreground"
                    translate="no"
                  >
                    ••••••••••••
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-0.5 pointer-coarse:gap-2.5">
                  <span aria-hidden className="size-7 shrink-0" />
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors group-hover/row:text-foreground">
                    <CopyStateIcon copied={copiedField === "pass"} />
                  </span>
                </span>
              </button>
            )}
            <div className="absolute top-1/2 right-10 -translate-y-1/2 pointer-coarse:right-12">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="text-muted-foreground hover:text-foreground"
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
            </div>
          </div>

          {entry.tags.length > 0 || hasNotes ? (
            <EntryFooter
              className="mt-auto py-1.5 pr-2.5 pl-4"
              name={entry.title}
              tags={entry.tags}
              notes={entry.notes}
            />
          ) : null}
        </div>
        <span className="sr-only" aria-live="polite">
          {copiedField === "user"
            ? `Copied ${entry.title} username`
            : copiedField === "pass"
              ? `Copied ${entry.title} password`
              : ""}
        </span>
      </CardContent>
    </Card>
  )
}

export function CredentialsScreen() {
  const searchParams = useSearchParams()
  const [params, setParams, resetFilters] = useSearchState({
    q: "",
    tags: "",
    sort: "name",
  })
  const { payload, upsertCredential, deleteCredentials, reloadVault } =
    useVault()
  const copySecret = useSecretCopy()

  const credentials = React.useMemo(() => payload?.credentials ?? [], [payload])

  const [editorOpen, setEditorOpen] = React.useState(false)
  const [editorSession, setEditorSession] = React.useState(1)
  const [editingEntry, setEditingEntry] =
    React.useState<CredentialEntry | null>(null)

  const tagCounts = React.useMemo(() => {
    const counts = new Map<string, number>()
    for (const c of credentials) {
      for (const t of new Set(c.tags)) {
        counts.set(t, (counts.get(t) ?? 0) + 1)
      }
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [credentials])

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

  // Drop stale tag query tokens when entries holding them are removed.
  React.useEffect(() => {
    const cleaned = selectedTags.join(",")
    if (params.tags !== cleaned) {
      setParams({ tags: cleaned })
    }
  }, [params.tags, selectedTags, setParams])

  // Dialog tag suggestions: most used first (lib/tag-suggestions.ts).
  const rankedTags = React.useMemo(
    () => rankTags(credentials.map((e) => e.tags)),
    [credentials]
  )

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

  const sortMode = params.sort === "updated" ? "updated" : "name"

  const filtered = React.useMemo(() => {
    const needle = params.q.trim().toLowerCase()
    const list = credentials.filter((c) => {
      if (
        selectedTags.length > 0 &&
        !selectedTags.some((t) => c.tags.includes(t))
      ) {
        return false
      }
      if (!needle) return true
      return (
        c.title.toLowerCase().includes(needle) ||
        c.username.toLowerCase().includes(needle) ||
        c.url.toLowerCase().includes(needle) ||
        c.notes.toLowerCase().includes(needle) ||
        c.tags.some((t) => t.toLowerCase().includes(needle))
      )
    })
    return [...list].sort((a, b) => {
      if (sortMode === "updated") {
        const cmp = b.updated_at.localeCompare(a.updated_at)
        if (cmp !== 0) return cmp
      }
      const byTitle = a.title.localeCompare(b.title)
      if (byTitle !== 0) return byTitle
      return a.username.localeCompare(b.username)
    })
  }, [credentials, params.q, selectedTags, sortMode])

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

  const handleRestoreCredential = React.useCallback(
    async (target: CredentialEntry) => {
      try {
        await upsertCredential({
          id: target.id,
          title: target.title,
          username: target.username,
          password: target.password,
          url: target.url,
          notes: target.notes,
          tags: target.tags,
          favorite: target.favorite,
          created_at: target.created_at,
          updated_at: target.updated_at,
        })
      } catch (caught) {
        notifyVaultMutationError(`Couldn’t restore "${target.title}"`, caught)
      }
    },
    [upsertCredential, notifyVaultMutationError]
  )

  const handleDeleteCredential = React.useCallback(
    async (target: CredentialEntry) => {
      try {
        await deleteCredentials([target.id])
        toastUndo({
          title: `Deleted "${target.title}"`,
          onUndo: () => handleRestoreCredential(target),
        })
      } catch (caught) {
        notifyVaultMutationError(`Couldn’t delete "${target.title}"`, caught)
      }
    },
    [deleteCredentials, handleRestoreCredential, notifyVaultMutationError]
  )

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

  const countLabel =
    credentials.length === 0
      ? null
      : activeFilters > 0
        ? `${filtered.length} of ${credentials.length}`
        : plural(credentials.length, "secret")

  return (
    <>
      <PageHeader
        title="Credentials"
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
              {tagCounts.length > 0 ? (
                <FilterField
                  id="cred-tag"
                  label="Tags"
                  active={selectedTags.length > 0}
                  onClear={() => setParams({ tags: "" })}
                >
                  <MultiSelect
                    id="cred-tag"
                    labelledBy="cred-tag-label"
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

              <FilterField id="cred-sort" label="Sort" active>
                <SelectField
                  id="cred-sort"
                  labelledBy="cred-sort-label"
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
            <NoMatches what="credentials" />
          ) : (
            <CardGrid cols={3} min="20rem">
              {filtered.map((entry) => (
                <CredentialCard
                  key={entry.id}
                  entry={entry}
                  onEdit={openEdit}
                  onCopy={copySecret}
                  onDelete={handleDeleteCredential}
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
        existingTags={rankedTags}
        onOpenChange={setEditorOpen}
        onExited={() => setEditingEntry(null)}
        onSave={async (data) => {
          try {
            await upsertCredential(data)
          } catch (caught) {
            if (caught instanceof ApiError && caught.status === 409) {
              notifyVaultConflict(caught)
            }
            throw caught
          }
        }}
        onDelete={async (target) => {
          try {
            await deleteCredentials([target.id])
            toastUndo({
              title: `Deleted "${target.title}"`,
              onUndo: () => handleRestoreCredential(target),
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
