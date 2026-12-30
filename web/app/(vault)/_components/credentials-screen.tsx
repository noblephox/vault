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
import { FilterBar, FilterField } from "@/components/kit/filter-bar"
import { MultiSelect } from "@/components/kit/multi-select"
import { PageHeader } from "@/components/kit/page-header"
import { RowMenu } from "@/components/kit/row-menu"
import { SearchInput } from "@/components/kit/search-input"
import { EmptyState, NoMatches } from "@/components/kit/states"
import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { useIsomorphicLayoutEffect } from "@/hooks/use-isomorphic-layout-effect"
import { clearSearchParam } from "@/hooks/use-search-state"
import { assessPassphraseStrength } from "@/lib/crypto/password"
import type { CredentialEntry } from "@/lib/crypto/vault-schema"
import { NBSP } from "@/lib/format"
import { safeExternalUrl } from "@/lib/safe-href"
import { rankTags } from "@/lib/tag-suggestions"
import {
  credentialTexts,
  searchEntries,
  useVaultFilters,
} from "@/lib/vault-filters"
import { useSecretCopy } from "@/lib/use-clipboard-clear"
import { cn } from "@/lib/utils"
import { useVault } from "@/lib/vault-store"

import { CopyStateIcon } from "./copy-state-icon"
import { CredentialEditorDialog } from "./credential-dialog"
import { ENTRY_LIST, EntryCard } from "./entry-card"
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

function CredentialCard({
  entry,
  reused,
  onEdit,
  onCopy,
  onDelete,
}: {
  entry: CredentialEntry
  /** Another entry has the same password. */
  reused: boolean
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

  // A password longer than its line scrolls, which nobody sees where scrollbars
  // are hidden: its length says that there is more.
  const revealedRef = React.useRef<HTMLSpanElement>(null)
  const [revealedCut, setRevealedCut] = React.useState(false)
  useIsomorphicLayoutEffect(() => {
    const el = revealedRef.current
    setRevealedCut(el !== null && el.scrollWidth > el.clientWidth + 1)
  }, [revealed, entry.password])

  const weak = React.useMemo(
    () =>
      entry.password !== "" &&
      assessPassphraseStrength(entry.password).score <= 1,
    [entry.password]
  )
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

  // Nothing to press, so no outline.
  const none = (text: string, className?: string) => (
    <span
      className={cn(
        "flex items-center justify-center text-sm text-muted-foreground",
        className
      )}
    >
      {text}
    </span>
  )

  return (
    <EntryCard
      id={entry.id}
      name={entry.title}
      url={entry.url}
      facts={
        entry.username || host
          ? [
              ...(entry.username
                ? [
                    <CutText
                      key="user"
                      id={usernameId}
                      className="block"
                      translate="no"
                    >
                      {entry.username}
                    </CutText>,
                  ]
                : []),
              ...(host
                ? [
                    entry.username ? (
                      // Whole or not at all: half an address could be another one.
                      <span key="host" translate="no">
                        {host}
                      </span>
                    ) : (
                      <CutText key="host" className="block" translate="no">
                        {host}
                      </CutText>
                    ),
                  ]
                : []),
            ]
          : // Its button says so; the line keeps its height.
            [NBSP]
      }
      actions={
        <>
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
        </>
      }
      status={
        copiedField === "user"
          ? `Copied ${entry.title} username`
          : copiedField === "pass"
            ? `Copied ${entry.title} password`
            : ""
      }
      tags={entry.tags}
      notes={entry.notes}
      note={
        !entry.password ? null : reused || weak ? (
          <span className="text-warn-label">
            {!weak
              ? "Reused password"
              : reused
                ? "Weak, reused"
                : "Weak password"}
          </span>
        ) : null
      }
      secret={
        revealed ? (
          <>
            <span
              ref={revealedRef}
              className="min-w-0 flex-1 overflow-x-auto font-mono text-sm leading-5 font-medium whitespace-nowrap text-foreground select-text"
              translate="no"
            >
              {entry.password}
            </span>
            <span
              className={cn(
                "shrink-0 text-xs font-medium text-muted-foreground tabular-nums",
                revealSecondsLeft <= 5 && "text-warn-label"
              )}
            >
              {revealedCut ? `${entry.password.length} characters · ` : null}
              {revealSecondsLeft}s
            </span>
          </>
        ) : undefined
      }
    >
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2rem] gap-2 pointer-coarse:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.5rem]">
        {entry.username ? (
          <Button
            variant="outline"
            aria-label={`Copy ${entry.title} username`}
            aria-describedby={usernameId}
            onClick={() => void handleCopy("user", entry.username, "username")}
          >
            <CopyStateIcon copied={copiedField === "user"} />
            Username
          </Button>
        ) : (
          none("No username")
        )}
        {entry.password ? (
          <>
            <Button
              variant="outline"
              aria-label={`Copy ${entry.title} password`}
              onClick={() =>
                void handleCopy("pass", entry.password, "password")
              }
            >
              <CopyStateIcon copied={copiedField === "pass"} />
              Password
            </Button>
            <Tooltip>
              <TooltipTrigger
                closeOnClick={false}
                render={
                  <Button
                    variant="outline"
                    size="icon"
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
              <TooltipContent side="bottom">
                {revealed ? "Hide password" : "Show password (15s)"}
              </TooltipContent>
            </Tooltip>
          </>
        ) : (
          none("No password", "col-span-2")
        )}
      </div>
    </EntryCard>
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

  const uses = React.useMemo(() => {
    const counts = new Map<string, number>()
    for (const { password } of credentials)
      if (password) counts.set(password, (counts.get(password) ?? 0) + 1)
    return counts
  }, [credentials])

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
    const sorted = [...credentials].sort(
      (a, b) => byWords(a.title, b.title) || byWords(a.username, b.username)
    )
    const list = searchEntries(sorted, filters.q, credentialTexts).filter(
      (entry) =>
        selectedTags.length === 0 ||
        selectedTags.some((tag) => entry.tags.includes(tag))
    )
    const picked = list.filter((entry) => entry.id === filters.first)
    return picked.length === 0
      ? list
      : [...picked, ...list.filter((entry) => entry.id !== filters.first)]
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
          className={ENTRY_LIST}
          cols={3}
          min="20rem"
          empty={<NoMatches what="credentials" />}
          renderCard={(entry) => (
            <CredentialCard
              entry={entry}
              reused={(uses.get(entry.password) ?? 0) > 1}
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
