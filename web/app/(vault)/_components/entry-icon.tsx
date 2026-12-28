"use client"

import * as React from "react"

import { useIsomorphicLayoutEffect } from "@/hooks/use-isomorphic-layout-effect"
import { type BrandIcon, useBrandIcon } from "@/lib/brand-icons"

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

/** On the card, for `useEntryLook`: the limits its colours keep, in Light and Dark. */
export const ENTRY_TINT =
  "[--entry-hi:0.608] [--entry-letter:0.5] [--entry-lo:0.3] [--entry-mix:8%] [--entry-warm:0.02] [--entry-wash:0.62] dark:[--entry-hi:0.93] dark:[--entry-letter:0.8] dark:[--entry-lo:0.66] dark:[--entry-mix:10%] dark:[--entry-warm:0] dark:[--entry-wash:0.78]"

/**
 * Who an entry is, by colour: its brand's own, or a hue of its own for a name
 * without a logo. The ground takes the hue alone, so every card is as heavy as
 * the next. The logo keeps its lightness between `--entry-lo` and `--entry-hi`: over all of
 * simple-icons and every base that is 3:1 on the ground and up, letters 4.5:1.
 * Do not raise `--entry-hi` or `--entry-mix` in Light: there is no room left. A browser
 * without relative colours shows the grey ground.
 */
export function useEntryLook(name: string, url?: string) {
  const brand = useBrandIcon(name, url)
  // Not known yet: grey and empty, never a face it does not keep.
  const from =
    brand === undefined
      ? null
      : brand
        ? brand.hex && !isGrey(brand.hex)
          ? `from #${brand.hex}`
          : null
        : ""
  const hue = hueOf(name)
  const ink =
    from === null
      ? undefined
      : from
        ? `oklch(${from} clamp(var(--entry-lo), l, var(--entry-hi) + var(--entry-warm) * cos((h - 20) * 1deg)) min(c, 0.15) h)`
        : `oklch(var(--entry-letter) 0.1 ${hue})`
  const wash =
    from === null
      ? "oklch(var(--entry-wash) 0 0)"
      : from
        ? `oklch(${from} var(--entry-wash) min(c, 0.15) h)`
        : `oklch(var(--entry-wash) 0.1 ${hue})`
  return {
    brand,
    ink,
    edge: ink
      ? `color-mix(in oklab, ${ink} 15%, var(--border))`
      : "var(--border)",
    ground: `color-mix(in oklab, ${wash} var(--entry-mix), var(--card))`,
  }
}

/** The drawings of wide logos, by slug: measured once. */
const crops = new Map<string, { box: string; width: number; height: number }>()

/**
 * A word as a logo ("zoom") is a thin line in the square simple-icons draws
 * every logo in. It is cut to its own size and gets the band's width instead.
 */
function Logo({ brand }: { brand: BrandIcon }) {
  const pathRef = React.useRef<SVGPathElement>(null)
  const [, measured] = React.useReducer((n: number) => n + 1, 0)
  useIsomorphicLayoutEffect(() => {
    const path = pathRef.current
    if (!path?.getBBox || crops.has(brand.slug)) return
    const { x, y, width, height } = path.getBBox()
    if (!height || width / height <= 2.5) return
    const wide = Math.min(64, (width / height) * 16)
    crops.set(brand.slug, {
      box: `${x} ${y} ${width} ${height}`,
      width: wide,
      height: (wide * height) / width,
    })
    measured()
  }, [brand])
  const crop = crops.get(brand.slug)
  return (
    <svg
      viewBox={crop?.box ?? "0 0 24 24"}
      width={crop?.width ?? 24}
      height={crop?.height ?? 24}
      fill="currentColor"
    >
      <path ref={pathRef} d={brand.path} />
    </svg>
  )
}

/** The logo, or initials, in the colour `useEntryLook` gave. */
export function EntryMark({
  name,
  look: { brand, ink },
}: {
  name: string
  look: ReturnType<typeof useEntryLook>
}) {
  return (
    <span
      aria-hidden
      data-slot="entry-icon"
      data-brand={brand?.slug}
      style={{ color: ink }}
      className="flex h-6 min-w-6 shrink-0 items-center text-lg leading-6 font-medium text-foreground"
    >
      {brand ? <Logo key={brand.slug} brand={brand} /> : null}
      {brand === null ? initialsOf(name) : null}
    </span>
  )
}
