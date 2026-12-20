"use client"

import * as React from "react"
import { QrCodeIcon, Trash2Icon } from "lucide-react"

import { ConfirmDialog } from "@/components/kit/confirm-dialog"
import { DialogError } from "@/components/kit/form-errors"
import { FieldRow, FormField } from "@/components/kit/form-layout"
import { type FormSpec, useFormState } from "@/components/kit/form-state"
import { LeaveGuardDialog, useCloseGuard } from "@/components/kit/leave-guard"
import { Meter } from "@/components/kit/meter"
import { NumberField } from "@/components/kit/number-field"
import { SecretField } from "@/components/kit/secret-field"
import { SelectField } from "@/components/kit/select-field"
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
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { describeError } from "@/lib/api"
import {
  type TotpAlgorithm,
  type TotpCodeResult,
  type TotpDigits,
  buildOtpAuthUri,
  generateTotpCode,
  isValidBase32Secret,
  normalizeBase32Secret,
  parseOtpAuthUri,
} from "@/lib/crypto/totp"
import type { TotpEntry } from "@/lib/crypto/vault-schema"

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
    label: "Period (seconds)",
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

export function TotpEditorDialog({
  open,
  session,
  entry,
  onOpenChange,
  onSave,
  onDelete,
}: {
  open: boolean
  session: number
  entry: TotpEntry | null
  onOpenChange: (open: boolean) => void
  onSave: (
    data: Omit<TotpEntry, "id" | "created_at" | "updated_at"> & { id?: string }
  ) => Promise<void>
  onDelete?: (entry: TotpEntry) => Promise<void>
}) {
  const id = React.useId()
  const { form, formRef } = useFormState<TotpDraft>(draftFromTotp(entry), SPEC, {
    isNew: !entry,
  })

  const [uriInput, setUriInput] = React.useState("")
  const [uriError, setUriError] = React.useState<string | null>(null)
  const [preview, setPreview] = React.useState<TotpCodeResult | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = React.useState(false)

  const [lastSession, setLastSession] = React.useState(session)
  if (lastSession !== session) {
    setLastSession(session)
    form.saveAs(draftFromTotp(entry))
  }

  const closeGuard = useCloseGuard({
    open,
    onOpenChange,
    dirty: form.dirty && !saving,
  })

  const secretVal = form.draft.secret
  const algVal = form.draft.algorithm
  const digitsVal = form.draft.digits
  const periodVal = form.draft.period

  const validPreviewInput = open && isValidBase32Secret(secretVal)

  React.useEffect(() => {
    if (!validPreviewInput) return
    let cancelled = false
    const compute = () => {
      void generateTotpCode(
        {
          secret: secretVal,
          algorithm: algVal,
          digits: digitsVal,
          period: periodVal,
        },
        Date.now()
      )
        .then((res) => {
          if (!cancelled) setPreview(res)
        })
        .catch(() => {
          if (!cancelled) setPreview(null)
        })
    }
    compute()
    const timer = window.setInterval(compute, 1000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [validPreviewInput, secretVal, algVal, digitsVal, periodVal])

  const activePreview = validPreviewInput ? preview : null
  const exportUri = entry ? buildOtpAuthUri(entry) : ""

  function handleParseUri() {
    setUriError(null)
    if (!uriInput.trim()) return
    try {
      const parsed = parseOtpAuthUri(uriInput)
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

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!form.check()) return

    setSaving(true)
    try {
      const draft = form.draft
      const tags = draft.tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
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
        favorite: false,
      })
      form.saveAs(draft)
      toast.add({
        title: entry ? "TOTP key updated" : "TOTP key saved",
        description: "Encrypted and stored in vault.",
        type: "success",
      })
      onOpenChange(false)
    } catch (caught) {
      form.refuse({}, [describeError(caught)])
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={closeGuard.onOpenChange}
      onOpenChangeComplete={(isOpen) => {
        if (!isOpen) {
          form.discard()
          setUriInput("")
          setUriError(null)
          setPreview(null)
          setConfirmDeleteOpen(false)
        }
      }}
    >
      <DialogContent>
        <form ref={formRef} onSubmit={handleSubmit} noValidate className="contents">
          <DialogHeader>
            <DialogTitle>
              {entry ? "Edit TOTP key" : "Add TOTP key"}
            </DialogTitle>
          </DialogHeader>

          <DialogBody>
            <div className="flex flex-col gap-4">
              {form.otherErrors.length > 0 ? (
                <DialogError>{form.otherErrors.join(" ")}</DialogError>
              ) : null}

              {!entry ? (
                <Field>
                  <FieldLabel htmlFor={`${id}-uri`} optional>
                    Import otpauth:// URI
                  </FieldLabel>
                  <div className="flex items-center gap-2">
                    <Input
                      id={`${id}-uri`}
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      translate="no"
                      className="font-mono text-xs"
                      value={uriInput}
                      onChange={(e) => {
                        setUriInput(e.target.value)
                        setUriError(null)
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="max-sm:h-10 pointer-coarse:h-10"
                      onClick={handleParseUri}
                    >
                      <QrCodeIcon aria-hidden />
                      Parse
                    </Button>
                  </div>
                  {uriError ? (
                    <FieldError>{uriError}</FieldError>
                  ) : (
                    <FieldDescription>
                      Paste a standard otpauth://totp/... URI to auto-fill all
                      fields.
                    </FieldDescription>
                  )}
                </Field>
              ) : null}

              <FormField form={form} name="issuer" id={`${id}-issuer`}>
                {({ id: fieldId, value, onChange, invalid }) => (
                  <Input
                    id={fieldId}
                    autoFocus
                    aria-invalid={invalid || undefined}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                  />
                )}
              </FormField>

              <FormField form={form} name="account" id={`${id}-account`} optional>
                {({ id: fieldId, value, onChange }) => (
                  <Input
                    id={fieldId}
                    autoComplete="off"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                  />
                )}
              </FormField>

              <FormField form={form} name="secret" id={`${id}-secret`}>
                {({ id: fieldId, value, onChange, invalid }) => (
                  <Input
                    id={fieldId}
                    autoComplete="off"
                    spellCheck={false}
                    translate="no"
                    aria-invalid={invalid || undefined}
                    className="font-mono text-xs"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                  />
                )}
              </FormField>

              {activePreview ? (
                <div className="flex items-center justify-between gap-4 rounded-md border border-border bg-muted px-3 py-2">
                  <div className="flex flex-col">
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
                  <div className="w-32 shrink-0">
                    <Meter
                      label="Preview code expiry"
                      value={
                        activePreview.periodSec - activePreview.remainingSec
                      }
                      max={activePreview.periodSec}
                      warnAt={
                        (activePreview.periodSec - 5) / activePreview.periodSec
                      }
                      variant="inline"
                      hideLabel
                      format={() => `${activePreview.remainingSec}s`}
                    />
                  </div>
                </div>
              ) : null}

              <FieldRow>
                <FormField form={form} name="algorithm" id={`${id}-alg`}>
                  {({ id: fieldId, value, onChange }) => (
                    <SelectField
                      id={fieldId}
                      value={value}
                      options={[
                        { value: "SHA1", label: "SHA-1 (standard)" },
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
                  {({ id: fieldId, value, onChange }) => (
                    <SelectField
                      id={fieldId}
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
              </FieldRow>

              <FormField form={form} name="period" id={`${id}-period`}>
                {({ id: fieldId, value, onChange, invalid }) => (
                  <NumberField
                    id={fieldId}
                    min={15}
                    max={120}
                    step={5}
                    invalid={invalid}
                    value={value}
                    onValueChange={(val) => {
                      if (typeof val === "number") onChange(val)
                    }}
                  />
                )}
              </FormField>

              <FormField
                form={form}
                name="tags"
                id={`${id}-tags`}
                hint="Comma-separated labels"
                optional
              >
                {({ id: fieldId, value, onChange }) => (
                  <Input
                    id={fieldId}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                  />
                )}
              </FormField>

              <FormField form={form} name="notes" id={`${id}-notes`} optional>
                {({ id: fieldId, value, onChange }) => (
                  <Textarea
                    id={fieldId}
                    rows={2}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                  />
                )}
              </FormField>

              {entry ? (
                <Field>
                  <FieldLabel htmlFor={`${id}-export-uri`}>
                    Export URI (otpauth)
                  </FieldLabel>
                  <SecretField
                    id={`${id}-export-uri`}
                    value={exportUri}
                    label="otpauth URI"
                  />
                </Field>
              ) : null}
            </div>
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
                <Trash2Icon aria-hidden />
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
            <Button type="submit" disabled={saving}>
              {saving ? (
                <>
                  <Spinner data-slot="spinner" aria-hidden />
                  Encrypting...
                </>
              ) : entry ? (
                "Save changes"
              ) : (
                "Save TOTP key"
              )}
            </Button>
          </DialogFooter>
        </form>
        <LeaveGuardDialog guard={closeGuard} />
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
              setConfirmDeleteOpen(false)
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
