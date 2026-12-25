"use client"

import * as React from "react"
import { CheckIcon } from "lucide-react"

import {
  StatusBadge,
  defineStatuses,
  statusOf,
} from "@/components/kit/status-badge"
import { FieldDescription, FieldError } from "@/components/ui/field"
import { joinLetters, samePassphrase } from "@/lib/crypto/passphrase-forms"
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
 * How hard the passphrase is to guess: its label, four bars and one line of
 * advice. Everything has its room from the start, so typing moves nothing.
 */
export function PasswordStrength({
  passphrase,
  label = "Passphrase strength",
  hideDescription = false,
  error,
}: {
  passphrase: string
  label?: string
  /** Leaves the advice out while the form shows a FieldError of its own. */
  hideDescription?: boolean
  /** What is wrong with the passphrase, in the place of the advice. */
  error?: string | null
}) {
  const strength = assessPassphraseStrength(passphrase)
  const hasValue = passphrase.length > 0
  const key = strengthKeyOf(strength.score, hasValue)
  const look = statusOf(STRENGTH_STATUS, key)

  return (
    <div className="grid gap-1.5 pt-1">
      <div className="flex h-5.5 items-center justify-between gap-2 text-xs text-muted-foreground">
        {hasValue ? (
          <>
            <StatusBadge look={look} size="compact" />
            <span className="tabular-nums">~{strength.entropyBits} bits</span>
          </>
        ) : (
          <span>At least 10 characters</span>
        )}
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
              segmentToneClass(
                strength.score,
                hasValue && strength.score >= step
              )
            )}
          />
        ))}
      </div>
      {error ? (
        <FieldError>{error}</FieldError>
      ) : hideDescription ? null : (
        <FieldDescription>{strength.hint}</FieldDescription>
      )}
    </div>
  )
}

/**
 * The line under the field that repeats a passphrase: what to do, then whether
 * both are the same. Never empty and never red before a letter is wrong.
 */
export function PassphraseMatchIndicator({
  passphrase,
  confirm,
  error,
}: {
  passphrase: string
  confirm: string
  /** What the form says about it, in the same place. */
  error?: string | null
}) {
  if (error) return <FieldError>{error}</FieldError>
  if (confirm && samePassphrase(confirm, passphrase)) {
    return (
      <FieldDescription className="flex items-center gap-1 text-ok-label">
        <CheckIcon className="size-3.5 text-ok-icon" aria-hidden />
        Passphrases match
      </FieldDescription>
    )
  }
  if (!joinLetters(passphrase).startsWith(joinLetters(confirm))) {
    return (
      <FieldDescription className="text-danger-label">
        Does not match
      </FieldDescription>
    )
  }
  return <FieldDescription>Type the same passphrase again.</FieldDescription>
}
