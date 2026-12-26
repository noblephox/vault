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
import { useFormPopoverLayout } from "@/components/kit/form-bar"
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
import {
  Field,
  FieldContent,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { InputGroupButton } from "@/components/ui/input-group"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { ApiError } from "@/lib/api"
import {
  DEFAULT_PASSWORD_GEN_OPTIONS,
  assessPassphraseStrength,
  generatePassword,
} from "@/lib/crypto/password"
import type { CredentialEntry } from "@/lib/crypto/vault-schema"
import { plural } from "@/lib/format"
import { safeExternalUrl } from "@/lib/safe-href"
import { applyTagSuggestion, suggestTags } from "@/lib/tag-suggestions"
import { useSecretCopy } from "@/lib/use-clipboard-clear"
import { cn } from "@/lib/utils"
import { saveRefusal, useVault } from "@/lib/vault-store"
import { useLatestRecord } from "@/lib/use-latest-record"

import { ChangedElsewhere } from "./changed-elsewhere"
import { PasswordInput } from "./password-input"
import { STRENGTH_STATUS, strengthKeyOf } from "./password-strength"
import { SaveRefused, isConflict } from "./save-refused"
import { TagSuggestions } from "./tag-suggestions"

type CredentialDraft = {
  title: string
  username: string
  password: string
  url: string
  tags: string
  notes: string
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

const SPEC: FormSpec<CredentialDraft> = {
  title: {
    label: "Title",
    check: (v) => (!v.trim() ? "Enter a title" : null),
  },
  username: { label: "Username" },
  password: {
    label: "Password",
    check: (v) => (!v ? "Enter a password" : null),
    show: (_v, role) =>
      role === "from" ? "current password" : "updated password",
  },
  url: {
    label: "URL",
    check: (v) => {
      const trimmed = v.trim()
      if (!trimmed) return null
      if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
        return "The URL holds characters that no address has"
      }
      try {
        const parsed = new URL(trimmed)
        if (!["http:", "https:"].includes(parsed.protocol)) {
          return "The URL must start with http:// or https://"
        }
        if (parsed.username || parsed.password) {
          return "Leave the username and password out of the URL"
        }
      } catch {
        return "Enter a whole URL, starting with https://"
      }
      if (!safeExternalUrl(trimmed)) {
        return "Enter a whole URL, starting with https://"
      }
      return null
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
  entry: CredentialEntry | null
  /** The vault's entries as they are now, to notice a change made elsewhere. */
  entries?: readonly CredentialEntry[]
  existingTags?: readonly string[]
  onOpenChange: (open: boolean) => void
  onExited?: () => void
  onSave: (
    data: Omit<CredentialEntry, "id" | "created_at" | "updated_at"> & {
      id?: string
    }
  ) => Promise<unknown>
  onDelete?: (entry: CredentialEntry) => Promise<void>
  /** Where the focus goes after a delete made here; null without one. */
  focusAfterDelete?: () => HTMLElement | null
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
  const [genPopoverOpen, setGenPopoverOpen] = React.useState(false)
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
  // One id for one new entry, however often its save has to be tried.
  const [newId, setNewId] = React.useState(() => crypto.randomUUID())
  const [sent, setSent] = React.useState<{
    typed: CredentialDraft
    stored: CredentialDraft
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
    toDraft: draftFromEntry,
    hold: saving || removing || !open,
    sent,
  })
  const [confirmDeleteOpen, setConfirmDeleteOpen] = React.useState(false)

  const copyTimerRef = React.useRef<number | null>(null)
  const genMaskTimerRef = React.useRef<number | null>(null)
  const genTriggerRef = React.useRef<HTMLButtonElement>(null)
  const tagsInputRef = React.useRef<HTMLInputElement>(null)

  const genPopoverLayout = useFormPopoverLayout({
    open: genPopoverOpen,
    onAutoClose: () => setGenPopoverOpen(false),
    triggerRef: genTriggerRef,
  })

  const clearTimers = React.useCallback(() => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = null
    }
    if (genMaskTimerRef.current !== null) {
      window.clearTimeout(genMaskTimerRef.current)
      genMaskTimerRef.current = null
    }
  }, [])

  React.useEffect(() => {
    clearTimers()
    return clearTimers
  }, [session, clearTimers])

  // Reset form AND all auxiliary state immediately on monotonic session change
  // so rapid close/reopen never leaks plaintext reveal or confirm state.
  const [lastSession, setLastSession] = React.useState(session)
  if (lastSession !== session) {
    setLastSession(session)
    setNewId(crypto.randomUUID())
    setSent(null)
    setSaving(false)
    setRemoving(false)
    latest.restart()
    form.saveAs(draftFromEntry(entry))
    setShowPassword(false)
    setCopiedPassword(false)
    setGenPopoverOpen(false)
    setConfirmDeleteOpen(false)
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
    if (genMaskTimerRef.current !== null) {
      window.clearTimeout(genMaskTimerRef.current)
    }
    genMaskTimerRef.current = window.setTimeout(() => {
      setShowPassword(false)
      genMaskTimerRef.current = null
    }, 15_000)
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
    form.set("tags", applyTagSuggestion(form.draft.tags, tag, existingTags))
    tagsInputRef.current?.focus()
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    if (!form.check()) return

    clearTimers()
    setShowPassword(false)
    setGenPopoverOpen(false)
    setSaving(true)
    const draft = form.draft
    const data = {
      id: entry?.id ?? newId,
      title: draft.title.trim(),
      username: draft.username.trim(),
      password: draft.password,
      url: draft.url.trim(),
      notes: draft.notes.trim(),
      tags: parseTags(draft.tags),
      favorite: entry?.favorite ?? false,
    }
    try {
      await onSave(data)
      toast.add({
        title: "Saved credential",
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

  async function handleDelete(target: CredentialEntry) {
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
  const hasPassword = form.draft.password.length > 0
  const passwordStrength = assessPassphraseStrength(form.draft.password)
  const strengthLook = statusOf(
    STRENGTH_STATUS,
    strengthKeyOf(passwordStrength.score, hasPassword)
  )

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
          form.saveAs(draftFromEntry(null))
          setShowPassword(false)
          setCopiedPassword(false)
          setGenPopoverOpen(false)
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
              {entry ? "Edit credential" : "New credential"}
            </DialogTitle>
          </DialogHeader>

          <DialogBody>
            <FieldGroup>
              <SaveRefused reasons={form.otherErrors} conflict={conflict} />
              <ChangedElsewhere
                fields={latest.changedOnBothSides}
                deleted={deleted}
              />

              <FormField form={form} name="title" id={`${id}-title`}>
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
                  <div className="@container/password grid gap-1.5">
                    {/* On a phone the buttons go under the field, so a new
                        password shows whole. */}
                    <div className="grid grid-cols-1 gap-1.5 @[26rem]/password:grid-cols-[minmax(0,1fr)_auto]">
                      <PasswordInput
                        id={fieldId}
                        // The browser's password manager notes the text typed beside a password
                        // on disk, also when nobody saves it there. It leaves this kind alone.
                        autoComplete="one-time-code"
                        mono
                        busy={saving}
                        invalid={invalid}
                        showLabel="Show password"
                        hideLabel="Hide password"
                        revealed={showPassword}
                        onRevealedChange={(next) => {
                          setShowPassword(next)
                          if (!next && genMaskTimerRef.current !== null) {
                            window.clearTimeout(genMaskTimerRef.current)
                            genMaskTimerRef.current = null
                          }
                        }}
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
                                  disabled={saving || !value}
                                  aria-label="Copy password"
                                  onClick={() => void handleCopyDraftPassword()}
                                >
                                  <span
                                    aria-hidden
                                    className="inline-grid place-items-center"
                                  >
                                    <CopyIcon
                                      className={cn(
                                        "col-start-1 row-start-1 transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
                                        copiedPassword
                                          ? "scale-50 opacity-0"
                                          : "scale-100 opacity-100"
                                      )}
                                    />
                                    <CheckIcon
                                      data-copy-tick=""
                                      className={cn(
                                        "col-start-1 row-start-1 text-ok-icon transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
                                        copiedPassword
                                          ? "scale-100 opacity-100"
                                          : "scale-50 opacity-0"
                                      )}
                                    />
                                  </span>
                                </InputGroupButton>
                              }
                            />
                            <TooltipContent>
                              {copiedPassword ? "Copied" : "Copy password"}
                            </TooltipContent>
                          </Tooltip>
                        }
                      />
                      <div className="flex shrink-0 items-center gap-1.5">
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
                        <Popover
                          open={genPopoverOpen}
                          onOpenChange={setGenPopoverOpen}
                        >
                          <PopoverTrigger
                            render={
                              <Button
                                ref={genTriggerRef}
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
                          <PopoverContent
                            align="end"
                            collisionPadding={genPopoverLayout.collisionPadding}
                            className="gap-3"
                          >
                            <PopoverHeader>
                              <PopoverTitle>Password generator</PopoverTitle>
                            </PopoverHeader>
                            <Field className="[--field-w:100%]">
                              <FieldLabel htmlFor={`${id}-gen-len`}>
                                Length
                              </FieldLabel>
                              <NumberField
                                id={`${id}-gen-len`}
                                min={8}
                                max={128}
                                step={1}
                                unit="chars"
                                value={genLength}
                                onValueChange={(val) => {
                                  if (typeof val === "number") setGenLength(val)
                                }}
                              />
                            </Field>
                            <Field orientation="horizontal">
                              <Switch
                                id={`${id}-gen-upper`}
                                checked={genUppercase}
                                onCheckedChange={setGenUppercase}
                              />
                              <FieldContent>
                                <FieldLabel htmlFor={`${id}-gen-upper`}>
                                  Uppercase (A-Z)
                                </FieldLabel>
                              </FieldContent>
                            </Field>
                            <Field orientation="horizontal">
                              <Switch
                                id={`${id}-gen-digits`}
                                checked={genDigits}
                                onCheckedChange={setGenDigits}
                              />
                              <FieldContent>
                                <FieldLabel htmlFor={`${id}-gen-digits`}>
                                  Digits (0-9)
                                </FieldLabel>
                              </FieldContent>
                            </Field>
                            <Field orientation="horizontal">
                              <Switch
                                id={`${id}-gen-sym`}
                                checked={genSymbols}
                                onCheckedChange={setGenSymbols}
                              />
                              <FieldContent>
                                <FieldLabel htmlFor={`${id}-gen-sym`}>
                                  Symbols (!@#)
                                </FieldLabel>
                              </FieldContent>
                            </Field>
                            <Field orientation="horizontal">
                              <Switch
                                id={`${id}-gen-amb`}
                                checked={genNoAmbiguous}
                                onCheckedChange={setGenNoAmbiguous}
                              />
                              <FieldContent>
                                <FieldLabel htmlFor={`${id}-gen-amb`}>
                                  Exclude ambiguous (O0l1I)
                                </FieldLabel>
                              </FieldContent>
                            </Field>
                            <Button
                              type="button"
                              variant="outline"
                              onClick={handleGeneratePassword}
                            >
                              <DicesIcon data-icon="inline-start" aria-hidden />
                              Generate
                            </Button>
                          </PopoverContent>
                        </Popover>
                      </div>
                    </div>
                    {/* As high with the hint as with the strength and with the
                        error that takes its place, so nothing moves. */}
                    {hasPassword || !invalid ? (
                      <div className="flex h-4.5 items-center justify-between gap-2">
                        {hasPassword ? (
                          <>
                            <StatusBadge look={strengthLook} size="compact" />
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {plural(value.length, "character")}
                            </span>
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            Use Generate or enter a password
                          </span>
                        )}
                      </div>
                    ) : null}
                  </div>
                )}
              </FormField>

              <FormField
                form={form}
                name="url"
                id={`${id}-url`}
                hint="Include https:// or http://"
                optional
              >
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
              {entry ? "Save" : "Save credential"}
            </ActionButton>
          </DialogFooter>
        </form>
        <LeaveGuardDialog
          guard={closeGuard}
          description={saving ? "Your changes are being saved." : undefined}
          changes={form.changes.map((c) => c.label)}
        />
        {entry && onDelete ? (
          <ConfirmDialog
            open={confirmDeleteOpen}
            onOpenChange={setConfirmDeleteOpen}
            title={`Delete "${entry.title}"?`}
            description={
              meta?.revisions.length
                ? "Older snapshots still hold it. You can restore one in Settings."
                : "You can undo it right after."
            }
            returnFocus={focusAfterDelete}
            action="Delete credential"
            destructive
            onConfirm={() => handleDelete(entry)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
