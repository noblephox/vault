"use client"

import * as React from "react"

import { toast } from "@/components/ui/toast"
import { ashyStorageKey } from "@/lib/utils"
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

// When the clipboard is to be blank, for the page a reload brings: a time and
// nothing else. In sessionStorage, so it is this tab's alone.
const DUE_KEY = ashyStorageKey("clipboard-due")
const MAX_CLEAR_MS = 300_000

function markDue(at: number | null): void {
  try {
    if (at === null) window.sessionStorage.removeItem(DUE_KEY)
    else window.sessionStorage.setItem(DUE_KEY, String(at))
  } catch {
    // Storage off: a reload then leaves the clipboard as it is.
  }
}

function blanked(): void {
  pendingDeferredClear = false
  markDue(null)
  detachDeferredClearListeners()
}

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
  // The listeners stay until it worked: a focus may not be enough for the
  // browser, and the click right after it is.
  attemptClipboardBlank()
}

function attachDeferredClearListeners(): void {
  if (deferredListenersAttached || typeof window === "undefined") return
  deferredListenersAttached = true
  window.addEventListener("focus", handleDeferredRetry)
  window.addEventListener("pointerdown", handleDeferredRetry)
  window.addEventListener("keydown", handleDeferredRetry)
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
        blanked()
      })
      .catch(() => {})
    return
  }

  void navigator.clipboard
    .writeText("")
    .then(() => {
      if (seq !== clipboardSeq) return
      blanked()
    })
    .catch(() => {
      if (seq !== clipboardSeq) return
      pendingDeferredClear = true
      attachDeferredClearListeners()
    })
}

/**
 * Whether this copy or cut puts something into the clipboard. With nothing
 * selected, or in a masked field, the browser leaves it as it is, and what
 * Vault copied is still there. When in doubt: yes, so that Vault never wipes
 * what the person copied.
 */
function replacesClipboard(event: ClipboardEvent): boolean {
  if (event.defaultPrevented)
    return event.clipboardData ? event.clipboardData.types.length > 0 : true
  const field = event.target
  const cut = event.type === "cut"
  if (
    field instanceof HTMLInputElement ||
    field instanceof HTMLTextAreaElement
  ) {
    if (field.type === "password" || (cut && field.readOnly)) return false
    // A selection inside a field is not in getSelection() everywhere. Some
    // kinds of field do not tell: null.
    const { selectionStart, selectionEnd } = field
    return selectionStart === null || selectionStart !== selectionEnd
  }
  return !cut && Boolean(document.getSelection()?.toString())
}

function handleDocumentCopy(event: ClipboardEvent): void {
  if (copyingSecret || !replacesClipboard(event)) return
  // The user copied unrelated text inside this tab; cancel our pending wipe.
  clipboardSeq += 1
  cancelActiveTimer()
  hasManagedSecret = false
  blanked()
}

function handlePageHide(): void {
  clearManagedClipboard()
}

function ensureGlobalListeners(): void {
  if (globalListenersAttached || typeof window === "undefined") return
  globalListenersAttached = true
  if (typeof document !== "undefined") {
    document.addEventListener("copy", handleDocumentCopy)
    document.addEventListener("cut", handleDocumentCopy)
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
    markDue(null)
    return
  }
  markDue(Date.now() + seconds * 1000)
  clearIn(seconds * 1000)
}

function clearIn(ms: number): void {
  activeClearTimer = window.setTimeout(() => {
    activeClearTimer = null
    hasManagedSecret = false
    attemptClipboardBlank()
  }, ms)
}

/** After a reload: goes on with the clear the page before had promised. */
export function resumeClipboardClear(): void {
  if (typeof window === "undefined" || hasManagedSecret) return
  let due = 0
  try {
    due = Number(window.sessionStorage.getItem(DUE_KEY))
  } catch {
    // Storage off.
  }
  if (!due) return
  ensureGlobalListeners()
  hasManagedSecret = true
  clearIn(Math.min(MAX_CLEAR_MS, Math.max(0, due - Date.now())))
}

/**
 * Whether this browser lets a page write to the clipboard without a click or
 * a key press just before. Chromium answers; Safari and Firefox do not know
 * the question, and refuse the write.
 */
async function clearsByItself(): Promise<boolean> {
  try {
    const { state } = await navigator.permissions.query({
      name: "clipboard-write" as PermissionName,
    })
    return state === "granted"
  } catch {
    return false
  }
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
          title: `Could not copy ${label}`,
          description: "Clipboard permission was denied or unavailable.",
          type: "error",
        })
        return false
      } finally {
        copyingSecret = false
      }

      scheduleClipboardClear(clearSec)

      if (!options?.silent) {
        const timed = clearSec > 0 && (await clearsByItself())
        toast.add({
          title: `Copied ${label}`,
          description:
            clearSec <= 0
              ? undefined
              : timed
                ? `Clears in ${clearSec}s while this tab stays active.`
                : `After ${clearSec}s, your next click or key press in Vault clears it.`,
          type: "success",
        })
      }
      return true
    },
    [clearSec]
  )
}
