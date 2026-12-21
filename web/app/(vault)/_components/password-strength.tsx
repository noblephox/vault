"use client"

import * as React from "react"
import { CheckIcon } from "lucide-react"

import {
  StatusBadge,
  defineStatuses,
  statusOf,
} from "@/components/kit/status-badge"
import { FieldDescription } from "@/components/ui/field"
import { assessPassphraseStrength } from "@/lib/crypto/password"
import { cn } from "@/lib/utils"

export const STRENGTH_STATUS = defineStatuses({
  empty: { tone: "neutral", label: "Not set" },
  weak: { tone: "danger", label: "Weak" },
  fair: { tone: "warn", label: "Fair" },
  strong: { tone: "info", label: "Strong" },
  very_strong: { tone: "ok", label: "Very strong" },
})

export function strengthKeyOf(score: number, hasValue: boolean) {
  if (!hasValue) return "empty"
  if (score <= 1) return "weak"
  if (score === 2) return "fair"
  if (score === 3) return "strong"
  return "very_strong"
}

function segmentToneClass(score: number, active: boolean) {
  if (!active) return "bg-track"
  if (score <= 1) return "bg-chart-danger"
  if (score === 2) return "bg-chart-warn"
  if (score === 3) return "bg-chart-info"
  return "bg-chart-ok"
}

/**
 * 4-segment semantic passphrase strength meter (Option A from vault-ui-ux-r2).
 * Calm empty state (no "Not set" pill noise) while keeping a fixed vertical
 * footprint so layout never shifts as the user types.
 */
export function PasswordStrength({
  passphrase,
  label = "Passphrase strength",
  emptyHint = "Use at least 10 characters; keys derive locally with Argon2id.",
  showHint = true,
  hideDescription = false,
}: {
  passphrase: string
  label?: string
  emptyHint?: string
  showHint?: boolean
  /** Suppresses FieldDescription while a sibling FieldError is shown. */
  hideDescription?: boolean
}) {
  const strength = assessPassphraseStrength(passphrase)
  const hasValue = passphrase.length > 0
  const key = strengthKeyOf(strength.score, hasValue)
  const look = statusOf(STRENGTH_STATUS, key)

  return (
    <div className="grid gap-1.5 pt-1">
      <div className="flex min-h-5 items-center justify-between gap-2">
        {hasValue ? (
          <StatusBadge look={look} size="compact" />
        ) : (
          <span className="text-xs text-muted-foreground">
            Minimum 10 characters
          </span>
        )}
        <span className="text-xs text-muted-foreground tabular-nums">
          {hasValue ? `~${strength.entropyBits} bits` : "Argon2id"}
        </span>
      </div>
      <div
        role="meter"
        data-slot="progress-track"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={4}
        aria-valuenow={hasValue ? strength.score : 0}
        aria-valuetext={
          hasValue ? `${look.label} (${strength.score} of 4)` : "Not entered"
        }
        className="grid grid-cols-4 gap-1"
      >
        {[1, 2, 3, 4].map((step) => (
          <span
            key={step}
            className={cn(
              "h-1.5 rounded-full transition-colors duration-200",
              segmentToneClass(strength.score, hasValue && strength.score >= step)
            )}
          />
        ))}
      </div>
      {showHint && !hideDescription ? (
        <FieldDescription>
          {hasValue ? strength.hint : emptyHint}
        </FieldDescription>
      ) : null}
    </div>
  )
}

export function PassphraseMatchIndicator({
  passphrase,
  confirm,
}: {
  passphrase: string
  confirm: string
}) {
  const matches = confirm.length > 0 && confirm === passphrase

  return (
    <div className="flex min-h-4 items-center justify-between gap-2 pt-0.5 text-xs">
      <span className="text-muted-foreground">
        {confirm.length > 0 ? "Confirmation" : ""}
      </span>
      {confirm.length > 0 ? (
        matches ? (
          <span className="inline-flex items-center gap-1 text-ok-label">
            <CheckIcon className="size-3.5 text-ok-icon" aria-hidden />
            Passphrases match
          </span>
        ) : (
          <span className="text-danger-label">Does not match yet</span>
        )
      ) : null}
    </div>
  )
}
