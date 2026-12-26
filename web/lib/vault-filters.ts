"use client"

import { useCallback, useSyncExternalStore } from "react"

import { clearSearchParam } from "@/hooks/use-search-state"
import { useIsomorphicLayoutEffect } from "@/hooks/use-isomorphic-layout-effect"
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
}

const NONE: VaultFilters = { q: "", tags: [], first: null }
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
    for (const page of Object.keys(filters) as VaultPage[])
      if (path.endsWith(page) && !url.searchParams.has(SHOW)) write(page, NONE)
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
      write(page, { ...NONE, ...show })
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
