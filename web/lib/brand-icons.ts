"use client"

import * as React from "react"

/**
 * Brand icons for vault entries, from the bundled `simple-icons` set (CC0).
 *
 * Zero-knowledge: the whole set is loaded as one lazy, content-hashed chunk
 * and matched in the browser. Never fetch icons one by one (from this server,
 * the site itself, or a favicon service): each request would reveal which
 * services the vault holds.
 */

export type BrandIcon = {
  slug: string
  title: string
  path: string
  /** The brand's colour, six hex digits. */
  hex?: string
}
type Index = Map<string, BrandIcon>

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "")

// Second-level labels under a two-part public suffix (co.uk, com.au, ...).
const TWO_PART_SUFFIX = /\.(co|com|net|org|gov|ac|edu)\.[a-z]{2}$/

/** The site's own name from a URL: "https://dash.cloudflare.com" -> "cloudflare". */
export function siteNameOf(url: string): string | null {
  let host: string
  try {
    host = new URL(url).hostname
  } catch {
    return null
  }
  if (!host.includes(".") || /^[\d.]+$/.test(host) || host.startsWith("["))
    return null
  const labels = host.split(".")
  const idx = TWO_PART_SUFFIX.test(host) ? labels.length - 3 : labels.length - 2
  return labels[idx] ?? null
}

/**
 * Lookup keys, most trusted first: the URL's site name, the whole name, then
 * the name's first word ("PostgreSQL Primary DB" -> "postgresql").
 */
export function brandKeys(name: string, url?: string): string[] {
  const keys: string[] = []
  const site = url ? siteNameOf(url) : null
  if (site) keys.push(norm(site))
  keys.push(norm(name))
  const first = name.trim().split(/\s+/)[0]
  if (first) keys.push(norm(first))
  return [...new Set(keys.filter((k) => k.length >= 2))]
}

export function buildBrandIndex(icons: Iterable<unknown>): Index {
  const index: Index = new Map()
  for (const value of icons) {
    if (!value || typeof value !== "object" || !("path" in value)) continue
    const { slug, title, path, hex } = value as BrandIcon
    const entry: BrandIcon = { slug, title, path }
    // It goes into a style: digits or nothing.
    if (typeof hex === "string" && /^[0-9a-f]{6}$/i.test(hex)) entry.hex = hex
    for (const key of [slug, norm(title)])
      if (key && !index.has(key)) index.set(key, entry)
  }
  return index
}

export function matchBrand(
  index: Index,
  name: string,
  url?: string
): BrandIcon | null {
  for (const key of brandKeys(name, url)) {
    const hit = index.get(key)
    if (hit) return hit
  }
  return null
}

const RETRY_COOLDOWN_MS = 30_000
let indexPromise: Promise<Index> | null = null
let loadedIndex: Index | null = null
/** The set did not come: entries have letters until it does. */
let failed = false
const NONE: Index = new Map()
let retryAfterMs = 0
let onlineListenerAttached = false
const listeners = new Set<() => void>()

/**
 * Fetches the set, once. The shell asks for it as soon as a vault is open, an
 * empty one too, so the logos are there before the first list is.
 */
export function loadBrandIcons() {
  if (loadedIndex !== null || indexPromise !== null) return
  if (Date.now() < retryAfterMs) return
  indexPromise = import("simple-icons")
    .then((mod) => buildBrandIndex(Object.values(mod)))
    .then((index) => {
      loadedIndex = index
      failed = false
      retryAfterMs = 0
      for (const fn of listeners) fn()
      return index
    })
    .catch(() => {
      // Offline or chunk failure: entries keep their letter tiles.
      // Hold a cooldown and retry once connectivity returns instead of storming.
      indexPromise = null
      failed = true
      for (const fn of listeners) fn()
      retryAfterMs = Date.now() + RETRY_COOLDOWN_MS
      if (typeof window !== "undefined" && !onlineListenerAttached) {
        onlineListenerAttached = true
        window.addEventListener(
          "online",
          () => {
            onlineListenerAttached = false
            retryAfterMs = 0
            loadBrandIcons()
          },
          { once: true }
        )
      }
      return new Map() as Index
    })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  loadBrandIcons()
  return () => {
    listeners.delete(listener)
  }
}

/** Brand icon for an entry: null when it has none, undefined while loading. */
export function useBrandIcon(
  name: string,
  url?: string
): BrandIcon | null | undefined {
  const index = React.useSyncExternalStore(
    subscribe,
    () => loadedIndex ?? (failed ? NONE : null),
    () => null
  )
  return React.useMemo(
    () => (index ? matchBrand(index, name, url) : undefined),
    [index, name, url]
  )
}
