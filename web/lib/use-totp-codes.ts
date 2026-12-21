"use client"

import * as React from "react"

import { useNow } from "@/components/kit/ashy-context"
import {
  type TotpCodeResult,
  type TotpParams,
  formatTotpCode,
  generateTotpCode,
} from "@/lib/crypto/totp"
import type { TotpEntry } from "@/lib/crypto/vault-schema"

export type LiveTotpCode = TotpCodeResult & {
  /** True on the first tick of a fresh TOTP period or after a clock jump so bars snap cleanly. */
  justRolled: boolean
  /** The following period's raw code (set by `useTotpCodes`). */
  nextCode?: string
  /** The following period's code, formatted (set by `useTotpCodes`). */
  nextFormatted?: string
}

const listeners = new Set<() => void>()
let currentEpochSec = 0
let lastTickGapSec = 1
let timeoutId: number | null = null

function scheduleNextBoundary() {
  if (typeof window === "undefined") return
  const now = Date.now()
  const nextSec = Math.floor(now / 1000)
  if (nextSec !== currentEpochSec) {
    lastTickGapSec =
      currentEpochSec > 0 ? Math.abs(nextSec - currentEpochSec) : 0
    currentEpochSec = nextSec
    for (const fn of listeners) fn()
  }
  const delayMs = 1000 - (now % 1000) + 10
  timeoutId = window.setTimeout(scheduleNextBoundary, delayMs)
}

function subscribeClock(listener: () => void): () => void {
  listeners.add(listener)
  if (typeof window !== "undefined" && timeoutId === null) {
    lastTickGapSec = 0
    currentEpochSec = Math.floor(Date.now() / 1000)
    const delayMs = 1000 - (Date.now() % 1000) + 10
    timeoutId = window.setTimeout(scheduleNextBoundary, delayMs)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && timeoutId !== null) {
      window.clearTimeout(timeoutId)
      timeoutId = null
      currentEpochSec = 0
      lastTickGapSec = 0
    }
  }
}

function getClientClockSec(): number {
  if (currentEpochSec === 0) {
    currentEpochSec = Math.floor(Date.now() / 1000)
  }
  return currentEpochSec
}

/**
 * Shared wall-clock epoch second hook aligned to exact second boundaries.
 * Hydration-safe via `useNow()` server snapshot; resets cleanly when unmounted.
 */
export function useTotpClockSec(): number {
  const serverNowIso = useNow()
  const serverSec = serverNowIso
    ? Math.floor(Date.parse(serverNowIso) / 1000)
    : 0
  return React.useSyncExternalStore(
    subscribeClock,
    getClientClockSec,
    () => serverSec
  )
}

// Cache HMAC output per (params, counterWindow) so WebCrypto only runs once
// per period rather than on every 1s UI tick.
const hmacCache = new Map<string, string>()
const HMAC_CACHE_MAX = 256

function cacheKey(params: TotpParams, counter: number): string {
  const periodSec = Math.max(15, Math.min(120, Math.floor(params.period || 30)))
  const digits = params.digits === 8 ? 8 : 6
  return `${params.secret}|${params.algorithm}|${digits}|${periodSec}|${counter}`
}

async function computeWindowCode(
  params: TotpParams,
  epochSec: number,
  forceSnap = false
): Promise<LiveTotpCode> {
  const periodSec = Math.max(15, Math.min(120, Math.floor(params.period || 30)))
  const counter = Math.floor(epochSec / periodSec)
  const elapsed = epochSec % periodSec
  const remainingSec = periodSec - elapsed
  const progress = (remainingSec / periodSec) * 100
  const justRolled = forceSnap || elapsed === 0 || lastTickGapSec !== 1

  const key = cacheKey(params, counter)
  const cached = hmacCache.get(key)
  if (cached !== undefined) {
    return {
      code: cached,
      formatted: formatTotpCode(cached),
      remainingSec,
      periodSec,
      progress,
      justRolled,
    }
  }

  const res = await generateTotpCode(params, epochSec * 1000)
  if (hmacCache.size >= HMAC_CACHE_MAX) {
    const oldest = hmacCache.keys().next().value
    if (oldest !== undefined) hmacCache.delete(oldest)
  }
  hmacCache.set(key, res.code)
  return {
    ...res,
    justRolled,
  }
}

const EMPTY_CODES: Record<string, LiveTotpCode> = {}

/**
 * Computes live RFC 6238 TOTP codes for a list of entries, aligned to wall-clock
 * second boundaries with per-window HMAC caching.
 */
export function useTotpCodes(
  entries: readonly TotpEntry[]
): Record<string, LiveTotpCode> {
  const epochSec = useTotpClockSec()
  const [codes, setCodes] =
    React.useState<Record<string, LiveTotpCode>>(EMPTY_CODES)
  const hasLoadedRef = React.useRef(false)

  React.useEffect(() => {
    if (entries.length === 0 || epochSec <= 0) return
    let cancelled = false
    const firstPaint = !hasLoadedRef.current

    void Promise.all(
      entries.map(async (entry) => {
        try {
          const params = {
            secret: entry.secret,
            algorithm: entry.algorithm,
            digits: entry.digits,
            period: entry.period,
          }
          const result = await computeWindowCode(params, epochSec, firstPaint)
          const next = await computeWindowCode(
            params,
            epochSec + result.periodSec,
            true
          )
          return [
            entry.id,
            {
              ...result,
              nextCode: next.code,
              nextFormatted: next.formatted,
            },
          ] as const
        } catch {
          return null
        }
      })
    ).then((pairs) => {
      if (cancelled) return
      hasLoadedRef.current = true
      const next: Record<string, LiveTotpCode> = {}
      for (const pair of pairs) {
        if (pair) next[pair[0]] = pair[1]
      }
      setCodes(next)
    })

    return () => {
      cancelled = true
    }
  }, [entries, epochSec])

  return entries.length === 0 ? EMPTY_CODES : codes
}

/**
 * Computes a live preview code for a single TOTP draft using the shared wall-clock.
 * Tags each result with its parameter signature so stale codes from a prior entry
 * or parameter set never flash during async WebCrypto calculation.
 */
export function useSingleTotpPreview(
  params: TotpParams | null
): LiveTotpCode | null {
  const epochSec = useTotpClockSec()
  const secret = params?.secret ?? ""
  const algorithm = params?.algorithm ?? "SHA1"
  const digits = params?.digits ?? 6
  const period = params?.period ?? 30
  const active = params !== null
  const paramsSig = active ? `${secret}|${algorithm}|${digits}|${period}` : ""

  const [state, setState] = React.useState<{
    sig: string
    result: LiveTotpCode
  } | null>(null)

  React.useEffect(() => {
    if (!active || !secret || epochSec <= 0) return
    let cancelled = false
    void computeWindowCode({ secret, algorithm, digits, period }, epochSec)
      .then((res) => {
        if (!cancelled) setState({ sig: paramsSig, result: res })
      })
      .catch(() => {
        if (!cancelled) setState(null)
      })
    return () => {
      cancelled = true
    }
  }, [active, secret, algorithm, digits, period, epochSec, paramsSig])

  return active && state?.sig === paramsSig ? state.result : null
}
