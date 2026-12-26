"use client"

import * as React from "react"

import { toastUndo } from "@/components/kit/undo-toast"
import { toast } from "@/components/ui/toast"
import { ApiError } from "@/lib/api"
import { withMinDuration } from "@/lib/min-duration"
import { describeVaultError, useVault } from "@/lib/vault-store"

import { isConflict } from "./save-refused"

/**
 * How a page tells what became of a change. Nothing is told once the vault is
 * locked: the lock screen names no entry and offers nothing to do in there.
 */
export function useVaultNotices() {
  const { isUnlocked, reloadVault } = useVault()

  /**
   * "Vault changed somewhere else" with its way out, where no form or dialog
   * is open to say so (SaveRefused does). Nothing for another error.
   */
  const tellConflict = React.useCallback(
    (caught: unknown) => {
      if (!isConflict(caught) || !isUnlocked()) return
      let reloading = false
      const id = toast.add({
        title: "Vault changed somewhere else",
        description: "Nothing was saved. Reload, then try again.",
        type: "error",
        timeout: 10_000,
        actionProps: {
          children: "Reload latest",
          onClick: () => {
            if (reloading) return
            reloading = true
            toast.close(id)
            void reloadVault().catch((err: unknown) => {
              if (!isUnlocked()) return
              toast.add({
                title: "Could not reload the vault",
                description: describeVaultError(err),
                type: "error",
              })
            })
          },
        },
      })
    },
    [isUnlocked, reloadVault]
  )

  const tellFailure = React.useCallback(
    (title: string, caught: unknown) => {
      if (!isUnlocked()) return
      if (isConflict(caught)) return tellConflict(caught)
      const unknown = caught instanceof ApiError && caught.outcomeUnknown
      toast.add({
        title: unknown ? "No answer from the server" : title,
        description: describeVaultError(caught),
        type: "error",
      })
    },
    [isUnlocked, tellConflict]
  )

  /** "Deleted ..." with Undo, which `restore` does. */
  const tellDeleted = React.useCallback(
    (name: string, restore: () => Promise<void>) => {
      if (!isUnlocked()) return
      let behind = false
      toastUndo({
        title: `Deleted "${name}"`,
        onUndo: async () => {
          try {
            // The toast waits this long before it says how it went; a lock in
            // that time must be seen here.
            await withMinDuration(async () => {
              if (behind) await reloadVault()
              behind = false
              await restore()
            })
          } catch (caught) {
            if (!isUnlocked()) return
            behind = isConflict(caught)
            if (behind) {
              throw new Error(
                "The vault was changed somewhere else. Try again to restore it in the latest version."
              )
            }
            if (caught instanceof ApiError && caught.outcomeUnknown) {
              throw new ApiError(
                0,
                "The server did not answer. Vault keeps asking and tells you whether it was restored after all.",
                undefined,
                true
              )
            }
            throw caught
          }
        },
      })
    },
    [isUnlocked, reloadVault]
  )

  return { tellConflict, tellFailure, tellDeleted }
}
