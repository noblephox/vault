"use client"

import * as React from "react"
import {
  CheckIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  QrCodeIcon,
  Trash2Icon,
} from "lucide-react"

import { ActionButton } from "@/components/kit/action-button"
import { ConfirmDialog } from "@/components/kit/confirm-dialog"
import { Disclosure } from "@/components/kit/disclosure"
import { DialogError } from "@/components/kit/form-errors"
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
  type TotpAlgorithm,
  type TotpDigits,
  buildOtpAuthUri,
  isValidBase32Secret,
  normalizeBase32Secret,
  parseOtpAuthUri,
} from "@/lib/crypto/totp"
import type { TotpEntry } from "@/lib/crypto/vault-schema"
import { TOUCH_FIELD } from "@/lib/touch-field"
import { useSecretCopy } from "@/lib/use-clipboard-clear"
import { useSingleTotpPreview } from "@/lib/use-totp-codes"
import { cn } from "@/lib/utils"
import { describeVaultError } from "@/lib/vault-store"

import { PasswordInput } from "./password-input"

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

const SPEC: FormSpec<TotpDraft> = {
  issuer: {
    label: "Issuer",
    check: (v) => (!v.trim() ? "Issuer or service name is required." : null),
  },
  account: { label: "Account" },
  secret: {
    label: "Base32 secret key",
    check: (v) => {
      if (!v.trim()) return "Base32 secret key is required."
      if (!isValidBase32Secret(v)) {
        return "Enter a valid Base32 secret (A-Z, 2-7, at least 16 chars)."
      }
      return null
    },
    show: (_v, role) =>
      role === "from" ? "current secret" : "updated secret",
  },
  algorithm: { label: "Algorithm" },
  digits: { label: "Digits" },
  period: {
    label: "Period",
    check: (v) =>
      v < 15 || v > 120 ? "Period must be between 15 and 120 seconds." : null,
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

export function TotpEditorDialog({
  open,
  session,
  entry,
  existingTags = [],
  onOpenChange,
  onExited,
  onSave,
  onDelete,
}: {
  open: boolean
  session: number
  entry: TotpEntry | null
  existingTags?: readonly string[]
  onOpenChange: (open: boolean) => void
  onExited?: () => void
  onSave: (
    data: Omit<TotpEntry, "id" | "created_at" | "updated_at"> & { id?: string }
  ) => Promise<void>
  onDelete?: (entry: TotpEntry) => Promise<void>
}) {
  const id = React.useId()
  const copySecret = useSecretCopy()
  const { form, formRef } = useFormState<TotpDraft>(draftFromTotp(entry), SPEC, {
    isNew: !entry,
  })

  const [uriInput, setUriInput] = React.useState("")
  const [uriError, setUriError] = React.useState<string | null>(null)
  const [showExportUri, setShowExportUri] = React.useState(false)
  const [copiedKey, setCopiedKey] = React.useState<"preview" | "uri" | null>(
    null
  )
  const [saving, setSaving] = React.useState(false)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = React.useState(false)
  const copyTimerRef = React.useRef<number | null>(null)

  React.useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    },
    []
  )

  const [lastSession, setLastSession] = React.useState(session)
  if (lastSession !== session) {
    setLastSession(session)
    form.saveAs(draftFromTotp(entry))
  }

  const guardedOnOpenChange = React.useCallback(
    (next: boolean) => {
      if (!next && saving) return
      onOpenChange(next)
    },
    [onOpenChange, saving]
  )

  const closeGuard = useCloseGuard({
    open,
    onOpenChange: guardedOnOpenChange,
    dirty: form.dirty || Boolean(uriInput.trim()),
  })

  const secretVal = form.draft.secret
  const algVal = form.draft.algorithm
  const digitsVal = form.draft.digits
  const periodVal = form.draft.period

  const validPreviewInput = open && isValidBase32Secret(secretVal)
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

  // Export URI reflects live draft so edits can be exported immediately.
  const exportUri = React.useMemo(() => {
    if (!isValidBase32Secret(form.draft.secret) || !form.draft.issuer.trim()) {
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
    try {
      const parsed = parseOtpAuthUri(raw)
      form.set("issuer", parsed.issuer)
      form.set("account", parsed.account)
      form.set("secret", parsed.secret)
      form.set("algorithm", parsed.algorithm)
      form.set("digits", parsed.digits)
      form.set("period", parsed.period)
      setUriInput("")
      toast.add({
        title: "Imported otpauth URI",
        description: `Loaded ${parsed.issuer} (${parsed.algorithm}, ${parsed.digits} digits).`,
        type: "success",
      })
    } catch (caught) {
      setUriError(
        caught instanceof Error ? caught.message : "Could not parse URI."
      )
    }
  }

  async function copyWithFlash(
    kind: "preview" | "uri",
    value: string,
    label: string
  ) {
    const ok = await copySecret(value, label)
    if (!ok) return
    setCopiedKey(kind)
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKey(null)
      copyTimerRef.current = null
    }, 1600)
  }

  function addQuickTag(tag: string) {
    const current = parseTags(form.draft.tags)
    if (current.includes(tag)) return
    form.set("tags", [...current, tag].join(", "))
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    if (!form.check()) return

    setSaving(true)
    try {
      const draft = form.draft
      const tags = parseTags(draft.tags)
      await onSave({
        id: entry?.id,
        issuer: draft.issuer.trim(),
        account: draft.account.trim(),
        secret: normalizeBase32Secret(draft.secret),
        algorithm: draft.algorithm,
        digits: draft.digits,
        period: draft.period,
        tags,
        notes: draft.notes.trim(),
        favorite: entry?.favorite ?? false,
      })
      form.saveAs(draft)
      toast.add({
        title: entry ? "TOTP key updated" : "TOTP key saved",
        description: "Encrypted and stored in vault.",
        type: "success",
      })
      onOpenChange(false)
    } catch (caught) {
      form.refuse({}, [describeVaultError(caught)])
    } finally {
      setSaving(false)
    }
  }

  const draftTags = parseTags(form.draft.tags)
  const suggestedTags = existingTags
    .filter((t) => !draftTags.includes(t))
    .slice(0, 8)

  const uriImportControl = (
    <Field data-invalid={uriError ? "true" : undefined}>
      <FieldLabel htmlFor={`${id}-uri`} optional>
        Import otpauth:// URI
      </FieldLabel>
      <div className="flex items-center gap-2">
        <Input
          id={`${id}-uri`}
          type="text"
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
            if (pasted.trim().toLowerCase().startsWith("otpauth://")) {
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
          <QrCodeIcon data-icon="inline-start" aria-hidden />
          Parse
        </Button>
      </div>
      {uriError ? (
        <FieldError>{uriError}</FieldError>
      ) : (
        <FieldDescription>
          Paste an otpauth://totp/... URI to auto-fill all fields immediately.
        </FieldDescription>
      )}
    </Field>
  )

  const previewRemaining = activePreview?.remainingSec ?? periodVal
  const previewPct = activePreview
    ? Math.max(
        0,
        Math.min(100, (activePreview.remainingSec / activePreview.periodSec) * 100)
      )
    : 0
  const previewDanger = previewRemaining <= 3
  const previewWarn = !previewDanger && previewRemaining <= 5

  return (
    <Dialog
      open={open}
      onOpenChange={closeGuard.onOpenChange}
      onOpenChangeComplete={(isOpen) => {
        if (!isOpen) {
          form.discard()
          setUriInput("")
          setUriError(null)
          setShowExportUri(false)
          setCopiedKey(null)
          setConfirmDeleteOpen(false)
          onExited?.()
        }
      }}
    >
      <DialogContent>
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          noValidate
          className="contents"
        >
          <DialogHeader>
            <DialogTitle>
              {entry ? "Edit TOTP key" : "Add TOTP key"}
            </DialogTitle>
          </DialogHeader>

          <DialogBody>
            <FieldGroup>
              <DialogError errors={form.otherErrors} />

              {entry ? (
                <Disclosure summary="Replace from otpauth:// URI">
                  {uriImportControl}
                </Disclosure>
              ) : (
                uriImportControl
              )}

              <FormField form={form} name="issuer" id={`${id}-issuer`}>
                {({ id: fieldId, value, onChange, invalid }) => (
                  <Input
                    id={fieldId}
                    disabled={saving}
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
                    autoComplete="off"
                    busy={saving}
                    invalid={invalid}
                    showLabel="Show Base32 secret"
                    hideLabel="Hide Base32 secret"
                    value={value}
                    onChange={onChange}
                  />
                )}
              </FormField>

              {/* Reserved-height live preview box (zero layout jump or w-32 overflow) */}
              <div className="flex min-h-14 items-center justify-between gap-3 rounded-lg border border-border bg-muted px-3 py-2">
                {activePreview ? (
                  <>
                    <div className="flex min-w-0 flex-col">
                      <span className="text-xs text-muted-foreground">
                        Live preview
                      </span>
                      <span
                        className="font-mono text-lg font-medium text-foreground tabular-nums"
                        translate="no"
                      >
                        {activePreview.formatted}
                      </span>
                    </div>
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <div
                        role="meter"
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
                              : "transition-[width,background-color] duration-200 ease-out",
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
                          "shrink-0 text-xs font-medium tabular-nums",
                          previewDanger
                            ? "text-danger-label"
                            : previewWarn
                              ? "text-warn-label"
                              : "text-foreground"
                        )}
                      >
                        {activePreview.remainingSec}s
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label="Copy preview TOTP code"
                        onClick={() =>
                          void copyWithFlash(
                            "preview",
                            activePreview.code,
                            "preview code"
                          )
                        }
                      >
                        {copiedKey === "preview" ? (
                          <CheckIcon className="text-ok-icon" aria-hidden />
                        ) : (
                          <CopyIcon aria-hidden />
                        )}
                      </Button>
                    </div>
                  </>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    Enter a valid Base32 secret above to preview the live code.
                  </span>
                )}
              </div>

              {/* Option A compact 3-control TOTP parameters on one row */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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

              <FormField
                form={form}
                name="tags"
                id={`${id}-tags`}
                hint="Comma-separated labels"
                optional
              >
                {({ id: fieldId, value, onChange }) => (
                  <div className="grid gap-1.5">
                    <Input
                      id={fieldId}
                      disabled={saving}
                      value={value}
                      onChange={(e) => onChange(e.target.value)}
                    />
                    {suggestedTags.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1">
                        {suggestedTags.map((tag) => (
                          <Button
                            key={tag}
                            type="button"
                            variant="outline"
                            size="xs"
                            disabled={saving}
                            onClick={() => addQuickTag(tag)}
                          >
                            + {tag}
                          </Button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )}
              </FormField>

              <FormField form={form} name="notes" id={`${id}-notes`} optional>
                {({ id: fieldId, value, onChange }) => (
                  <Textarea
                    id={fieldId}
                    rows={2}
                    disabled={saving}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                  />
                )}
              </FormField>

              {exportUri ? (
                <Field>
                  <FieldLabel htmlFor={`${id}-export-uri`}>
                    Export URI (otpauth)
                  </FieldLabel>
                  <InputGroup className={TOUCH_FIELD}>
                    <InputGroupInput
                      id={`${id}-export-uri`}
                      readOnly
                      type={showExportUri ? "text" : "password"}
                      value={exportUri}
                      translate="no"
                      className="font-mono text-xs"
                    />
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton
                        type="button"
                        size="icon-xs"
                        aria-label={
                          showExportUri
                            ? "Hide otpauth URI"
                            : "Show otpauth URI"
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
                      <InputGroupButton
                        type="button"
                        size="icon-xs"
                        aria-label="Copy otpauth URI"
                        onClick={() =>
                          void copyWithFlash("uri", exportUri, "otpauth URI")
                        }
                      >
                        {copiedKey === "uri" ? (
                          <CheckIcon className="text-ok-icon" aria-hidden />
                        ) : (
                          <CopyIcon aria-hidden />
                        )}
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                </Field>
              ) : null}

              {entry ? (
                <p className="text-xs text-muted-foreground">
                  Created <Time iso={entry.created_at} mode="day" /> · Updated{" "}
                  <Time iso={entry.updated_at} mode="ago" />
                </p>
              ) : null}
            </FieldGroup>
          </DialogBody>

          <DialogFooter>
            {entry && onDelete ? (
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
              disabled={Boolean(entry && !form.dirty)}
            >
              {entry ? "Save changes" : "Save TOTP key"}
            </ActionButton>
          </DialogFooter>
        </form>
        <LeaveGuardDialog
          guard={closeGuard}
          changes={form.changes.map((c) => c.label)}
        />
        {entry && onDelete ? (
          <ConfirmDialog
            open={confirmDeleteOpen}
            onOpenChange={setConfirmDeleteOpen}
            title={`Delete "${entry.issuer}"?`}
            description="Removed TOTP keys can still be recovered from an encrypted server revision snapshot."
            action="Delete TOTP key"
            destructive
            onConfirm={async () => {
              await onDelete(entry)
              form.saveAs(draftFromTotp(null))
              onOpenChange(false)
              toast.add({
                title: `Deleted "${entry.issuer}"`,
                type: "success",
              })
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
