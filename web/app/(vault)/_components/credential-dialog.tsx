"use client"

import * as React from "react"
import {
  CheckIcon,
  CopyIcon,
  DicesIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
} from "lucide-react"

import { ActionButton } from "@/components/kit/action-button"
import { ConfirmDialog } from "@/components/kit/confirm-dialog"
import { DialogError } from "@/components/kit/form-errors"
import { FormField } from "@/components/kit/form-layout"
import { type FormSpec, useFormState } from "@/components/kit/form-state"
import { LeaveGuardDialog, useCloseGuard } from "@/components/kit/leave-guard"
import { NumberField } from "@/components/kit/number-field"
import { StatusBadge, statusOf } from "@/components/kit/status-badge"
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
import { Field, FieldContent, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { InputGroupButton } from "@/components/ui/input-group"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import {
  DEFAULT_PASSWORD_GEN_OPTIONS,
  assessPassphraseStrength,
  generatePassword,
} from "@/lib/crypto/password"
import type { CredentialEntry } from "@/lib/crypto/vault-schema"
import { useSecretCopy } from "@/lib/use-clipboard-clear"
import { describeVaultError } from "@/lib/vault-store"

import { PasswordInput } from "./password-input"
import { STRENGTH_STATUS, strengthKeyOf } from "./password-strength"

type CredentialDraft = {
  title: string
  username: string
  password: string
  url: string
  tags: string
  notes: string
}

const SPEC: FormSpec<CredentialDraft> = {
  title: {
    label: "Title",
    check: (v) => (!v.trim() ? "Title is required." : null),
  },
  username: { label: "Username or email" },
  password: {
    label: "Password",
    check: (v) => (!v ? "Password is required." : null),
    show: (_v, role) =>
      role === "from" ? "current password" : "updated password",
  },
  url: {
    label: "URL",
    check: (v) => {
      if (!v.trim()) return null
      try {
        const parsed = new URL(v.trim())
        if (!["http:", "https:"].includes(parsed.protocol)) {
          return "URL must start with http:// or https://."
        }
        return null
      } catch {
        return "Enter a valid URL starting with https://."
      }
    },
  },
  tags: { label: "Tags" },
  notes: { label: "Notes" },
}

function draftFromEntry(entry: CredentialEntry | null): CredentialDraft {
  if (!entry) {
    return {
      title: "",
      username: "",
      password: "",
      url: "",
      tags: "",
      notes: "",
    }
  }
  return {
    title: entry.title,
    username: entry.username,
    password: entry.password,
    url: entry.url,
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

export function CredentialEditorDialog({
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
  entry: CredentialEntry | null
  existingTags?: readonly string[]
  onOpenChange: (open: boolean) => void
  onExited?: () => void
  onSave: (
    data: Omit<CredentialEntry, "id" | "created_at" | "updated_at"> & {
      id?: string
    }
  ) => Promise<void>
  onDelete?: (entry: CredentialEntry) => Promise<void>
}) {
  const id = React.useId()
  const copySecret = useSecretCopy()
  const { form, formRef } = useFormState<CredentialDraft>(
    draftFromEntry(entry),
    SPEC,
    { isNew: !entry }
  )
  const [showPassword, setShowPassword] = React.useState(false)
  const [copiedPassword, setCopiedPassword] = React.useState(false)
  const [genLength, setGenLength] = React.useState(
    DEFAULT_PASSWORD_GEN_OPTIONS.length
  )
  const [genUppercase, setGenUppercase] = React.useState(
    DEFAULT_PASSWORD_GEN_OPTIONS.uppercase
  )
  const [genDigits, setGenDigits] = React.useState(
    DEFAULT_PASSWORD_GEN_OPTIONS.digits
  )
  const [genSymbols, setGenSymbols] = React.useState(
    DEFAULT_PASSWORD_GEN_OPTIONS.symbols
  )
  const [genNoAmbiguous, setGenNoAmbiguous] = React.useState(
    DEFAULT_PASSWORD_GEN_OPTIONS.excludeAmbiguous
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
    form.saveAs(draftFromEntry(entry))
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
    dirty: form.dirty,
  })

  function handleGeneratePassword() {
    const next = generatePassword({
      ...DEFAULT_PASSWORD_GEN_OPTIONS,
      length: genLength,
      uppercase: genUppercase,
      digits: genDigits,
      symbols: genSymbols,
      excludeAmbiguous: genNoAmbiguous,
    })
    form.set("password", next)
    setShowPassword(true)
  }

  async function handleCopyDraftPassword() {
    if (!form.draft.password) return
    const ok = await copySecret(form.draft.password, "password")
    if (!ok) return
    setCopiedPassword(true)
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedPassword(false)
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
        title: draft.title.trim(),
        username: draft.username.trim(),
        password: draft.password,
        url: draft.url.trim(),
        notes: draft.notes.trim(),
        tags,
        favorite: entry?.favorite ?? false,
      })
      form.saveAs(draft)
      toast.add({
        title: entry ? "Credential updated" : "Credential saved",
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
  const passwordStrength = assessPassphraseStrength(form.draft.password)
  const strengthLook = statusOf(
    STRENGTH_STATUS,
    strengthKeyOf(passwordStrength.score, form.draft.password.length > 0)
  )

  return (
    <Dialog
      open={open}
      onOpenChange={closeGuard.onOpenChange}
      onOpenChangeComplete={(isOpen) => {
        if (!isOpen) {
          form.discard()
          setShowPassword(false)
          setCopiedPassword(false)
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
              {entry ? "Edit credential" : "New credential"}
            </DialogTitle>
          </DialogHeader>

          <DialogBody>
            <FieldGroup>
              <DialogError errors={form.otherErrors} />

              <FormField form={form} name="title" id={`${id}-title`}>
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
                name="username"
                id={`${id}-username`}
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

              <FormField form={form} name="password" id={`${id}-password`}>
                {({ id: fieldId, value, onChange, invalid }) => (
                  <div className="grid gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <PasswordInput
                        id={fieldId}
                        className="min-w-0 flex-1"
                        autoComplete="new-password"
                        mono
                        busy={saving}
                        invalid={invalid}
                        showLabel="Show password"
                        hideLabel="Hide password"
                        revealed={showPassword}
                        onRevealedChange={setShowPassword}
                        value={value}
                        onChange={onChange}
                        endAddon={
                          value ? (
                            <InputGroupButton
                              type="button"
                              size="icon-xs"
                              disabled={saving}
                              aria-label="Copy password"
                              onClick={() => void handleCopyDraftPassword()}
                            >
                              {copiedPassword ? (
                                <CheckIcon
                                  className="text-ok-icon"
                                  aria-hidden
                                />
                              ) : (
                                <CopyIcon aria-hidden />
                              )}
                            </InputGroupButton>
                          ) : null
                        }
                      />
                      <Button
                        type="button"
                        variant="outline"
                        disabled={saving}
                        className="max-sm:h-10 pointer-coarse:h-10"
                        onClick={handleGeneratePassword}
                      >
                        <DicesIcon data-icon="inline-start" aria-hidden />
                        Generate
                      </Button>
                      <Popover>
                        <PopoverTrigger
                          render={
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              disabled={saving}
                              className="max-sm:size-10 pointer-coarse:size-10"
                              aria-label="Password generator options"
                            />
                          }
                        >
                          <SlidersHorizontalIcon aria-hidden />
                        </PopoverTrigger>
                        <PopoverContent align="end">
                          <div className="grid gap-3">
                            <Field>
                              <FieldLabel htmlFor={`${id}-gen-len`}>
                                Length
                              </FieldLabel>
                              <NumberField
                                id={`${id}-gen-len`}
                                min={12}
                                max={64}
                                step={1}
                                unit="chars"
                                value={genLength}
                                onValueChange={(val) => {
                                  if (typeof val === "number") setGenLength(val)
                                }}
                              />
                            </Field>
                            <Field orientation="horizontal">
                              <FieldContent>
                                <FieldLabel htmlFor={`${id}-gen-upper`}>
                                  Uppercase (A-Z)
                                </FieldLabel>
                              </FieldContent>
                              <Switch
                                id={`${id}-gen-upper`}
                                checked={genUppercase}
                                onCheckedChange={setGenUppercase}
                              />
                            </Field>
                            <Field orientation="horizontal">
                              <FieldContent>
                                <FieldLabel htmlFor={`${id}-gen-digits`}>
                                  Digits (0-9)
                                </FieldLabel>
                              </FieldContent>
                              <Switch
                                id={`${id}-gen-digits`}
                                checked={genDigits}
                                onCheckedChange={setGenDigits}
                              />
                            </Field>
                            <Field orientation="horizontal">
                              <FieldContent>
                                <FieldLabel htmlFor={`${id}-gen-sym`}>
                                  Symbols (!@#)
                                </FieldLabel>
                              </FieldContent>
                              <Switch
                                id={`${id}-gen-sym`}
                                checked={genSymbols}
                                onCheckedChange={setGenSymbols}
                              />
                            </Field>
                            <Field orientation="horizontal">
                              <FieldContent>
                                <FieldLabel htmlFor={`${id}-gen-amb`}>
                                  Exclude ambiguous (O0l1)
                                </FieldLabel>
                              </FieldContent>
                              <Switch
                                id={`${id}-gen-amb`}
                                checked={genNoAmbiguous}
                                onCheckedChange={setGenNoAmbiguous}
                              />
                            </Field>
                          </div>
                        </PopoverContent>
                      </Popover>
                    </div>
                    {value ? (
                      <div className="flex items-center justify-between gap-2">
                        <StatusBadge look={strengthLook} size="compact" />
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {value.length} chars · ~{passwordStrength.entropyBits}{" "}
                          bits
                        </span>
                      </div>
                    ) : null}
                  </div>
                )}
              </FormField>

              <FormField form={form} name="url" id={`${id}-url`} optional>
                {({ id: fieldId, value, onChange, invalid }) => (
                  <Input
                    id={fieldId}
                    type="url"
                    disabled={saving}
                    autoComplete="off"
                    spellCheck={false}
                    autoCapitalize="none"
                    autoCorrect="off"
                    translate="no"
                    aria-invalid={invalid || undefined}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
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
                    rows={3}
                    disabled={saving}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                  />
                )}
              </FormField>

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
              {entry ? "Save changes" : "Save credential"}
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
            title={`Delete "${entry.title}"?`}
            description="Removed credentials can still be recovered from an encrypted server revision snapshot."
            action="Delete credential"
            destructive
            onConfirm={async () => {
              await onDelete(entry)
              form.saveAs(draftFromEntry(null))
              onOpenChange(false)
              toast.add({
                title: `Deleted "${entry.title}"`,
                type: "success",
              })
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
