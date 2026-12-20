"use client"

import * as React from "react"
import { EyeIcon, EyeOffIcon } from "lucide-react"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { TOUCH_FIELD } from "@/lib/touch-field"
import { cn } from "@/lib/utils"

export type PasswordInputProps = {
  id?: string
  name?: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  autoComplete?: string
  autoFocus?: boolean
  disabled?: boolean
  /** Masks the value and disables the toggle while an async crypto/submit op is running. */
  busy?: boolean
  invalid?: boolean
  mono?: boolean
  showLabel?: string
  hideLabel?: string
  /** Optional controlled visibility (for paired fields or parent-controlled masking). */
  revealed?: boolean
  onRevealedChange?: (next: boolean) => void
  /** Optional extra trailing addon (e.g. a copy button) placed beside the eye toggle. */
  endAddon?: React.ReactNode
  inputRef?: React.Ref<HTMLInputElement>
  className?: string
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>
}

export function PasswordInput({
  id,
  name,
  value,
  onChange,
  placeholder,
  autoComplete,
  autoFocus,
  disabled = false,
  busy = false,
  invalid = false,
  mono = false,
  showLabel = "Show passphrase",
  hideLabel = "Hide passphrase",
  revealed,
  onRevealedChange,
  endAddon,
  inputRef,
  className,
  onKeyDown,
}: PasswordInputProps) {
  const [internalRevealed, setInternalRevealed] = React.useState(false)
  const [prevBusy, setPrevBusy] = React.useState(busy)
  const isControlled = revealed !== undefined
  if (busy !== prevBusy) {
    setPrevBusy(busy)
    if (busy && !isControlled) {
      setInternalRevealed(false)
    }
  }
  const rawRevealed = isControlled ? revealed : internalRevealed
  const isRevealed = busy ? false : rawRevealed

  const toggle = () => {
    const next = !rawRevealed
    if (isControlled) {
      onRevealedChange?.(next)
    } else {
      setInternalRevealed(next)
    }
  }

  return (
    <InputGroup className={cn(TOUCH_FIELD, className)}>
      <InputGroupInput
        ref={inputRef}
        id={id}
        name={name}
        type={isRevealed ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        disabled={disabled || busy}
        aria-invalid={invalid || undefined}
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        data-1p-ignore="true"
        data-lpignore="true"
        data-bwignore="true"
        data-form-type="other"
        translate="no"
        className={mono ? "font-mono" : undefined}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          type="button"
          size="icon-xs"
          disabled={disabled || busy}
          aria-label={isRevealed ? hideLabel : showLabel}
          aria-pressed={isRevealed}
          onClick={toggle}
        >
          {isRevealed ? (
            <EyeOffIcon aria-hidden />
          ) : (
            <EyeIcon aria-hidden />
          )}
        </InputGroupButton>
        {endAddon}
      </InputGroupAddon>
    </InputGroup>
  )
}
