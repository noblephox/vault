"use client"

import { useBrandIcon } from "@/lib/brand-icons"

const letters = new Intl.Segmenter()

/** What a reader calls the first letter: a flag is one, though it is two characters. */
function firstChar(word: string): string {
  for (const { segment } of letters.segment(word)) return segment
  return ""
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

/** One of twelve hues, 30 degrees apart: two letter tiles are the same or clearly different. */
function hueOf(name: string): number {
  let hash = 2166136261
  for (const char of name.trim().toLowerCase())
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16777619) >>> 0
  return (((hash ^ (hash >>> 15)) >>> 0) % 12) * 30 + 10
}

/** Black, white and grey logos: drawn in the text's colour. */
function isGrey(hex: string): boolean {
  const parts = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16))
  return Math.max(...parts) - Math.min(...parts) < 24
}

/**
 * A logo in its brand's own colour, or initials in a hue of their own, on a
 * tile that takes the hue alone, so every tile is as heavy as the next. The
 * logo keeps its lightness between `--lo` and `--hi`: over all of simple-icons
 * and every base that is 3:1 on the tile and up, letters 4.5:1. Do not raise
 * `--hi` or `--mix` in Light: there is no room left. A browser without relative
 * colours shows the grey tile.
 */
export function EntryIcon({ name, url }: { name: string; url?: string }) {
  const brand = useBrandIcon(name, url)
  const from = brand
    ? brand.hex && !isGrey(brand.hex)
      ? `from #${brand.hex}`
      : null
    : ""
  const hue = hueOf(name)
  const ink =
    from === null
      ? undefined
      : from
        ? `oklch(${from} clamp(var(--lo), l, var(--hi) + var(--warm) * cos((h - 20) * 1deg)) min(c, 0.2) h)`
        : `oklch(var(--letter) 0.1 ${hue})`
  const wash =
    from === null
      ? "oklch(var(--wash) 0 0)"
      : from
        ? `oklch(${from} var(--wash) min(c, 0.15) h)`
        : `oklch(var(--wash) 0.1 ${hue})`
  return (
    <span
      aria-hidden
      data-slot="entry-icon"
      data-brand={brand?.slug}
      style={{
        color: ink,
        backgroundColor: `color-mix(in oklab, ${wash} var(--mix), var(--card))`,
      }}
      className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-sm font-medium text-foreground [--hi:0.608] [--letter:0.5] [--lo:0.3] [--mix:12%] [--warm:0.02] [--wash:0.62] dark:[--hi:0.93] dark:[--letter:0.8] dark:[--lo:0.66] dark:[--mix:16%] dark:[--warm:0] dark:[--wash:0.78]"
    >
      {brand ? (
        <svg viewBox="0 0 24 24" className="size-5.5" fill="currentColor">
          <path d={brand.path} />
        </svg>
      ) : (
        initialsOf(name)
      )}
    </span>
  )
}
