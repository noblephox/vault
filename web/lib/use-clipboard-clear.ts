"use client"

import * as React from "react"

import { toast } from "@/components/ui/toast"
import { useVault } from "@/lib/vault-store"

// Module-level timer so navigating between routes never cancels a pending
// clipboard wipe. Also cleared immediately when the vault locks.
let activeClearTimer: number | null = null
let hasManagedSecret = false

export function scheduleClipboardClear(seconds: number): void {
  if (typeof window === "undefined") return
  if (activeClearTimer !== null) {
    window.clearTimeout(activeClearTimer)
    activeClearTimer = null
  }
  if (seconds <= 0) {
    hasManagedSecret = false
    return
  }
  hasManagedSecret = true
  activeClearTimer = window.setTimeout(() => {
    activeClearTimer = null
    hasManagedSecret = false
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText("").catch(() => {
        // Clipboard write requires document focus in some browsers; ignore quietly.
      })
    }
  }, seconds * 1000)
}

/**
 * Cancels any pending wipe timer and immediately attempts to blank the
 * clipboard if this session copied a secret. Called on vault lock / reset.
 */
export function clearManagedClipboard(): void {
  if (typeof window === "undefined") return
  if (activeClearTimer !== null) {
    window.clearTimeout(activeClearTimer)
    activeClearTimer = null
  }
  if (!hasManagedSecret) return
  hasManagedSecret = false
  if (typeof navigator !== "undefined" && navigator.clipboard) {
    void navigator.clipboard.writeText("").catch(() => {
      // Ignore if tab is unfocused or clipboard permission is unavailable.
    })
  }
}

/**
 * Copies sensitive text to the clipboard and schedules an automatic clipboard
 * clear at the app level if configured in vault preferences (`clipboard_clear_seconds > 0`).
 * Returns `true` when the copy succeeded.
 */
export function useSecretCopy() {
  const { payload } = useVault()
  const clearSec = payload?.settings.clipboard_clear_seconds ?? 30

  return React.useCallback(
    async (value: string, label: string, options?: { silent?: boolean }) => {
      try {
        await navigator.clipboard.writeText(value)
      } catch {
        toast.add({
          title: `Couldn’t copy ${label}`,
          description: "Clipboard permission was denied or unavailable.",
          type: "error",
        })
        return false
      }

      scheduleClipboardClear(clearSec)

      if (!options?.silent) {
        toast.add({
          title: `Copied ${label}`,
          description:
            clearSec > 0
              ? `Clears in ${clearSec}s while this tab stays active.`
              : undefined,
          type: "success",
        })
      }
      return true
    },
    [clearSec]
  )
}
