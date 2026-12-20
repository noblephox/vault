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
  /** True on the first tick of a fresh TOTP period so bars snap cleanly to 100%. */
  justRolled: boolean
}

const listeners = new Set<() => void>()
let currentEpochSec = 0
let timeoutId: number | null = null

function scheduleNextBoundary() {
  if (typeof window === "undefined") return
  const now = Date.now()
  const nextSec = Math.floor(now / 1000)
  if (nextSec !== currentEpochSec) {
    currentEpochSec = nextSec
    for (const fn of listeners) fn()
  }
  const delayMs = 1000 - (now % 1000) + 10
  timeoutId = window.setTimeout(scheduleNextBoundary, delayMs)
}

function subscribeClock(listener: () => void): () => void {
  listeners.add(listener)
  if (typeof window !== "undefined" && timeoutId === null) {
    currentEpochSec = Math.floor(Date.now() / 1000)
    const delayMs = 1000 - (Date.now() % 1000) + 10
    timeoutId = window.setTimeout(scheduleNextBoundary, delayMs)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && timeoutId !== null) {
      window.clearTimeout(timeoutId)
      timeoutId = null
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
 * Hydration-safe via `useNow()` server snapshot.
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
// per 30s period rather than on every 1s UI tick.
const hmacCache = new Map<string, string>()
const HMAC_CACHE_MAX = 256

function cacheKey(params: TotpParams, counter: number): string {
  const periodSec = Math.max(15, Math.min(120, Math.floor(params.period || 30)))
  const digits = params.digits === 8 ? 8 : 6
  return `${params.secret}|${params.algorithm}|${digits}|${periodSec}|${counter}`
}

async function computeWindowCode(
  params: TotpParams,
  epochSec: number
): Promise<LiveTotpCode> {
  const periodSec = Math.max(15, Math.min(120, Math.floor(params.period || 30)))
  const counter = Math.floor(epochSec / periodSec)
  const elapsed = epochSec % periodSec
  const remainingSec = periodSec - elapsed
  const progress = (remainingSec / periodSec) * 100
  const justRolled = elapsed === 0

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

  React.useEffect(() => {
    if (entries.length === 0 || epochSec <= 0) return
    let cancelled = false

    void Promise.all(
      entries.map(async (entry) => {
        try {
          const result = await computeWindowCode(
            {
              secret: entry.secret,
              algorithm: entry.algorithm,
              digits: entry.digits,
              period: entry.period,
            },
            epochSec
          )
          return [entry.id, result] as const
        } catch {
          return null
        }
      })
    ).then((pairs) => {
      if (cancelled) return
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
 */
export function useSingleTotpPreview(
  params: TotpParams | null
): LiveTotpCode | null {
  const epochSec = useTotpClockSec()
  const [preview, setPreview] = React.useState<LiveTotpCode | null>(null)
  const secret = params?.secret ?? ""
  const algorithm = params?.algorithm ?? "SHA1"
  const digits = params?.digits ?? 6
  const period = params?.period ?? 30
  const active = params !== null

  React.useEffect(() => {
    if (!active || !secret || epochSec <= 0) return
    let cancelled = false
    void computeWindowCode({ secret, algorithm, digits, period }, epochSec)
      .then((res) => {
        if (!cancelled) setPreview(res)
      })
      .catch(() => {
        if (!cancelled) setPreview(null)
      })
    return () => {
      cancelled = true
    }
  }, [active, secret, algorithm, digits, period, epochSec])

  return active ? preview : null
}
