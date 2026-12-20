"use client"

import * as React from "react"

import { useNow } from "@/components/kit/ashy-context"
import {
  type TotpCodeResult,
  generateTotpCode,
} from "@/lib/crypto/totp"
import type { TotpEntry } from "@/lib/crypto/vault-schema"

const listeners = new Set<() => void>()
let currentEpochSec = 0
let intervalId: number | null = null

function subscribeClock(listener: () => void): () => void {
  listeners.add(listener)
  if (typeof window !== "undefined" && intervalId === null) {
    currentEpochSec = Math.floor(Date.now() / 1000)
    intervalId = window.setInterval(() => {
      const next = Math.floor(Date.now() / 1000)
      if (next !== currentEpochSec) {
        currentEpochSec = next
        for (const fn of listeners) fn()
      }
    }, 500)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && intervalId !== null) {
      window.clearInterval(intervalId)
      intervalId = null
    }
  }
}

function getClientClockSec(): number {
  if (currentEpochSec === 0) {
    currentEpochSec = Math.floor(Date.now() / 1000)
  }
  return currentEpochSec
}

const EMPTY_CODES: Record<string, TotpCodeResult> = {}

/**
 * Computes live RFC 6238 TOTP codes for a list of entries, ticking every second
 * on the client via useSyncExternalStore without calling Date.now() during render.
 */
export function useTotpCodes(
  entries: readonly TotpEntry[]
): Record<string, TotpCodeResult> {
  const serverNowIso = useNow()
  const serverSec = serverNowIso ? Math.floor(Date.parse(serverNowIso) / 1000) : 0
  const epochSec = React.useSyncExternalStore(
    subscribeClock,
    getClientClockSec,
    () => serverSec
  )

  const [codes, setCodes] = React.useState<Record<string, TotpCodeResult>>(
    EMPTY_CODES
  )

  React.useEffect(() => {
    if (entries.length === 0 || epochSec <= 0) return
    let cancelled = false
    const nowMs = epochSec * 1000
    void Promise.all(
      entries.map(async (entry) => {
        try {
          const result = await generateTotpCode(
            {
              secret: entry.secret,
              algorithm: entry.algorithm,
              digits: entry.digits,
              period: entry.period,
            },
            nowMs
          )
          return [entry.id, result] as const
        } catch {
          return null
        }
      })
    ).then((pairs) => {
      if (cancelled) return
      const next: Record<string, TotpCodeResult> = {}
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
