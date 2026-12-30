"use client"

import * as React from "react"
import { EyeIcon, EyeOffIcon } from "lucide-react"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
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
  /**
   * The secret of an entry, not the vault's passphrase. To a browser a password
   * field is a login of this site: it fills the saved passphrase into it, and offers
   * to save an entry's password in the passphrase's place. So this one is a text
   * field that shows dots.
   */
  ofEntry?: boolean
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
  ofEntry = false,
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
  const ownRef = React.useRef<HTMLInputElement | null>(null)
  React.useImperativeHandle(inputRef, () => ownRef.current!)
  // What was typed (or filled in) before the page was ready stands in the field,
  // but nobody was told: say it once.
  const early = React.useEffectEvent(() => {
    const typed = ownRef.current?.value ?? ""
    if (typed !== value) onChange(typed)
  })
  React.useEffect(() => early(), [])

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

  const toggleLabel = isRevealed ? hideLabel : showLabel

  return (
    <InputGroup className={cn(className)}>
      <InputGroupInput
        ref={ownRef}
        id={id}
        name={name}
        type={isRevealed || ofEntry ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        autoComplete={ofEntry ? "off" : autoComplete}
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
        className={cn(
          mono && "font-mono text-xs leading-5",
          ofEntry && !isRevealed && "[-webkit-text-security:disc]"
        )}
      />
      <InputGroupAddon align="inline-end">
        <Tooltip>
          <TooltipTrigger
            render={
              <InputGroupButton
                type="button"
                size="icon-xs"
                disabled={disabled || busy}
                aria-label={toggleLabel}
                aria-pressed={isRevealed}
                onClick={toggle}
              >
                {isRevealed ? (
                  <EyeOffIcon aria-hidden />
                ) : (
                  <EyeIcon aria-hidden />
                )}
              </InputGroupButton>
            }
          />
          <TooltipContent>{toggleLabel}</TooltipContent>
        </Tooltip>
        {endAddon}
      </InputGroupAddon>
    </InputGroup>
  )
}
