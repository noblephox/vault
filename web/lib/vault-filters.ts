"use client"

import { useCallback, useSyncExternalStore } from "react"

import { clearSearchParam } from "@/hooks/use-search-state"
import { useIsomorphicLayoutEffect } from "@/hooks/use-isomorphic-layout-effect"
import type { CredentialEntry, TotpEntry } from "@/lib/crypto/vault-schema"
import { onPageOpening } from "@/lib/page-opening"
import { normalizePath } from "@/lib/utils"

/*
 * What Credentials and Authenticator are searched and filtered by. It names
 * what the vault holds, so it lives in this page's memory only: never in the
 * address (which goes to the server and into the history) nor in any storage
 * (AGENTS.md, Security Invariant 1). A lock forgets it.
 *
 * As with an address, Back finds a page as it was left and a link opens it
 * fresh.
 */
export type VaultPage = "/credentials" | "/authenticator"

export type VaultFilters = {
  q: string
  tags: readonly string[]
  /** The entry picked in the command palette: it stands first. */
  first: string | null
  /** Counts how often the page was opened afresh: its list starts at page 1. */
  opened: number
}

const PAGES: readonly VaultPage[] = ["/credentials", "/authenticator"]
const NONE: VaultFilters = { q: "", tags: [], first: null, opened: 0 }
let openings = 0
/** `?show=<token>`: a random word for what was picked in the palette. */
const SHOW = "show"

let filters: Partial<Record<VaultPage, VaultFilters>> = {}
const picks = new Map<string, Partial<VaultFilters>>()
const listeners = new Set<() => void>()

function write(page: VaultPage, next: VaultFilters) {
  filters = { ...filters, [page]: next }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

if (typeof window !== "undefined") {
  onPageOpening((href, how) => {
    if (how === "traverse") return
    const url = new URL(href, window.location.href)
    const path = normalizePath(url.pathname)
    for (const page of PAGES)
      if (path.endsWith(page) && !url.searchParams.has(SHOW))
        write(page, { ...NONE, opened: ++openings })
  })
}

/** Forgets every search, filter and pick (on a lock). */
export function clearVaultFilters(): void {
  filters = {}
  picks.clear()
  for (const listener of listeners) listener()
}

/** The address that opens `page` with these filters, without telling them. */
export function hrefShowing(
  page: VaultPage,
  show: Partial<VaultFilters>
): string {
  const token = crypto.randomUUID()
  picks.set(token, show)
  return `${page}?${SHOW}=${token}`
}

/** Letters of their own, which no accent can be taken off. */
const PLAIN: Record<string, string> = {
  ł: "l",
  ø: "o",
  đ: "d",
  ð: "d",
  þ: "th",
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ı: "i",
}

/** Without accents, case and compatibility forms: "Élise" is "elise", "Łódź" is "lodz". */
const plain = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[łøđðþßæœı]/g, (letter) => PLAIN[letter])

/**
 * The one way entries are searched, on the pages and in the command palette:
 * every typed word stands somewhere in the entry, in any field and order.
 * What is called so comes first ("git": GitHub before DigitalOcean), else the
 * order stays. The first of `textsOf` is the name.
 * Never hand it a password or a one-time code's secret.
 */
export function searchEntries<T>(
  entries: readonly T[],
  q: string,
  textsOf: (entry: T) => readonly string[]
): readonly T[] {
  const words = plain(q).split(/\s+/).filter(Boolean)
  if (words.length === 0) return entries
  const named: T[] = []
  const others: T[] = []
  for (const entry of entries) {
    const texts = textsOf(entry).map(plain)
    if (!words.every((word) => texts.some((text) => text.includes(word))))
      continue
    const parts = texts[0].split(/[^\p{L}\p{N}]+/u)
    const called = words.some((word) => parts.some((p) => p.startsWith(word)))
    ;(called ? named : others).push(entry)
  }
  return [...named, ...others]
}

export const credentialTexts = (c: CredentialEntry) => [
  c.title,
  c.username,
  c.url,
  c.notes,
  ...c.tags,
]

export const totpTexts = (t: TotpEntry) => [
  t.issuer,
  t.account,
  t.notes,
  ...t.tags,
]

/** `token`: the page's `?show=`, taken once and then dropped from the address. */
export function useVaultFilters(page: VaultPage, token: string | null) {
  const current = useSyncExternalStore(
    subscribe,
    () => filters[page] ?? NONE,
    () => NONE
  )

  useIsomorphicLayoutEffect(() => {
    if (token === null) return
    const show = picks.get(token)
    if (show) {
      picks.clear()
      write(page, { ...NONE, ...show, opened: ++openings })
    }
    clearSearchParam(SHOW)
  }, [page, token])

  // A pick stands first only until the list is asked for something else.
  const set = useCallback(
    (next: Partial<Pick<VaultFilters, "q" | "tags">>) =>
      write(page, { ...(filters[page] ?? NONE), first: null, ...next }),
    [page]
  )
  const reset = useCallback(() => write(page, NONE), [page])
  return [current, set, reset] as const
}
