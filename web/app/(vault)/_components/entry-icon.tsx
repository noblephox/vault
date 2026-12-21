"use client"

import { useBrandIcon } from "@/lib/brand-icons"

function firstChar(word: string): string {
  return Array.from(word)[0] ?? ""
}

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return "?"
  const first = words[0]
  const caps = first.match(/[A-Z]/g)
  if (caps && caps.length >= 2) return caps.slice(0, 2).join("")
  if (words.length >= 2) {
    return `${firstChar(first)}${firstChar(words[1])}`.toUpperCase() || "?"
  }
  return firstChar(first).toUpperCase() || "?"
}

/**
 * `size-10` borderless tile on passive `bg-muted`, as tall as the title and
 * its meta line beside it, with a `20px` brand SVG or initials.
 */
export function EntryIcon({ name, url }: { name: string; url?: string }) {
  const brand = useBrandIcon(name, url)
  return (
    <span
      aria-hidden
      data-slot="entry-icon"
      data-brand={brand?.slug}
      className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-xs font-medium text-foreground"
    >
      {brand ? (
        <svg viewBox="0 0 24 24" className="size-5" fill="currentColor">
          <path d={brand.path} />
        </svg>
      ) : (
        initialsOf(name)
      )}
    </span>
  )
}
