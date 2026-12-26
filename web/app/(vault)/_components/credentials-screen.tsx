"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import {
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

import { CardList, type CardSort } from "@/components/kit/card-list"
import { CutText } from "@/components/kit/cut-text"
import { FactLine } from "@/components/kit/fact-line"
import { FilterBar, FilterField } from "@/components/kit/filter-bar"
import { MultiSelect } from "@/components/kit/multi-select"
import { PageHeader } from "@/components/kit/page-header"
import { RowMenu } from "@/components/kit/row-menu"
import { SearchInput } from "@/components/kit/search-input"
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
import { clearSearchParam } from "@/hooks/use-search-state"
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
import { useHeldPlace } from "./use-held-place"
import { useVaultNotices } from "./use-vault-notices"

const PASSWORD_AUTO_MASK_MS = 15_000

/** The list opens by title; a choice says what comes first instead. */
const SORTS: readonly CardSort<CredentialEntry>[] = [
  { id: "title", label: "Title", value: (entry) => entry.title },
  {
    id: "updated",
    label: "Updated",
    value: (entry) => entry.updated_at,
    first: "desc",
  },
]
const byWords = (a: string, b: string) =>
  a.localeCompare(b, "en", { numeric: true })

function hostOf(raw: string): string | null {
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    return parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname
  } catch {
    return raw
  }
}

/** A row without a value: as high as one with it, and nothing to press. */
function NotSet({ label }: { label: string }) {
  return (
    <div className="space-y-0.5 px-(--card-spacing) py-2">
      <span className="block text-xs leading-4 text-muted-foreground">
        {label}
      </span>
      <CutText className="block text-sm leading-5 text-muted-foreground" />
    </div>
  )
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
  // A label takes the place of a button's text, so the value describes it.
  const usernameId = React.useId()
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
    <Card className="min-w-0" data-entry={entry.id}>
      <CardHeader>
        <div className="flex min-w-0 items-center gap-3">
          <EntryIcon name={entry.title} url={entry.url} />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <CardTitle as="h2" className="min-w-0">
              <CutText className="block">{entry.title}</CutText>
            </CardTitle>
            {/* An address that leaves no room for the date has the whole line. */}
            <FactLine
              className="leading-4 text-muted-foreground *:align-top"
              facts={[
                ...(host
                  ? [
                      <CutText key="host" className="block" translate="no">
                        {host}
                      </CutText>,
                    ]
                  : []),
                <Time key="updated" iso={entry.updated_at} mode="ago" />,
              ]}
            />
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
              aria-describedby={usernameId}
              onClick={() =>
                void handleCopy("user", entry.username, "username")
              }
              className="group/row flex w-full cursor-pointer items-center justify-between gap-1.5 px-(--card-spacing) py-2 text-left transition-colors hover:bg-table-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
            >
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="block text-xs leading-4 text-muted-foreground">
                  Username
                </span>
                <CutText
                  id={usernameId}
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
            <NotSet label="Username" />
          )}

          {/* Password row: full-row click-to-copy when masked; selectable/scrollable
              span with sibling Eye + Copy icon buttons when revealed (0px shift). */}
          {entry.password ? (
            <div className="relative">
              {revealed ? (
                <div className="flex w-full items-center justify-between gap-1.5 px-(--card-spacing) py-2">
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
                              void handleCopy(
                                "pass",
                                entry.password,
                                "password"
                              )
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
                  className="group/row flex w-full cursor-pointer items-center justify-between gap-1.5 px-(--card-spacing) py-2 text-left transition-colors hover:bg-table-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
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
          ) : (
            <NotSet label="Password" />
          )}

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
  const { payload, upsertCredential, deleteCredentials, restoreCredential } =
    useVault()
  const { tellFailure, tellDeleted } = useVaultNotices()
  const copySecret = useSecretCopy()
  const place = useHeldPlace()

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

  const filtered = React.useMemo(() => {
    const list = searchEntries(credentials, filters.q, credentialTexts).filter(
      (c) =>
        selectedTags.length === 0 ||
        selectedTags.some((t) => c.tags.includes(t))
    )
    return [...list].sort((a, b) => {
      if (a.id === filters.first) return -1
      if (b.id === filters.first) return 1
      return byWords(a.title, b.title) || byWords(a.username, b.username)
    })
  }, [credentials, filters.q, filters.first, selectedTags])

  const activeFilters =
    (filters.q.trim() ? 1 : 0) + (selectedTags.length > 0 ? 1 : 0)

  const nameOf = (entry: CredentialEntry) => entry.title

  async function remove(target: CredentialEntry) {
    const toNeighbour = place.hold(target.id)
    const [taken = target] = await deleteCredentials([target.id])
    toNeighbour()
    tellDeleted(nameOf(taken), () => restoreCredential(taken))
  }

  async function handleDeleteCredential(target: CredentialEntry) {
    try {
      await remove(target)
    } catch (caught) {
      tellFailure(`Could not delete "${nameOf(target)}"`, caught)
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
          description="Add your first login."
          action={
            <Button onClick={openCreate}>
              <PlusIcon data-icon="inline-start" aria-hidden />
              New credential
            </Button>
          }
        />
      ) : (
        <CardList
          // Opened afresh, or by a pick in the palette that stands first: at
          // page 1 and in the opening order.
          key={filters.opened}
          label="Credentials"
          rows={filtered}
          getRowId={(entry) => entry.id}
          filterKey={JSON.stringify([filters.q, selectedTags, filters.first])}
          sorts={SORTS}
          pageSizeKey="vault-credentials"
          noun="credential"
          steady={false}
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
        onSave={upsertCredential}
        onDelete={remove}
        focusAfterDelete={place.neighbour}
      />
    </>
  )
}
