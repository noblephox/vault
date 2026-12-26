"use client"

import { AlertTriangleIcon, InfoIcon } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { type LostWork, useVault } from "@/lib/vault-store"

const LOST: Record<Exclude<LostWork, null>, string> = {
  typed: "What you typed was not saved and is gone.",
  refused: "Your last change was not saved.",
  unsure:
    "Your last change may not have been saved. Check it after you unlock.",
}

/**
 * Why the vault is locked and what was lost with it, on the lock screen. Names
 * no entry. A lock by hand that lost nothing says nothing.
 */
export function LockNotice() {
  const { status, lockedReason, lostWork, lastAutoLockMinutes } = useVault()
  if (!lostWork && lockedReason !== "idle" && lockedReason !== "replaced")
    return null

  let title = "Vault locked"
  let why = ""
  if (lockedReason === "idle") {
    title = "Locked after inactivity"
    why = `Your vault locked automatically after ${lastAutoLockMinutes} ${
      lastAutoLockMinutes === 1 ? "minute" : "minutes"
    } idle.`
  } else if (lockedReason === "replaced") {
    title = "Vault changed somewhere else"
    why =
      status && !status.initialized
        ? "The vault was reset somewhere else, so it is empty now."
        : "The passphrase was changed or the vault was reset somewhere else. Unlock with the new passphrase."
  }
  const plain = lockedReason === "idle" && !lostWork
  return (
    <Alert variant={plain ? "info" : "warn"}>
      {plain ? <InfoIcon aria-hidden /> : <AlertTriangleIcon aria-hidden />}
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        {[why, lostWork && LOST[lostWork]].filter(Boolean).join(" ")}
      </AlertDescription>
    </Alert>
  )
}
