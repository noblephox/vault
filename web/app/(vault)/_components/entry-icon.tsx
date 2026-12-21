"use client"

import { useBrandIcon } from "@/lib/brand-icons"

function initialsOf(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return "?"
  const first = words[0]
  const caps = first.match(/[A-Z]/g)
  if (caps && caps.length >= 2) return caps.slice(0, 2).join("")
  if (words.length >= 2) {
    return `${first.charAt(0)}${words[1].charAt(0)}`.toUpperCase()
  }
  return first.charAt(0).toUpperCase() || "?"
}

/**
 * Option A (vault-ui-ux-r3): `size-9` (`36px`) rounded squircle tile on
 * passive `bg-muted` with `18px` brand SVG or initials, harmonizing with
 * `--radius` cards/wells and keeping accent color on the single primary CTA.
 */
export function EntryIcon({ name, url }: { name: string; url?: string }) {
  const brand = useBrandIcon(name, url)
  return (
    <span
      aria-hidden
      data-slot="entry-icon"
      data-brand={brand?.slug}
      className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-xs font-medium text-foreground"
    >
      {brand ? (
        <svg viewBox="0 0 24 24" className="size-4.5" fill="currentColor">
          <path d={brand.path} />
        </svg>
      ) : (
        initialsOf(name)
      )}
    </span>
  )
}
