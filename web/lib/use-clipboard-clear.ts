"use client"

import * as React from "react"

import { toast } from "@/components/ui/toast"
import { useVault } from "@/lib/vault-store"

// Module-level timer so navigating between routes never cancels a pending
// clipboard wipe. Also cleared immediately when the vault locks.
let activeClearTimer: number | null = null
let hasManagedSecret = false
let pendingDeferredClear = false
let deferredListenersAttached = false
let globalListenersAttached = false
let copyingSecret = false
let clipboardSeq = 0

function cancelActiveTimer(): void {
  if (typeof window === "undefined") return
  if (activeClearTimer !== null) {
    window.clearTimeout(activeClearTimer)
    activeClearTimer = null
  }
}

function detachDeferredClearListeners(): void {
  if (!deferredListenersAttached || typeof window === "undefined") return
  deferredListenersAttached = false
  window.removeEventListener("focus", handleDeferredRetry)
  window.removeEventListener("pointerdown", handleDeferredRetry)
  window.removeEventListener("keydown", handleDeferredRetry)
  if (typeof document !== "undefined") {
    document.removeEventListener("visibilitychange", handleVisibilityRetry)
  }
}

function handleVisibilityRetry(): void {
  if (
    typeof document !== "undefined" &&
    document.visibilityState === "visible"
  ) {
    handleDeferredRetry()
  }
}

function handleDeferredRetry(): void {
  if (!pendingDeferredClear) {
    detachDeferredClearListeners()
    return
  }
  detachDeferredClearListeners()
  attemptClipboardBlank()
}

function attachDeferredClearListeners(): void {
  if (deferredListenersAttached || typeof window === "undefined") return
  deferredListenersAttached = true
  window.addEventListener("focus", handleDeferredRetry, { once: true })
  window.addEventListener("pointerdown", handleDeferredRetry, { once: true })
  window.addEventListener("keydown", handleDeferredRetry, { once: true })
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityRetry)
  }
}

function attemptClipboardBlank(): void {
  if (typeof window === "undefined") return
  if (typeof navigator === "undefined" || !navigator.clipboard) return

  const seq = clipboardSeq
  const focused =
    typeof document === "undefined" ||
    typeof document.hasFocus !== "function" ||
    document.hasFocus()

  if (!focused) {
    pendingDeferredClear = true
    attachDeferredClearListeners()
    // Best-effort write in case the browser grants unfocused clipboard writes.
    void navigator.clipboard
      .writeText("")
      .then(() => {
        if (seq !== clipboardSeq) return
        pendingDeferredClear = false
        detachDeferredClearListeners()
      })
      .catch(() => {})
    return
  }

  void navigator.clipboard
    .writeText("")
    .then(() => {
      if (seq !== clipboardSeq) return
      pendingDeferredClear = false
      detachDeferredClearListeners()
    })
    .catch(() => {
      if (seq !== clipboardSeq) return
      pendingDeferredClear = true
      attachDeferredClearListeners()
    })
}

function handleDocumentCopy(): void {
  if (copyingSecret) return
  // The user copied unrelated text inside this tab; cancel our pending wipe.
  clipboardSeq += 1
  cancelActiveTimer()
  hasManagedSecret = false
  pendingDeferredClear = false
  detachDeferredClearListeners()
}

function handlePageHide(): void {
  clearManagedClipboard()
}

function ensureGlobalListeners(): void {
  if (globalListenersAttached || typeof window === "undefined") return
  globalListenersAttached = true
  if (typeof document !== "undefined") {
    document.addEventListener("copy", handleDocumentCopy)
  }
  window.addEventListener("pagehide", handlePageHide)
}

export function scheduleClipboardClear(seconds: number): void {
  if (typeof window === "undefined") return
  ensureGlobalListeners()
  clipboardSeq += 1
  cancelActiveTimer()
  pendingDeferredClear = false
  detachDeferredClearListeners()
  // Always mark that this session placed a secret on the clipboard so explicit
  // lockVault()/resetVault() still blanks it even when auto-clear is disabled (0s).
  hasManagedSecret = true
  if (seconds <= 0) {
    return
  }
  activeClearTimer = window.setTimeout(() => {
    activeClearTimer = null
    hasManagedSecret = false
    attemptClipboardBlank()
  }, seconds * 1000)
}

/**
 * Cancels any pending wipe timer and immediately attempts to blank the
 * clipboard if this session copied a secret. Called on vault lock / reset
 * and on `pagehide`.
 */
export function clearManagedClipboard(): void {
  if (typeof window === "undefined") return
  cancelActiveTimer()
  if (!hasManagedSecret && !pendingDeferredClear) return
  clipboardSeq += 1
  hasManagedSecret = false
  attemptClipboardBlank()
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
      ensureGlobalListeners()
      copyingSecret = true
      try {
        await navigator.clipboard.writeText(value)
      } catch {
        toast.add({
          title: `Couldn’t copy ${label}`,
          description: "Clipboard permission was denied or unavailable.",
          type: "error",
        })
        return false
      } finally {
        copyingSecret = false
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
