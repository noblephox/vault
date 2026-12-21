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
 * Option B (vault-ui-ux-r2): compact circular chip (`size-8 bg-chip border`)
 * beside a credential or TOTP title so entry grids stay calm and the single
 * primary CTA owns accent color.
 */
export function EntryIcon({ name, url }: { name: string; url?: string }) {
  const brand = useBrandIcon(name, url)
  return (
    <span
      aria-hidden
      data-slot="entry-icon"
      data-brand={brand?.slug}
      className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-chip text-xs font-medium text-foreground"
    >
      {brand ? (
        <svg viewBox="0 0 24 24" className="size-4" fill="currentColor">
          <path d={brand.path} />
        </svg>
      ) : (
        initialsOf(name)
      )}
    </span>
  )
}
