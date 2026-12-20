"use client"

import * as React from "react"

import { toast } from "@/components/ui/toast"
import { useVault } from "@/lib/vault-store"

/**
 * Copies sensitive text to the clipboard and schedules an automatic clipboard
 * clear if configured in vault preferences (`clipboard_clear_seconds > 0`).
 */
export function useSecretCopy() {
  const { payload } = useVault()
  const clearSec = payload?.settings.clipboard_clear_seconds ?? 30
  const timerRef = React.useRef<number | null>(null)

  React.useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
    }
  }, [])

  return React.useCallback(
    async (value: string, label: string) => {
      await navigator.clipboard.writeText(value)
      toast.add({
        title: `Copied ${label}`,
        description:
          clearSec > 0
            ? `Clipboard will clear in ${clearSec}s.`
            : undefined,
        type: "success",
      })

      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
      if (clearSec > 0) {
        timerRef.current = window.setTimeout(() => {
          void navigator.clipboard.writeText("").catch(() => {
            // Clipboard write requires document focus in some browsers; ignore quietly.
          })
          timerRef.current = null
        }, clearSec * 1000)
      }
    },
    [clearSec]
  )
}
