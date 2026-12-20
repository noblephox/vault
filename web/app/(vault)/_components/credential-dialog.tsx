"use client"

import * as React from "react"
import { DicesIcon, EyeIcon, EyeOffIcon, Trash2Icon } from "lucide-react"

import { ConfirmDialog } from "@/components/kit/confirm-dialog"
import { DialogError } from "@/components/kit/form-errors"
import { FormField } from "@/components/kit/form-layout"
import { type FormSpec, useFormState } from "@/components/kit/form-state"
import { LeaveGuardDialog, useCloseGuard } from "@/components/kit/leave-guard"
import { NumberField } from "@/components/kit/number-field"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldContent, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { describeError } from "@/lib/api"
import {
  DEFAULT_PASSWORD_GEN_OPTIONS,
  generatePassword,
} from "@/lib/crypto/password"
import type { CredentialEntry } from "@/lib/crypto/vault-schema"
import { TOUCH_FIELD } from "@/lib/touch-field"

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

export function CredentialEditorDialog({
  open,
  session,
  entry,
  onOpenChange,
  onSave,
  onDelete,
}: {
  open: boolean
  session: number
  entry: CredentialEntry | null
  onOpenChange: (open: boolean) => void
  onSave: (
    data: Omit<CredentialEntry, "id" | "created_at" | "updated_at"> & {
      id?: string
    }
  ) => Promise<void>
  onDelete?: (entry: CredentialEntry) => Promise<void>
}) {
  const id = React.useId()
  const { form, formRef } = useFormState<CredentialDraft>(
    draftFromEntry(entry),
    SPEC,
    { isNew: !entry }
  )
  const [showPassword, setShowPassword] = React.useState(false)
  const [genLength, setGenLength] = React.useState(
    DEFAULT_PASSWORD_GEN_OPTIONS.length
  )
  const [genSymbols, setGenSymbols] = React.useState(
    DEFAULT_PASSWORD_GEN_OPTIONS.symbols
  )
  const [saving, setSaving] = React.useState(false)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = React.useState(false)

  const [lastSession, setLastSession] = React.useState(session)
  if (lastSession !== session) {
    setLastSession(session)
    form.saveAs(draftFromEntry(entry))
  }

  const closeGuard = useCloseGuard({
    open,
    onOpenChange,
    dirty: form.dirty && !saving,
  })

  function handleGeneratePassword() {
    const next = generatePassword({
      ...DEFAULT_PASSWORD_GEN_OPTIONS,
      length: genLength,
      symbols: genSymbols,
    })
    form.set("password", next)
    setShowPassword(true)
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
        title: draft.title.trim(),
        username: draft.username.trim(),
        password: draft.password,
        url: draft.url.trim(),
        notes: draft.notes.trim(),
        tags,
        favorite: false,
      })
      form.saveAs(draft)
      toast.add({
        title: entry ? "Credential updated" : "Credential saved",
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
          setShowPassword(false)
          setConfirmDeleteOpen(false)
        }
      }}
    >
      <DialogContent>
        <form ref={formRef} onSubmit={handleSubmit} noValidate className="contents">
          <DialogHeader>
            <DialogTitle>
              {entry ? "Edit credential" : "New credential"}
            </DialogTitle>
          </DialogHeader>

          <DialogBody>
            <div className="flex flex-col gap-4">
              {form.otherErrors.length > 0 ? (
                <DialogError>{form.otherErrors.join(" ")}</DialogError>
              ) : null}

              <FormField form={form} name="title" id={`${id}-title`}>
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

              <FormField form={form} name="username" id={`${id}-username`} optional>
                {({ id: fieldId, value, onChange }) => (
                  <Input
                    id={fieldId}
                    autoComplete="off"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                  />
                )}
              </FormField>

              <FormField form={form} name="password" id={`${id}-password`}>
                {({ id: fieldId, value, onChange, invalid }) => (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <InputGroup className={TOUCH_FIELD}>
                        <InputGroupInput
                          id={fieldId}
                          type={showPassword ? "text" : "password"}
                          autoComplete="new-password"
                          spellCheck={false}
                          translate="no"
                          aria-invalid={invalid || undefined}
                          className="font-mono text-xs leading-5"
                          value={value}
                          onChange={(e) => onChange(e.target.value)}
                        />
                        <InputGroupAddon align="inline-end">
                          <InputGroupButton
                            size="icon-xs"
                            aria-label={
                              showPassword ? "Hide password" : "Show password"
                            }
                            aria-pressed={showPassword}
                            onClick={() => setShowPassword((v) => !v)}
                          >
                            {showPassword ? (
                              <EyeOffIcon aria-hidden />
                            ) : (
                              <EyeIcon aria-hidden />
                            )}
                          </InputGroupButton>
                        </InputGroupAddon>
                      </InputGroup>
                      <Button
                        type="button"
                        variant="outline"
                        className="max-sm:h-10 pointer-coarse:h-10"
                        onClick={handleGeneratePassword}
                      >
                        <DicesIcon aria-hidden />
                        Generate
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 rounded-md border border-border bg-muted px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">
                          Length
                        </span>
                        <NumberField
                          id={`${id}-gen-len`}
                          aria-label="Generated password length"
                          min={12}
                          max={64}
                          step={1}
                          value={genLength}
                          onValueChange={(val) => {
                            if (typeof val === "number") setGenLength(val)
                          }}
                        />
                      </div>
                      <Field orientation="horizontal" className="w-auto gap-2">
                        <FieldContent>
                          <FieldLabel htmlFor={`${id}-gen-sym`}>
                            Symbols
                          </FieldLabel>
                        </FieldContent>
                        <Switch
                          id={`${id}-gen-sym`}
                          checked={genSymbols}
                          onCheckedChange={setGenSymbols}
                        />
                      </Field>
                    </div>
                  </div>
                )}
              </FormField>

              <FormField form={form} name="url" id={`${id}-url`} optional>
                {({ id: fieldId, value, onChange, invalid }) => (
                  <Input
                    id={fieldId}
                    type="url"
                    autoComplete="off"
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
                    rows={3}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                  />
                )}
              </FormField>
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
                "Save credential"
              )}
            </Button>
          </DialogFooter>
        </form>
        <LeaveGuardDialog guard={closeGuard} />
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
              setConfirmDeleteOpen(false)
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
