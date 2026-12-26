"use client"

import * as React from "react"

import { ActionButton } from "@/components/kit/action-button"
import { DialogError } from "@/components/kit/form-errors"
import { usePendingPhase } from "@/hooks/use-pending-phase"
import { ApiError } from "@/lib/api"
import { describeVaultError, useVault } from "@/lib/vault-store"

/** Somebody else saved first. */
export const isConflict = (caught: unknown) =>
  caught instanceof ApiError && caught.status === 409

/**
 * Why a form was not saved, above its fields. After a conflict the way out
 * stands in it for as long as the reason does, so nothing else tells of it.
 * What was typed stays.
 */
export function SaveRefused({
  reasons,
  conflict,
  onReloaded,
}: {
  /** One reason, in one sentence or two. */
  reasons: readonly string[]
  conflict: boolean
  /** For a form that does not follow the vault by `useLatestRecord`. */
  onReloaded?: () => void
}) {
  const { isUnlocked, reloadVault } = useVault()
  const boxRef = React.useRef<HTMLDivElement>(null)
  const [reloading, setReloading] = React.useState(false)
  const slow = usePendingPhase(reloading, { delayMs: 150, minVisibleMs: 0 })
  const [failed, setFailed] = React.useState<{
    after: readonly string[]
    why: string
  } | null>(null)

  async function reload() {
    if (reloading) return
    // The box goes with its button: the next step is to save again.
    const next = boxRef.current
      ?.closest("form")
      ?.querySelector<HTMLElement>("[type=submit]")
    setReloading(true)
    try {
      await reloadVault()
      onReloaded?.()
      next?.focus({ preventScroll: true })
    } catch (caught) {
      if (isUnlocked())
        setFailed({ after: reasons, why: describeVaultError(caught) })
    } finally {
      setReloading(false)
    }
  }

  const text =
    failed?.after === reasons
      ? `Could not reload the vault. ${failed.why}`
      : reasons.join(" ")
  if (!text) return null
  return (
    <DialogError errors={reasons}>
      {conflict ? (
        <div
          ref={boxRef}
          className="flex flex-wrap items-center gap-x-3 gap-y-2"
        >
          <span className="min-w-0 flex-1 basis-56">{text}</span>
          <ActionButton
            type="button"
            variant="outline"
            busy={slow.show}
            onClick={() => void reload()}
          >
            Reload latest
          </ActionButton>
        </div>
      ) : (
        text
      )}
    </DialogError>
  )
}
