"use client"

import * as React from "react"
import {
  CheckIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  Trash2Icon,
} from "lucide-react"

import { ActionButton } from "@/components/kit/action-button"
import { ConfirmDialog } from "@/components/kit/confirm-dialog"
import { CopyButton } from "@/components/kit/copy-button"
import { Disclosure } from "@/components/kit/disclosure"
import { FormField } from "@/components/kit/form-layout"
import { type FormSpec, useFormState } from "@/components/kit/form-state"
import { LeaveGuardDialog, useCloseGuard } from "@/components/kit/leave-guard"
import { NumberField } from "@/components/kit/number-field"
import { SelectField } from "@/components/kit/select-field"
import { Time } from "@/components/kit/time"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { ApiError } from "@/lib/api"
import {
  type TotpAlgorithm,
  type TotpDigits,
  buildOtpAuthUri,
  decodeBase32,
  isValidBase32Secret,
  normalizeBase32Secret,
  parseOtpAuthUri,
} from "@/lib/crypto/totp"
import type { TotpEntry } from "@/lib/crypto/vault-schema"
import { applyTagSuggestion, suggestTags } from "@/lib/tag-suggestions"
import { useSecretCopy } from "@/lib/use-clipboard-clear"
import { useSingleTotpPreview } from "@/lib/use-totp-codes"
import { cn } from "@/lib/utils"
import { saveRefusal, useVault } from "@/lib/vault-store"
import { useLatestRecord } from "@/lib/use-latest-record"

import { ChangedElsewhere } from "./changed-elsewhere"
import { PasswordInput } from "./password-input"
import { SaveRefused, isConflict } from "./save-refused"
import { TagSuggestions } from "./tag-suggestions"

type TotpDraft = {
  issuer: string
  account: string
  secret: string
  algorithm: TotpAlgorithm
  digits: TotpDigits
  period: number
  tags: string
  notes: string
}

function formatAlg(alg: TotpAlgorithm): string {
  if (alg === "SHA256") return "SHA-256"
  if (alg === "SHA512") return "SHA-512"
  return "SHA-1"
}

function parseTags(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
    )
  )
}

const SPEC: FormSpec<TotpDraft> = {
  issuer: {
    label: "Issuer",
    check: (v) => (!v.trim() ? "Enter an issuer" : null),
  },
  account: { label: "Account" },
  secret: {
    label: "Secret key",
    check: (v) => {
      if (!v.trim()) return "Enter the secret key"
      if (/[^A-Z2-7]/.test(normalizeBase32Secret(v)))
        return "Only the letters A to Z and the digits 2 to 7 are allowed"
      try {
        const bytes = decodeBase32(v)
        try {
          if (bytes.byteLength < 10) {
            return "The secret key is too short: it needs at least 16 characters"
          }
          return null
        } finally {
          bytes.fill(0)
        }
      } catch {
        return "The secret key is not complete: a character is missing or too many"
      }
    },
    show: (_v, role) =>
      role === "from" ? "current secret key" : "updated secret key",
  },
  algorithm: {
    label: "Algorithm",
    show: (v) => formatAlg(v),
  },
  digits: {
    label: "Digits",
    show: (v) => `${v} digits`,
  },
  period: {
    label: "Period",
    check: (v) =>
      v < 15 || v > 120 ? "Period must be between 15 and 120 seconds" : null,
    show: (v) => `${v}s`,
  },
  tags: { label: "Tags" },
  notes: { label: "Notes" },
}

function draftFromTotp(entry: TotpEntry | null): TotpDraft {
  if (!entry) {
    return {
      issuer: "",
      account: "",
      secret: "",
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      tags: "",
      notes: "",
    }
  }
  return {
    issuer: entry.issuer,
    account: entry.account,
    secret: entry.secret,
    algorithm: entry.algorithm,
    digits: entry.digits,
    period: entry.period,
    tags: entry.tags.join(", "),
    notes: entry.notes,
  }
}

