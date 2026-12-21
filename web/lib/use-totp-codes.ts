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

// Cache HMAC output per (entryId, updatedAt, params, counterWindow) so WebCrypto
// only runs once per period rather than on every 1s UI tick. Never embed raw
// plaintext secrets in cache keys.
const hmacCache = new Map<string, string>()
const HMAC_CACHE_MAX = 256
let cacheGen = 0

/** Clears cached TOTP outputs from memory (called on vault lock/reset). */
export function clearTotpCache(): void {
  cacheGen += 1
  hmacCache.clear()
}

function entryCacheKey(entry: TotpEntry, counter: number): string {
  const periodSec = Math.max(15, Math.min(120, Math.floor(entry.period || 30)))
  const digits = entry.digits === 8 ? 8 : 6
  return `${entry.id}|${entry.updated_at}|${entry.algorithm}|${digits}|${periodSec}|${counter}`
}

async function computeEntryWindowCode(
  entry: TotpEntry,
  epochSec: number,
  forceSnap = false
): Promise<LiveTotpCode> {
  const periodSec = Math.max(15, Math.min(120, Math.floor(entry.period || 30)))
  const counter = Math.floor(epochSec / periodSec)
  const elapsed = epochSec % periodSec
  const remainingSec = periodSec - elapsed
  const progress = (remainingSec / periodSec) * 100
  const justRolled = forceSnap || elapsed === 0 || lastTickGapSec !== 1

  const key = entryCacheKey(entry, counter)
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

  const gen = cacheGen
  const res = await generateTotpCode(
    {
      secret: entry.secret,
      algorithm: entry.algorithm,
      digits: entry.digits,
      period: entry.period,
    },
    epochSec * 1000
  )
  if (gen === cacheGen) {
    if (hmacCache.size >= HMAC_CACHE_MAX) {
      const oldest = hmacCache.keys().next().value
      if (oldest !== undefined) hmacCache.delete(oldest)
    }
    hmacCache.set(key, res.code)
  }
  return {
    ...res,
    justRolled,
  }
}

async function computeDirectWindowCode(
  params: TotpParams,
  epochSec: number,
  forceSnap = false
): Promise<LiveTotpCode> {
  const periodSec = Math.max(15, Math.min(120, Math.floor(params.period || 30)))
  const elapsed = epochSec % periodSec
  const justRolled = forceSnap || elapsed === 0 || lastTickGapSec !== 1
  const res = await generateTotpCode(params, epochSec * 1000)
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
          const result = await computeEntryWindowCode(
            entry,
            epochSec,
            firstPaint
          )
          const next = await computeEntryWindowCode(
            entry,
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
 * Identifies in-flight previews with a monotonic request ID ref so stale codes
 * never flash and raw secrets are never retained in React state.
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

  const requestIdRef = React.useRef(0)
  const [state, setState] = React.useState<{
    requestId: number
    result: LiveTotpCode
  } | null>(null)

  if ((!active || !secret) && state !== null) {
    setState(null)
  }

  // Clear preview state whenever parameters change or become inactive
  // (without clearing on 1s epochSec ticks for the same parameters).
  React.useEffect(() => {
    return () => {
      setState(null)
    }
  }, [active, secret, algorithm, digits, period])

  React.useEffect(() => {
    const reqId = ++requestIdRef.current
    if (!active || !secret || epochSec <= 0) {
      return () => {
        setState(null)
      }
    }
    let cancelled = false
    void computeDirectWindowCode({ secret, algorithm, digits, period }, epochSec)
      .then((res) => {
        if (!cancelled && requestIdRef.current === reqId) {
          setState({ requestId: reqId, result: res })
        }
      })
      .catch(() => {
        if (!cancelled && requestIdRef.current === reqId) {
          setState(null)
        }
      })
    return () => {
      cancelled = true
      if (!active || !secret) {
        setState(null)
      }
    }
  }, [active, secret, algorithm, digits, period, epochSec])

  return active && secret && state ? state.result : null
}
