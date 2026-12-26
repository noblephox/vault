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

import { CardList } from "@/components/kit/card-list"
import { CutText } from "@/components/kit/cut-text"
import { FilterBar, FilterField } from "@/components/kit/filter-bar"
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { clearSearchParam, useSearchState } from "@/hooks/use-search-state"
import type { CredentialEntry } from "@/lib/crypto/vault-schema"
import { safeExternalUrl } from "@/lib/safe-href"
import { rankTags } from "@/lib/tag-suggestions"
import {
  credentialTexts,
  searchEntries,
  useVaultFilters,
} from "@/lib/vault-filters"
import { useSecretCopy } from "@/lib/use-clipboard-clear"
import { useVault } from "@/lib/vault-store"

import { CopyStateIcon } from "./copy-state-icon"
import { CredentialEditorDialog } from "./credential-dialog"
import { EntryIcon } from "./entry-icon"
import { EntryFooter } from "./entry-footer"
import { useVaultNotices } from "./use-vault-notices"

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
    <Card className="min-w-0">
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
                      size="icon"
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
              size="icon"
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
        {/* Full-bleed rows, lit like a table's. Labels start on the header's
            left edge, and every trailing icon stands in a 32px box, hung out
            like the header's buttons, in the RowMenu's column or the link's.
            Every card has the same rows. */}
        <div className="-mx-(--card-spacing) -mb-(--card-spacing) flex flex-1 flex-col divide-y divide-(--row-divider) border-t border-(--row-divider)">
          {entry.username ? (
            <button
              type="button"
              aria-label={`Copy ${entry.title} username`}
              onClick={() =>
                void handleCopy("user", entry.username, "username")
              }
              className="group/row flex w-full cursor-pointer items-center justify-between gap-1.5 py-2 px-(--card-spacing) text-left transition-colors hover:bg-table-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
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
              <span className="-mr-1.5 flex size-8 shrink-0 items-center justify-center text-muted-foreground transition-colors group-hover/row:text-foreground">
                <CopyStateIcon copied={copiedField === "user"} />
              </span>
            </button>
          ) : (
            <div className="space-y-0.5 py-2 px-(--card-spacing)">
              <span className="block text-xs leading-4 text-muted-foreground">
                Username
              </span>
              <CutText className="block text-sm leading-5 text-muted-foreground" />
            </div>
          )}

          {/* Password row: full-row click-to-copy when masked; selectable/scrollable
              span with sibling Eye + Copy icon buttons when revealed (0px shift). */}
          <div className="relative">
            {revealed ? (
              <div className="flex w-full items-center justify-between gap-1.5 py-2 px-(--card-spacing)">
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
                <span className="-mr-1.5 flex shrink-0 items-center gap-0.5 pointer-coarse:gap-2">
                  <span aria-hidden className="size-8 shrink-0" />
                  <Tooltip>
                    <TooltipTrigger
                      closeOnClick={false}
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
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
                className="group/row flex w-full cursor-pointer items-center justify-between gap-1.5 py-2 px-(--card-spacing) text-left transition-colors hover:bg-table-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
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
                <span className="-mr-1.5 flex shrink-0 items-center gap-0.5 pointer-coarse:gap-2">
                  <span aria-hidden className="size-8 shrink-0" />
                  <span className="flex size-8 shrink-0 items-center justify-center text-muted-foreground transition-colors group-hover/row:text-foreground">
                    <CopyStateIcon copied={copiedField === "pass"} />
                  </span>
                </span>
              </button>
            )}
            <div className="absolute top-1/2 right-(--card-spacing) mr-7 -translate-y-1/2 pointer-coarse:mr-8.5">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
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

          <EntryFooter
            className="mt-auto px-(--card-spacing)"
            name={entry.title}
            tags={entry.tags}
            notes={entry.notes}
          />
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
  const [filters, setFilters, resetFilters] = useVaultFilters(
    "/credentials",
    searchParams.get("show")
  )
  const [params, setParams] = useSearchState({ sort: "name" })
  const { payload, upsertCredential, deleteCredentials, restoreCredential } =
    useVault()
  const { tellConflict, tellFailure, tellDeleted } = useVaultNotices()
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

  // A tag whose last entry is gone filters nothing.
  const selectedTags = React.useMemo(
    () => filters.tags.filter((t) => allTagNames.includes(t)),
    [filters.tags, allTagNames]
  )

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
    const list = searchEntries(credentials, filters.q, credentialTexts).filter(
      (c) =>
        selectedTags.length === 0 ||
        selectedTags.some((t) => c.tags.includes(t))
    )
    return list.sort((a, b) => {
      if (a.id === filters.first) return -1
      if (b.id === filters.first) return 1
      if (sortMode === "updated") {
        const cmp = b.updated_at.localeCompare(a.updated_at)
        if (cmp !== 0) return cmp
      }
      const byTitle = a.title.localeCompare(b.title)
      if (byTitle !== 0) return byTitle
      return a.username.localeCompare(b.username)
    })
  }, [credentials, filters.q, filters.first, selectedTags, sortMode])

  const activeFilters =
    (filters.q.trim() ? 1 : 0) + (selectedTags.length > 0 ? 1 : 0)

  const nameOf = (entry: CredentialEntry) =>
    entry.title

  async function remove(target: CredentialEntry) {
    const [taken = target] = await deleteCredentials([target.id])
    tellDeleted(nameOf(taken), () => restoreCredential(taken))
  }

  async function handleDeleteCredential(target: CredentialEntry) {
    try {
      await remove(target)
    } catch (caught) {
      tellFailure(`Couldn’t delete "${nameOf(target)}"`, caught)
    }
  }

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
        <CardList
          label="Credentials"
          rows={filtered}
          getRowId={(entry) => entry.id}
          filterKey={JSON.stringify([
            filters.q,
            selectedTags,
            sortMode,
            filters.first,
            filters.opened,
          ])}
          pageSizeKey="vault-credentials"
          noun="credential"
          cols={3}
          min="20rem"
          empty={<NoMatches what="credentials" />}
          renderCard={(entry) => (
            <CredentialCard
              entry={entry}
              onEdit={openEdit}
              onCopy={copySecret}
              onDelete={handleDeleteCredential}
            />
          )}
          filters={
            <FilterBar
              active={activeFilters}
              onClear={resetFilters}
              search={
                <SearchInput
                  aria-label="Search credentials"
                  placeholder="Search credentials..."
                  value={filters.q}
                  onChange={(next) => setFilters({ q: next })}
                />
              }
            >
              {tagCounts.length > 0 ? (
                <FilterField
                  id="cred-tag"
                  label="Tags"
                  active={selectedTags.length > 0}
                  onClear={() => setFilters({ tags: [] })}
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
                    onChange={(next) => setFilters({ tags: next })}
                  />
                </FilterField>
              ) : null}

              {/* The order the page opens with is nobody's choice. */}
              <FilterField
                id="cred-sort"
                label="Sort"
                active={sortMode !== "name"}
                onClear={() => setParams({ sort: "name" })}
              >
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
        />
      )}

      <CredentialEditorDialog
        open={editorOpen}
        session={editorSession}
        entry={editingEntry}
        entries={credentials}
        existingTags={rankedTags}
        onOpenChange={setEditorOpen}
        onExited={() => setEditingEntry(null)}
        onSave={async (data) => {
          try {
            await upsertCredential(data)
          } catch (caught) {
            tellConflict(caught)
            throw caught
          }
        }}
        onDelete={async (target) => {
          try {
            await remove(target)
          } catch (caught) {
            tellConflict(caught)
            throw caught
          }
        }}
      />
    </>
  )
}