export function TotpEditorDialog({
  open,
  session,
  entry,
  entries,
  existingTags = [],
  onOpenChange,
  onExited,
  onSave,
  onDelete,
  focusAfterDelete,
}: {
  open: boolean
  session: number
  entry: TotpEntry | null
  /** The vault's entries as they are now, to notice a change made elsewhere. */
  entries?: readonly TotpEntry[]
  existingTags?: readonly string[]
  onOpenChange: (open: boolean) => void
  onExited?: () => void
  onSave: (
    data: Omit<TotpEntry, "id" | "created_at" | "updated_at"> & { id?: string }
  ) => Promise<unknown>
  onDelete?: (entry: TotpEntry) => Promise<void>
  /** Where the focus goes after a delete made here; null without one. */
  focusAfterDelete?: () => HTMLElement | null
}) {
  const id = React.useId()
  const copySecret = useSecretCopy()
  const { form, formRef } = useFormState<TotpDraft>(
    draftFromTotp(entry),
    SPEC,
    {
      isNew: !entry,
    }
  )

  const [uriInput, setUriInput] = React.useState("")
  const [uriError, setUriError] = React.useState<string | null>(null)
  const [uriDisclosureOpen, setUriDisclosureOpen] = React.useState(false)
  const [showSecret, setShowSecret] = React.useState(false)
  const [copiedSecret, setCopiedSecret] = React.useState(false)
  const [showExportUri, setShowExportUri] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  // One id for one new entry, however often its save has to be tried.
  const [newId, setNewId] = React.useState(() => crypto.randomUUID())
  const [sent, setSent] = React.useState<{
    typed: TotpDraft
    stored: TotpDraft
  } | null>(null)
  const { meta } = useVault()
  const current = entries?.find((e) => e.id === (entry?.id ?? newId))
  // Its own delete takes the entry away too. Once closed, the dialog keeps its
  // last look until it is gone.
  const [removing, setRemoving] = React.useState(false)
  const [deleted, setDeleted] = React.useState(false)
  const gone = Boolean(entry && entries && !current && !removing)
  if (open && gone !== deleted) setDeleted(gone)
  const [conflict, setConflict] = React.useState(false)
  const latest = useLatestRecord({
    form,
    source: entries,
    record: current,
    toDraft: draftFromTotp,
    hold: saving || removing || !open,
    sent,
  })
  const [confirmDeleteOpen, setConfirmDeleteOpen] = React.useState(false)

  const copyTimerRef = React.useRef<number | null>(null)
  const tagsInputRef = React.useRef<HTMLInputElement>(null)

  const clearTimers = React.useCallback(() => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = null
    }
  }, [])

  React.useEffect(() => {
    clearTimers()
    return clearTimers
  }, [session, clearTimers])

  // Reset form AND all controlled disclosure/secret states on every session open.
  const [lastSession, setLastSession] = React.useState(session)
  if (lastSession !== session) {
    setLastSession(session)
    setNewId(crypto.randomUUID())
    setSent(null)
    setSaving(false)
    setRemoving(false)
    latest.restart()
    form.saveAs(draftFromTotp(entry))
    setUriInput("")
    setUriError(null)
    setUriDisclosureOpen(false)
    setShowSecret(false)
    setCopiedSecret(false)
    setShowExportUri(false)
    setConfirmDeleteOpen(false)
  }

  const guardedOnOpenChange = React.useCallback(
    (next: boolean) => {
      if (!next && saving) return
      onOpenChange(next)
    },
    [onOpenChange, saving]
  )

  const hasPendingUri = Boolean(uriInput.trim())
  const closeGuard = useCloseGuard({
    open,
    onOpenChange: guardedOnOpenChange,
    dirty: form.dirty || hasPendingUri,
  })

  const secretVal = form.draft.secret
  const algVal = form.draft.algorithm
  const digitsVal = form.draft.digits
  const periodVal = form.draft.period

  const validPeriod =
    Number.isInteger(periodVal) && periodVal >= 15 && periodVal <= 120
  const validPreviewInput =
    open && isValidBase32Secret(secretVal) && validPeriod
  const previewParams = React.useMemo(
    () =>
      validPreviewInput
        ? {
            secret: secretVal,
            algorithm: algVal,
            digits: digitsVal,
            period: periodVal,
          }
        : null,
    [validPreviewInput, secretVal, algVal, digitsVal, periodVal]
  )
  const activePreview = useSingleTotpPreview(previewParams)

  // Export URI is shown in Edit mode only and reflects live draft edits.
  const exportUri = React.useMemo(() => {
    if (
      !entry ||
      !isValidBase32Secret(form.draft.secret) ||
      !form.draft.issuer.trim() ||
      !Number.isInteger(form.draft.period) ||
      form.draft.period < 15 ||
      form.draft.period > 120
    ) {
      return ""
    }
    return buildOtpAuthUri({
      issuer: form.draft.issuer.trim(),
      account: form.draft.account.trim(),
      secret: form.draft.secret,
      algorithm: form.draft.algorithm,
      digits: form.draft.digits,
      period: form.draft.period,
    })
  }, [
    entry,
    form.draft.issuer,
    form.draft.account,
    form.draft.secret,
    form.draft.algorithm,
    form.draft.digits,
    form.draft.period,
  ])

  function applyOtpAuthUri(raw: string) {
    setUriError(null)
    if (!raw.trim()) return
    // The first field of the form: a secret key is put here as well.
    if (isValidBase32Secret(raw)) {
      form.set("secret", raw.trim())
      setUriInput("")
      setUriDisclosureOpen(false)
      toast.add({ title: "Filled in the secret key", type: "success" })
      if (!form.draft.issuer.trim())
        document.getElementById(`${id}-issuer`)?.focus()
      return
    }
    try {
      const parsed = parseOtpAuthUri(raw)
      form.set("issuer", parsed.issuer)
      form.set("account", parsed.account)
      form.set("secret", parsed.secret)
      form.set("algorithm", parsed.algorithm)
      form.set("digits", parsed.digits)
      form.set("period", parsed.period)
      setUriInput("")
      setUriDisclosureOpen(false)
      toast.add({
        title: "Filled in from the setup link",
        type: "success",
      })
    } catch (caught) {
      setUriError(
        caught instanceof Error ? caught.message : "Could not read the link"
      )
    }
  }

  async function handleCopyDraftSecret() {
    if (!form.draft.secret) return
    const ok = await copySecret(
      normalizeBase32Secret(form.draft.secret),
      "secret key"
    )
    if (!ok) return
    setCopiedSecret(true)
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedSecret(false)
      copyTimerRef.current = null
    }, 1600)
  }

  function addQuickTag(tag: string) {
    form.set("tags", applyTagSuggestion(form.draft.tags, tag, existingTags))
    tagsInputRef.current?.focus()
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    if (!form.check()) return

    setShowSecret(false)
    setShowExportUri(false)
    setSaving(true)
    const draft = form.draft
    const data = {
      id: entry?.id ?? newId,
      issuer: draft.issuer.trim(),
      account: draft.account.trim(),
      secret: normalizeBase32Secret(draft.secret),
      algorithm: draft.algorithm,
      digits: draft.digits,
      period: draft.period,
      tags: parseTags(draft.tags),
      notes: draft.notes.trim(),
      favorite: entry?.favorite ?? false,
    }
    try {
      await onSave(data)
      toast.add({
        title: "Saved one-time code",
        type: "success",
      })
      onOpenChange(false)
    } catch (caught) {
      if (caught instanceof ApiError && caught.outcomeUnknown) {
        setSent({
          typed: draft,
          stored: { ...data, tags: data.tags.join(", ") },
        })
      }
      setConflict(isConflict(caught))
      form.refuse({}, saveRefusal(caught))
      setSaving(false)
    }
  }

  async function handleDelete(target: TotpEntry) {
    setRemoving(true)
    try {
      await onDelete?.(target)
    } catch (caught) {
      setRemoving(false)
      if (!isConflict(caught)) throw caught
      // Told in the form, where the way out is.
      setConflict(true)
      form.refuse({}, [
        "The vault was changed somewhere else, so this was not deleted. Reload the latest version, then try again.",
      ])
      return
    }
    onOpenChange(false)
  }

  const suggestedTags = suggestTags(existingTags, form.draft.tags, 8)
  const labelWithAccount = entry
    ? entry.account
      ? `${entry.issuer} (${entry.account})`
      : entry.issuer
    : ""

  const renderUriImportField = (showFieldLabel: boolean) => (
    <Field data-invalid={uriError ? "true" : undefined}>
      {showFieldLabel ? (
        <FieldLabel htmlFor={`${id}-uri`} optional>
          Setup link
        </FieldLabel>
      ) : null}
      <div className="flex items-center gap-2">
        <Input
          id={`${id}-uri`}
          type="text"
          aria-label={showFieldLabel ? undefined : "New setup link"}
          disabled={saving}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          translate="no"
          aria-invalid={Boolean(uriError) || undefined}
          className="font-mono text-xs"
          value={uriInput}
          onChange={(e) => {
            setUriInput(e.target.value)
            setUriError(null)
          }}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData("text")
            if (
              pasted.trim().toLowerCase().startsWith("otpauth://") ||
              isValidBase32Secret(pasted)
            ) {
              e.preventDefault()
              setUriInput(pasted)
              applyOtpAuthUri(pasted)
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              applyOtpAuthUri(uriInput)
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          disabled={saving || !uriInput.trim()}
          className="max-sm:h-10 pointer-coarse:h-10"
          onClick={() => applyOtpAuthUri(uriInput)}
        >
          Fill in
        </Button>
      </div>
      {uriError ? (
        <FieldError>{uriError}</FieldError>
      ) : (
        <FieldDescription>It starts with otpauth://</FieldDescription>
      )}
    </Field>
  )

  const previewRemaining = activePreview?.remainingSec ?? periodVal
  const previewPct = activePreview
    ? Math.max(0, Math.min(100, activePreview.progress))
    : 0
  const previewDanger = Boolean(activePreview) && previewRemaining <= 3
  const previewWarn =
    Boolean(activePreview) && !previewDanger && previewRemaining <= 5

  const leaveChanges = [
    ...form.changes.map((c) => c.label),
    ...(hasPendingUri ? ["Setup link"] : []),
  ]

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && saving) return
        closeGuard.onOpenChange(next)
      }}
      onOpenChangeComplete={(isOpen) => {
        if (!isOpen) {
          clearTimers()
          setSaving(false)
          setRemoving(false)
          form.saveAs(draftFromTotp(null))
          setUriInput("")
          setUriError(null)
          setUriDisclosureOpen(false)
          setShowSecret(false)
          setCopiedSecret(false)
          setShowExportUri(false)
          setConfirmDeleteOpen(false)
          onExited?.()
        }
      }}
    >
      <DialogContent finalFocus={() => focusAfterDelete?.() ?? true}>
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          noValidate
          className="contents"
        >
          <DialogHeader>
            <DialogTitle>
              {entry ? "Edit one-time code" : "New one-time code"}
            </DialogTitle>
          </DialogHeader>

          <DialogBody>
            <FieldGroup>
              <SaveRefused reasons={form.otherErrors} conflict={conflict} />
              <ChangedElsewhere
                fields={latest.changedOnBothSides}
                deleted={deleted}
              />

              {entry ? (
                <Disclosure
                  summary="Fill in from a new setup link"
                  open={uriDisclosureOpen}
                  onOpenChange={setUriDisclosureOpen}
                >
                  {renderUriImportField(false)}
                </Disclosure>
              ) : (
                renderUriImportField(true)
              )}

              <FormField form={form} name="issuer" id={`${id}-issuer`}>
                {({ id: fieldId, value, onChange, invalid }) => (
                  <Input
                    id={fieldId}
                    disabled={saving}
                    autoComplete="off"
                    aria-invalid={invalid || undefined}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                  />
                )}
              </FormField>

              <FormField
                form={form}
                name="account"
                id={`${id}-account`}
                optional
              >
                {({ id: fieldId, value, onChange }) => (
                  <Input
                    id={fieldId}
                    disabled={saving}
                    autoComplete="off"
                    spellCheck={false}
                    autoCapitalize="none"
                    autoCorrect="off"
                    translate="no"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                  />
                )}
              </FormField>

              <FormField form={form} name="secret" id={`${id}-secret`}>
                {({ id: fieldId, value, onChange, invalid }) => (
                  <PasswordInput
                    id={fieldId}
                    mono
                    // The browser's password manager notes the text typed beside a password
                    // on disk, also when nobody saves it there. It leaves this kind alone.
                    autoComplete="one-time-code"
                    busy={saving}
                    invalid={invalid}
                    revealed={showSecret}
                    onRevealedChange={setShowSecret}
                    showLabel="Show secret key"
                    hideLabel="Hide secret key"
                    value={value}
                    onChange={onChange}
                    endAddon={
                      <Tooltip>
                        <TooltipTrigger
                          closeOnClick={false}
                          render={
                            <InputGroupButton
                              type="button"
                              size="icon-xs"
                              disabled={saving || !value.trim()}
                              aria-label="Copy secret key"
                              onClick={() => void handleCopyDraftSecret()}
                            >
                              <span
                                aria-hidden
                                className="inline-grid place-items-center"
                              >
                                <CopyIcon
                                  className={cn(
                                    "col-start-1 row-start-1 transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
                                    copiedSecret
                                      ? "scale-50 opacity-0"
                                      : "scale-100 opacity-100"
                                  )}
                                />
                                <CheckIcon
                                  data-copy-tick=""
                                  className={cn(
                                    "col-start-1 row-start-1 text-ok-icon transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
                                    copiedSecret
                                      ? "scale-100 opacity-100"
                                      : "scale-50 opacity-0"
                                  )}
                                />
                              </span>
                            </InputGroupButton>
                          }
                        />
                        <TooltipContent>
                          {copiedSecret ? "Copied" : "Copy secret key"}
                        </TooltipContent>
                      </Tooltip>
                    }
                  />
                )}
              </FormField>

              {/* Reserved-height live preview matching TotpCard geometry */}
              <div className="flex min-h-16 items-center justify-between gap-3 rounded-lg border border-border bg-control-readonly px-3 py-2">
                {activePreview ? (
                  <>
                    <div className="flex min-w-0 flex-col">
                      <span className="text-xs text-muted-foreground">
                        Live preview
                      </span>
                      <span
                        className="inline-flex items-baseline gap-1.5 font-mono text-lg font-medium whitespace-nowrap text-foreground tabular-nums"
                        translate="no"
                      >
                        {activePreview.formatted
                          .trim()
                          .split(/\s+/)
                          .map((part, idx) => (
                            <span key={idx}>{part}</span>
                          ))}
                      </span>
                    </div>
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <div
                        role="meter"
                        data-slot="progress-track"
                        aria-label="Preview code expiry"
                        aria-valuemin={0}
                        aria-valuemax={activePreview.periodSec}
                        aria-valuenow={activePreview.remainingSec}
                        aria-valuetext={`${activePreview.remainingSec}s remaining of ${activePreview.periodSec}s`}
                        className="h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-track"
                      >
                        <div
                          className={cn(
                            "h-full rounded-full motion-reduce:transition-none",
                            activePreview.justRolled
                              ? "transition-none"
                              : "transition-[width,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
                            previewDanger
                              ? "bg-chart-danger"
                              : previewWarn
                                ? "bg-chart-warn"
                                : "bg-chart-value"
                          )}
                          style={{ width: `${previewPct}%` }}
                        />
                      </div>
                      <span
                        className={cn(
                          "min-w-8 shrink-0 text-right text-xs font-medium tabular-nums transition-colors duration-200",
                          previewDanger
                            ? "text-danger-label"
                            : previewWarn
                              ? "text-warn-label"
                              : "text-muted-foreground"
                        )}
                      >
                        {activePreview.remainingSec}s
                      </span>
                      <CopyButton
                        value={activePreview.code}
                        label="preview code"
                        size="icon-xs"
                        onCopy={(val) => copySecret(val, "preview code")}
                      />
                    </div>
                  </>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    The code shows here once the secret key is right
                  </span>
                )}
              </div>

              {/* Side by side where the dialog has the room */}
              <div className="@container/totp-params">
                <div className="grid grid-cols-1 gap-4 @[26rem]/totp-params:grid-cols-3">
                  <FormField form={form} name="algorithm" id={`${id}-alg`}>
                    {({ id: fieldId, labelId, value, onChange }) => (
                      <SelectField
                        id={fieldId}
                        labelledBy={labelId}
                        disabled={saving}
                        value={value}
                        options={[
                          { value: "SHA1", label: "SHA-1" },
                          { value: "SHA256", label: "SHA-256" },
                          { value: "SHA512", label: "SHA-512" },
                        ]}
                        onValueChange={(val) => {
                          if (
                            val === "SHA1" ||
                            val === "SHA256" ||
                            val === "SHA512"
                          ) {
                            onChange(val)
                          }
                        }}
                      />
                    )}
                  </FormField>

                  <FormField form={form} name="digits" id={`${id}-digits`}>
                    {({ id: fieldId, labelId, value, onChange }) => (
                      <SelectField
                        id={fieldId}
                        labelledBy={labelId}
                        disabled={saving}
                        value={String(value)}
                        options={[
                          { value: "6", label: "6 digits" },
                          { value: "8", label: "8 digits" },
                        ]}
                        onValueChange={(val) => {
                          onChange(val === "8" ? 8 : 6)
                        }}
                      />
                    )}
                  </FormField>

                  <FormField form={form} name="period" id={`${id}-period`}>
                    {({ id: fieldId, value, onChange, invalid }) => (
                      <NumberField
                        id={fieldId}
                        min={15}
                        max={120}
                        step={5}
                        unit="s"
                        disabled={saving}
                        invalid={invalid}
                        value={value}
                        onValueChange={(val) => {
                          if (typeof val === "number") onChange(val)
                        }}
                      />
                    )}
                  </FormField>
                </div>
              </div>

              <FormField form={form} name="tags" id={`${id}-tags`} optional>
                {({ id: fieldId, value, onChange }) => (
                  <div className="grid grid-cols-1 gap-1.5">
                    <Input
                      ref={tagsInputRef}
                      id={fieldId}
                      disabled={saving}
                      autoComplete="off"
                      value={value}
                      onChange={(e) => onChange(e.target.value)}
                    />
                    <span className="text-xs text-muted-foreground">
                      Separate tags with commas
                    </span>
                    <TagSuggestions
                      tags={suggestedTags}
                      disabled={saving}
                      onPick={addQuickTag}
                    />
                  </div>
                )}
              </FormField>

              <FormField form={form} name="notes" id={`${id}-notes`} optional>
                {({ id: fieldId, value, onChange }) => (
                  <Textarea
                    id={fieldId}
                    rows={3}
                    disabled={saving}
                    autoComplete="off"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                  />
                )}
              </FormField>

              {exportUri ? (
                <Field>
                  <FieldLabel htmlFor={`${id}-export-uri`}>
                    Setup link
                  </FieldLabel>
                  <InputGroup>
                    <InputGroupInput
                      id={`${id}-export-uri`}
                      readOnly
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      data-1p-ignore="true"
                      data-lpignore="true"
                      data-bwignore="true"
                      data-form-type="other"
                      value={
                        showExportUri
                          ? exportUri
                          : "otpauth://••••••••••••••••••••"
                      }
                      translate="no"
                      className="font-mono text-xs"
                    />
                    <InputGroupAddon align="inline-end">
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <InputGroupButton
                              type="button"
                              size="icon-xs"
                              aria-label={
                                showExportUri
                                  ? "Hide setup link"
                                  : "Show setup link"
                              }
                              aria-pressed={showExportUri}
                              onClick={() => setShowExportUri((v) => !v)}
                            >
                              {showExportUri ? (
                                <EyeOffIcon aria-hidden />
                              ) : (
                                <EyeIcon aria-hidden />
                              )}
                            </InputGroupButton>
                          }
                        />
                        <TooltipContent>
                          {showExportUri
                            ? "Hide setup link"
                            : "Show setup link"}
                        </TooltipContent>
                      </Tooltip>
                      <CopyButton
                        value={exportUri}
                        label="setup link"
                        size="icon-xs"
                        onCopy={(val) => copySecret(val, "setup link")}
                      />
                    </InputGroupAddon>
                  </InputGroup>
                </Field>
              ) : null}

              {entry ? (
                <p className="text-xs text-muted-foreground">
                  Created <Time iso={entry.created_at} mode="day" /> · Updated{" "}
                  <Time iso={(current ?? entry).updated_at} mode="ago" />
                </p>
              ) : null}
            </FieldGroup>
          </DialogBody>

          <DialogFooter>
            {entry && onDelete && !deleted ? (
              <Button
                type="button"
                variant="destructive"
                disabled={saving}
                className="mr-auto"
                onClick={() => setConfirmDeleteOpen(true)}
              >
                <Trash2Icon data-icon="inline-start" aria-hidden />
                Delete
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => closeGuard.onOpenChange(false)}
            >
              Cancel
            </Button>
            <ActionButton
              type="submit"
              busy={saving}
              disabled={Boolean(entry && !form.dirty && !deleted)}
            >
              {entry ? "Save" : "Save one-time code"}
            </ActionButton>
          </DialogFooter>
        </form>
        <LeaveGuardDialog
          guard={closeGuard}
          description={saving ? "Your changes are being saved." : undefined}
          changes={leaveChanges}
        />
        {entry && onDelete ? (
          <ConfirmDialog
            open={confirmDeleteOpen}
            onOpenChange={setConfirmDeleteOpen}
            title={`Delete "${labelWithAccount}"?`}
            description={
              meta?.revisions.length
                ? "Older snapshots still hold it. You can restore one in Settings."
                : "You can undo it right after."
            }
            returnFocus={focusAfterDelete}
            action="Delete one-time code"
            destructive
            onConfirm={() => handleDelete(entry)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
