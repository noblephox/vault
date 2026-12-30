"use client"

import * as React from "react"
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  DownloadIcon,
  HistoryIcon,
  KeyRoundIcon,
  LockIcon,
  RotateCcwIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react"

import { ActionButton } from "@/components/kit/action-button"
import { FadeScroll } from "@/components/kit/capped-list"
import { ConfirmDialog } from "@/components/kit/confirm-dialog"
import { Definition, DefinitionList } from "@/components/kit/definition"
import { Disclosure } from "@/components/kit/disclosure"
import { DialogError } from "@/components/kit/form-errors"
import { FieldRow, FormField, FormGrid } from "@/components/kit/form-layout"
import { type FormSpec, useFormState } from "@/components/kit/form-state"
import {
  LeaveGuardDialog,
  useCloseGuard,
  useLeaveGuard,
} from "@/components/kit/leave-guard"
import { NumberField } from "@/components/kit/number-field"
import { CardStack } from "@/components/kit/layout"
import { PageHeader } from "@/components/kit/page-header"
import { SelectField } from "@/components/kit/select-field"
import { EmptyState } from "@/components/kit/states"
import { Time } from "@/components/kit/time"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  CARD_BLEED,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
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
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { ApiError, isSessionEnded } from "@/lib/api"
import { cn } from "@/lib/utils"
import {
  DEFAULT_KDF_PRESET,
  KDF_PRESETS,
  type KdfPresetId,
  formatKdfSummary,
  getKdfPreset,
  matchKdfPreset,
} from "@/lib/crypto/kdf"
import { DASH, NBSP, bytes, plural } from "@/lib/format"
import type { VaultPreferences } from "@/lib/crypto/vault-schema"
import { useLatestRecord } from "@/lib/use-latest-record"
import { samePassphrase } from "@/lib/crypto/passphrase-forms"
import { MAX_BODY_BYTES, type RevisionSummary } from "@/lib/vault-api"
import { readBackup, refuseServerBackup } from "@/lib/vault-backup"
import { RekeyError, VaultClientError, rekeyNotDone } from "@/lib/vault-answers"
import { describeVaultError, saveRefusal, useVault } from "@/lib/vault-store"

import { ChangedElsewhere } from "./changed-elsewhere"
import { PasswordInput } from "./password-input"
import { PassphraseMatchIndicator, PasswordStrength } from "./password-strength"
import { SaveRefused, isConflict } from "./save-refused"
import { useVaultNotices } from "./use-vault-notices"
import { VaultFacts } from "./vault-facts"

type PrefsDraft = {
  auto_lock_minutes: number
  clipboard_clear_seconds: number
}

const toPrefsDraft = (prefs: VaultPreferences): PrefsDraft => ({
  auto_lock_minutes: prefs.auto_lock_minutes,
  clipboard_clear_seconds: prefs.clipboard_clear_seconds,
})

const PREFS_SPEC: FormSpec<PrefsDraft> = {
  auto_lock_minutes: {
    label: "Lock after",
    check: (v) => (v < 0 || v > 240 ? "Use 0 to 240 minutes" : null),
  },
  clipboard_clear_seconds: {
    label: "Clear clipboard after",
    check: (v) => (v < 0 || v > 300 ? "Use 0 to 300 seconds" : null),
  },
}

/** What the file says of itself; nothing when it is no backup. */
function backupFacts(text: string) {
  try {
    return readBackup(text)
  } catch {
    return null
  }
}

/** What the last try said about a field; `old` once the field was edited. */
type Refusal = { text: string; old?: boolean } | null
const aged = (last: Refusal): Refusal => last && { ...last, old: true }

/** Quiet once the field is edited, but still there: typing moves nothing. */
function RefusalLine({ refusal }: { refusal: Refusal }) {
  if (!refusal) return null
  return refusal.old ? (
    <FieldDescription>{refusal.text}</FieldDescription>
  ) : (
    <FieldError>{refusal.text}</FieldError>
  )
}

export function SettingsScreen() {
  const id = React.useId()
  const {
    payload,
    meta,
    lockVault,
    isUnlocked,
    asking,
    updatePreferences,
    rekeyVault,
    resetVault,
    restoreRevision,
    exportBackup,
    importEncryptedBackup,
  } = useVault()

  const { tellConflict } = useVaultNotices()

  const initialPrefs: PrefsDraft = {
    auto_lock_minutes: payload?.settings.auto_lock_minutes ?? 15,
    clipboard_clear_seconds: payload?.settings.clipboard_clear_seconds ?? 30,
  }
  const { form: prefsForm, formRef: prefsFormRef } = useFormState<PrefsDraft>(
    initialPrefs,
    PREFS_SPEC
  )
  const [prefsSaving, setPrefsSaving] = React.useState(false)
  const [prefsConflict, setPrefsConflict] = React.useState(false)

  // A reload, a restored snapshot or an import may change them underneath;
  // what was typed here stays.
  const latestPrefs = useLatestRecord({
    form: prefsForm,
    source: payload,
    record: payload?.settings,
    toDraft: toPrefsDraft,
    hold: prefsSaving,
  })

  const [currentPass, setCurrentPass] = React.useState("")
  const [newPass, setNewPass] = React.useState("")
  const [confirmNewPass, setConfirmNewPass] = React.useState("")
  const [showNewPass, setShowNewPass] = React.useState(false)
  const activePresetId: KdfPresetId = React.useMemo(() => {
    if (!meta) return DEFAULT_KDF_PRESET
    const matched = matchKdfPreset(meta.kdf_params)
    return matched === "custom" ? DEFAULT_KDF_PRESET : matched
  }, [meta])
  const [presetId, setPresetId] = React.useState<KdfPresetId>(activePresetId)
  const [rekeyError, setRekeyError] = React.useState<{
    title: string
    text: string
    open: boolean
    /** Somebody else saved first: the reason, with a way to reload. */
    conflict?: readonly string[]
  } | null>(null)
  const [rekeyFieldErrors, setRekeyFieldErrors] = React.useState<{
    current?: Refusal
    next?: string
    confirm?: string
  }>({})
  const [rekeyBusy, setRekeyBusy] = React.useState(false)
  const [rekeyAsk, setRekeyAsk] = React.useState(false)
  /** The last try had a wrong current passphrase: the focus goes there. */
  const rekeyWrongRef = React.useRef(false)
  const rekeyFormRef = React.useRef<HTMLFormElement>(null)
  const curPassRef = React.useRef<HTMLInputElement>(null)
  const newPassRef = React.useRef<HTMLInputElement>(null)
  const confirmNewPassRef = React.useRef<HTMLInputElement>(null)
  const backupsHeadingRef = React.useRef<HTMLDivElement>(null)

  const syncedKdfKey = meta
    ? `${meta.kdf_params.memory_kib}:${meta.kdf_params.iterations}:${meta.kdf_params.parallelism}`
    : ""
  const [lastSyncedKdfKey, setLastSyncedKdfKey] = React.useState(syncedKdfKey)
  if (syncedKdfKey && syncedKdfKey !== lastSyncedKdfKey) {
    setLastSyncedKdfKey(syncedKdfKey)
    setPresetId(activePresetId)
  }

  // Changed, also by a try whose answer came late: what was typed is done with.
  const [lastSeed, setLastSeed] = React.useState(meta?.gate_seed)
  if (meta && meta.gate_seed !== lastSeed) {
    setLastSeed(meta.gate_seed)
    setCurrentPass("")
    setNewPass("")
    setConfirmNewPass("")
    setRekeyError(null)
  } else if (rekeyError?.open && !asking) {
    // The server has told meanwhile that it was not changed. Never in the same
    // render as a change: that would say that the old passphrase still works.
    const { title, message } = rekeyNotDone()
    setRekeyError({ title, text: message, open: false })
  }

  // Not the current passphrase: a browser that has saved it fills it in by itself,
  // and alone it changes nothing. The same in the two dialogs below.
  const rekeyDirty = Boolean(
    newPass || confirmNewPass || presetId !== activePresetId
  )
  const leaveGuard = useLeaveGuard(prefsForm.dirty || rekeyDirty || rekeyBusy)

  // Revision restore confirmation
  const [restoreOpen, setRestoreOpen] = React.useState(false)
  const [restoreTarget, setRestoreTarget] =
    React.useState<RevisionSummary | null>(null)

  // Import backup dialog state (controlled Disclosure so pasting never unmounts textarea)
  const [importOpen, setImportOpen] = React.useState(false)
  const [importJson, setImportJson] = React.useState("")
  const [importFileName, setImportFileName] = React.useState<string | null>(
    null
  )
  const [importRawOpen, setImportRawOpen] = React.useState(false)
  const [importPass, setImportPass] = React.useState("")
  const [importBusy, setImportBusy] = React.useState(false)
  const [importError, setImportError] = React.useState<{
    reasons: readonly string[]
    conflict: boolean
  } | null>(null)
  const importReadSessionRef = React.useRef(0)
  const importFileRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    return () => {
      importReadSessionRef.current += 1
    }
  }, [])

  const guardedImportOpenChange = React.useCallback(
    (next: boolean) => {
      if (!next && importBusy) return
      if (!next) {
        importReadSessionRef.current += 1
      }
      setImportOpen(next)
    },
    [importBusy]
  )
  const importCloseGuard = useCloseGuard({
    open: importOpen,
    onOpenChange: guardedImportOpenChange,
    dirty: Boolean(importJson.trim()),
  })

  // Unified Reset modal state with separate per-field error attribution
  const [resetOpen, setResetOpen] = React.useState(false)
  const [resetPass, setResetPass] = React.useState("")
  const [resetWord, setResetWord] = React.useState("")
  const [resetBusy, setResetBusy] = React.useState(false)
  const [resetPassError, setResetPassError] = React.useState<Refusal>(null)
  const [resetWordError, setResetWordError] = React.useState<Refusal>(null)
  const [resetServerError, setResetServerError] = React.useState<string | null>(
    null
  )
  const resetPassRef = React.useRef<HTMLInputElement>(null)
  const resetWordRef = React.useRef<HTMLInputElement>(null)

  const guardedResetOpenChange = React.useCallback(
    (next: boolean) => {
      if (!next && resetBusy) return
      setResetOpen(next)
    },
    [resetBusy]
  )
  const resetCloseGuard = useCloseGuard({
    open: resetOpen,
    onOpenChange: guardedResetOpenChange,
    dirty: Boolean(resetWord),
  })

  if (!payload || !meta) return null

  const selectedPreset = getKdfPreset(presetId)
  const protectionNow = matchKdfPreset(meta.kdf_params)
  const wrongCurrent = Boolean(
    rekeyFieldErrors.current && !rekeyFieldErrors.current.old
  )
  const samePhrase = samePassphrase(currentPass, newPass)
  const parsedBackup = backupFacts(importJson)
  // A server can be set to keep no snapshots: only promise what is seen here.
  const kept = meta.revisions.length
    ? "The vault as it is now is kept as a snapshot."
    : "Export a backup first if you want to keep what is here now."

  async function handleSavePreferences(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault()
    if (prefsSaving) return
    if (!prefsForm.check()) return

    setPrefsSaving(true)
    try {
      const next = prefsForm.draft
      await updatePreferences({
        auto_lock_minutes: next.auto_lock_minutes,
        clipboard_clear_seconds: next.clipboard_clear_seconds,
      })
      prefsForm.saveAs(next)
      toast.add({
        title: "Saved preferences",
        type: "success",
      })
    } catch (caught) {
      setPrefsConflict(isConflict(caught))
      prefsForm.refuse({}, saveRefusal(caught))
    } finally {
      setPrefsSaving(false)
    }
  }

  async function handleRekey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (rekeyBusy) return
    // What the last try said stays until the next answer: nothing moves.

    if (!currentPass) {
      setRekeyFieldErrors({
        current: { text: "Enter your current passphrase" },
      })
      curPassRef.current?.focus()
      return
    }
    if (newPass.length < 10) {
      setRekeyFieldErrors({
        next: "Use at least 10 characters",
      })
      newPassRef.current?.focus()
      return
    }
    if (!samePassphrase(newPass, confirmNewPass)) {
      setRekeyFieldErrors({ confirm: "The two passphrases do not match" })
      confirmNewPassRef.current?.focus()
      return
    }
    if (samePhrase && presetId === matchKdfPreset(meta!.kdf_params)) {
      setRekeyFieldErrors({ next: "Same as the current passphrase" })
      newPassRef.current?.focus()
      return
    }
    if (!meta!.revisions.length) return changePassphrase()
    // Without a focused opener the question asks `returnFocus` where to go.
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur()
    setRekeyAsk(true)
  }

  async function changePassphrase() {
    setShowNewPass(false)
    rekeyWrongRef.current = false
    setRekeyBusy(true)
    try {
      await rekeyVault(currentPass, newPass, selectedPreset.params)
      setRekeyFieldErrors({})
      toast.add({
        title: samePhrase ? "Changed the protection" : "Changed the passphrase",
        type: "success",
      })
    } catch (caught) {
      const error = {
        title:
          caught instanceof RekeyError
            ? caught.title
            : "Could not change the passphrase",
        text: describeVaultError(caught),
        open: caught instanceof RekeyError && caught.open,
        conflict: isConflict(caught) ? saveRefusal(caught) : undefined,
      }
      if (!isUnlocked()) {
        // This page is gone; which passphrase opens the vault still counts.
        if (caught instanceof RekeyError) {
          toast.add({
            title: error.title,
            description: error.text,
            type: "error",
            timeout: 0,
          })
        }
      } else if (
        caught instanceof ApiError &&
        caught.status === 401 &&
        !isSessionEnded(caught)
      ) {
        setRekeyError(null)
        setRekeyFieldErrors({ current: { text: "Wrong passphrase" } })
        rekeyWrongRef.current = true
        requestAnimationFrame(() => curPassRef.current?.focus())
      } else {
        setRekeyFieldErrors({})
        setRekeyError(error)
      }
    } finally {
      setRekeyBusy(false)
    }
  }

  async function handleDownloadBackup() {
    const backup = await exportBackup()
    if (!backup) return
    const blob = new Blob([backup.json], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `vault-backup-v${backup.version}.encrypted.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    if (backup.older) {
      toast.add({
        title: "Exported backup",
        description: `The file holds v${backup.version}, the newer vault that is open here.`,
        type: "success",
      })
      return
    }
    if (!backup.latest) {
      toast.add({
        title: "Exported backup, but it may be old",
        description: `The server did not answer. The file holds v${backup.version}, the last version this page has seen. Export again when you are connected.`,
        type: "warning",
        timeout: 15_000,
      })
      return
    }
    toast.add({
      title: "Exported backup",
      type: "success",
    })
  }

  async function loadBackupFile(file: File) {
    const session = ++importReadSessionRef.current
    let text = ""
    let problem: string | null = null
    try {
      // Before the size: a backup of the server is often larger.
      refuseServerBackup(await file.slice(0, 100).text())
      if (file.size > MAX_BODY_BYTES) {
        throw new VaultClientError(
          `This file is larger than ${bytes(MAX_BODY_BYTES)}, so it was not read.`
        )
      }
      text = await file.text()
      readBackup(text)
    } catch (caught) {
      text = ""
      problem =
        caught instanceof VaultClientError
          ? caught.message
          : "Could not read this file."
    }
    if (importReadSessionRef.current !== session) return
    setImportFileName(file.name)
    setImportJson(text)
    setImportError(problem ? { reasons: [problem], conflict: false } : null)
    setImportRawOpen(Boolean(problem))
  }

  async function handleImportBackup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (importBusy) return
    setImportBusy(true)
    try {
      const counts = await importEncryptedBackup(importJson, importPass)
      toast.add({
        title: "Imported backup",
        description: `${plural(counts.credentials, "credential")} and ${plural(counts.totps, "one-time code")}`,
        type: "success",
      })
      setImportJson("")
      setImportFileName(null)
      setImportPass("")
      setImportOpen(false)
    } catch (caught) {
      setImportError({
        reasons: [describeVaultError(caught)],
        conflict: isConflict(caught),
      })
    } finally {
      setImportBusy(false)
    }
  }

  async function handleConfirmReset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (resetBusy) return
    // As above: what the last try said stays until the next answer.
    setResetWordError(null)

    if (!resetPass) {
      setResetPassError({ text: "Enter your current passphrase" })
      resetPassRef.current?.focus()
      return
    }
    if (resetWord !== "RESET") {
      setResetPassError(null)
      setResetWordError({ text: "Type RESET in capital letters" })
      resetWordRef.current?.focus()
      return
    }
    setResetBusy(true)
    try {
      await resetVault(resetPass)
      setResetPass("")
      setResetWord("")
      setResetOpen(false)
      toast.add({
        title: "Reset the vault",
        description: "You can create a new one now.",
        type: "info",
      })
    } catch (caught) {
      if (
        caught instanceof ApiError &&
        caught.status === 401 &&
        !isSessionEnded(caught)
      ) {
        setResetServerError(null)
        setResetPassError({ text: "Wrong passphrase" })
        requestAnimationFrame(() => resetPassRef.current?.focus())
      } else {
        setResetPassError(null)
        setResetServerError(describeVaultError(caught))
      }
    } finally {
      setResetBusy(false)
    }
  }

  const leaveChanges = [
    ...prefsForm.changes.map((c) => c.label),
    ...(rekeyDirty ? ["Passphrase"] : []),
  ]

  return (
    <>
      <PageHeader
        title="Settings"
        actions={
          <Button
            variant="outline"
            disabled={rekeyBusy}
            onClick={() => lockVault("manual")}
          >
            <LockIcon data-icon="inline-start" aria-hidden />
            Lock vault
          </Button>
        }
      />

      <CardStack>
        <VaultFacts />
        <FormGrid
          left={
            <>
              {/* Option A: Inline CardFooter Save/Discard eliminates idle 56px bottom FormBar */}
              <form
                method="dialog"
                ref={prefsFormRef}
                onSubmit={handleSavePreferences}
                noValidate
              >
                <Card>
                  <CardHeader>
                    <CardTitle as="h2">Session and clipboard</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid gap-4">
                      <SaveRefused
                        reasons={prefsForm.otherErrors}
                        conflict={prefsConflict}
                      />
                      <ChangedElsewhere
                        fields={latestPrefs.changedOnBothSides}
                      />
                      <FieldRow>
                        <FormField
                          form={prefsForm}
                          name="auto_lock_minutes"
                          id={`${id}-autolock`}
                          hint="0 never locks by itself"
                        >
                          {({ id: fieldId, value, onChange, invalid }) => (
                            <NumberField
                              id={fieldId}
                              min={0}
                              max={240}
                              step={5}
                              unit="min"
                              disabled={prefsSaving}
                              invalid={invalid}
                              value={value}
                              onValueChange={(val) => {
                                if (typeof val === "number") onChange(val)
                              }}
                            />
                          )}
                        </FormField>

                        <FormField
                          form={prefsForm}
                          name="clipboard_clear_seconds"
                          id={`${id}-clip`}
                          hint="0 never clears it"
                        >
                          {({ id: fieldId, value, onChange, invalid }) => (
                            <NumberField
                              id={fieldId}
                              min={0}
                              max={300}
                              step={5}
                              unit="s"
                              disabled={prefsSaving}
                              invalid={invalid}
                              value={value}
                              onValueChange={(val) => {
                                if (typeof val === "number") onChange(val)
                              }}
                            />
                          )}
                        </FormField>
                      </FieldRow>
                    </div>
                  </CardContent>
                  <CardFooter className="justify-between gap-2">
                    <span className="text-xs text-muted-foreground">
                      {prefsForm.dirty ? "Unsaved changes" : "Saved in vault"}
                    </span>
                    <div className="flex items-center gap-2">
                      {prefsForm.dirty ? (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={prefsSaving}
                          onClick={() => prefsForm.discard()}
                        >
                          Discard
                        </Button>
                      ) : null}
                      <ActionButton
                        type="submit"
                        busy={prefsSaving}
                        disabled={!prefsForm.dirty}
                      >
                        Save preferences
                      </ActionButton>
                    </div>
                  </CardFooter>
                </Card>
              </form>

              <Card>
                <CardHeader>
                  <CardTitle as="h2">Backups and snapshots</CardTitle>
                  <CardDescription>
                    A backup opens only with the passphrase you had when you
                    made it.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col">
                  <div className="flex flex-1 flex-col gap-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <ActionButton
                        variant="outline"
                        icon={<DownloadIcon />}
                        onAction={handleDownloadBackup}
                      >
                        Export encrypted backup
                      </ActionButton>
                      <Button
                        variant="outline"
                        onClick={() => {
                          setImportRawOpen(false)
                          setImportOpen(true)
                        }}
                      >
                        <UploadIcon data-icon="inline-start" aria-hidden />
                        Import backup
                      </Button>
                    </div>

                    <div
                      ref={backupsHeadingRef}
                      tabIndex={-1}
                      className="flex flex-1 flex-col gap-2 border-t border-border pt-3 outline-none"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">
                          Snapshots
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {meta.revisions.length
                            ? `${meta.revisions.length} · Only the latest are kept`
                            : 0}
                        </span>
                      </div>

                      {meta.revisions.length === 0 ? (
                        <EmptyState
                          icon={HistoryIcon}
                          titleAs="h3"
                          title="No snapshots yet"
                          description="Each save puts the version before it here, unless your server keeps none."
                        />
                      ) : (
                        // Room for four rows and a cut one, and all that is left of the column:
                        // a longer list scrolls here and never outgrows the
                        // Passphrase card beside it.
                        <div
                          className={cn(
                            CARD_BLEED,
                            "relative flex-1 @min-[52rem]/form:min-h-45"
                          )}
                        >
                          <FadeScroll
                            flush
                            label="Snapshots"
                            className="max-h-60 rounded-none @min-[52rem]/form:absolute @min-[52rem]/form:inset-0 @min-[52rem]/form:max-h-none"
                          >
                            <ul className="divide-y divide-border">
                              {meta.revisions.map((rev) => (
                                <li key={rev.id}>
                                  <div className="flex items-center gap-2 px-(--card-spacing) py-1.5">
                                    <span className="w-12 shrink-0 text-sm font-medium tabular-nums">
                                      {`v${rev.version}`}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground tabular-nums">
                                      <Time iso={rev.created_at} mode="ago" /> ·{" "}
                                      {bytes(rev.blob_bytes)}
                                    </span>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      aria-label={`Restore snapshot v${rev.version}`}
                                      onClick={() => {
                                        setRestoreTarget(rev)
                                        setRestoreOpen(true)
                                      }}
                                    >
                                      <RotateCcwIcon
                                        data-icon="inline-start"
                                        aria-hidden
                                      />
                                      Restore
                                    </Button>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          </FadeScroll>
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </>
          }
          right={
            <>
              <Card>
                <CardHeader>
                  <CardTitle as="h2">Passphrase</CardTitle>
                  <CardDescription>
                    To change only the protection, type the same passphrase
                    again.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <FieldGroup className="gap-4">
                    <DefinitionList columns={1}>
                      <Definition label="Protection now">
                        {protectionNow === "custom"
                          ? "Custom"
                          : getKdfPreset(protectionNow).label}{" "}
                        <span
                          className="font-mono text-xs text-muted-foreground"
                          translate="no"
                        >
                          {formatKdfSummary(meta.kdf_params)}
                        </span>
                      </Definition>
                    </DefinitionList>

                    <form
                      method="dialog"
                      ref={rekeyFormRef}
                      onSubmit={handleRekey}
                      noValidate
                      className="grid gap-4"
                    >
                      {rekeyError?.conflict ? (
                        <SaveRefused
                          reasons={rekeyError.conflict}
                          conflict
                          onReloaded={() => setRekeyError(null)}
                        />
                      ) : rekeyError ? (
                        <Alert variant="destructive">
                          <AlertCircleIcon aria-hidden />
                          <AlertTitle>{rekeyError.title}</AlertTitle>
                          <AlertDescription>{rekeyError.text}</AlertDescription>
                        </Alert>
                      ) : null}

                      <Field data-invalid={wrongCurrent ? "true" : undefined}>
                        <FieldLabel htmlFor={`${id}-cur-pass`}>
                          Current passphrase
                        </FieldLabel>
                        <PasswordInput
                          id={`${id}-cur-pass`}
                          inputRef={curPassRef}
                          autoComplete="current-password"
                          busy={rekeyBusy}
                          invalid={wrongCurrent}
                          showLabel="Show current passphrase"
                          hideLabel="Hide current passphrase"
                          value={currentPass}
                          onChange={(next) => {
                            setCurrentPass(next)
                            setRekeyFieldErrors((prev) => ({
                              ...prev,
                              current: aged(prev.current ?? null),
                            }))
                          }}
                        />
                        <RefusalLine
                          refusal={rekeyFieldErrors.current ?? null}
                        />
                      </Field>

                      <Field
                        data-invalid={
                          rekeyFieldErrors.next ? "true" : undefined
                        }
                      >
                        <FieldLabel htmlFor={`${id}-new-pass`}>
                          New passphrase
                        </FieldLabel>
                        <PasswordInput
                          id={`${id}-new-pass`}
                          inputRef={newPassRef}
                          autoComplete="new-password"
                          busy={rekeyBusy}
                          invalid={Boolean(rekeyFieldErrors.next)}
                          revealed={showNewPass}
                          onRevealedChange={setShowNewPass}
                          showLabel="Show new passphrase"
                          hideLabel="Hide new passphrase"
                          value={newPass}
                          onChange={(next) => {
                            setNewPass(next)
                            setRekeyFieldErrors((prev) => ({
                              ...prev,
                              next: undefined,
                            }))
                          }}
                        />
                        <PasswordStrength
                          passphrase={newPass}
                          error={rekeyFieldErrors.next}
                        />
                      </Field>

                      <Field
                        data-invalid={
                          rekeyFieldErrors.confirm ? "true" : undefined
                        }
                      >
                        <FieldLabel htmlFor={`${id}-confirm-new`}>
                          Confirm new passphrase
                        </FieldLabel>
                        <PasswordInput
                          id={`${id}-confirm-new`}
                          inputRef={confirmNewPassRef}
                          autoComplete="new-password"
                          busy={rekeyBusy}
                          invalid={Boolean(rekeyFieldErrors.confirm)}
                          revealed={showNewPass}
                          onRevealedChange={setShowNewPass}
                          showLabel="Show confirmation passphrase"
                          hideLabel="Hide confirmation passphrase"
                          value={confirmNewPass}
                          onChange={(next) => {
                            setConfirmNewPass(next)
                            setRekeyFieldErrors((prev) => ({
                              ...prev,
                              confirm: undefined,
                            }))
                          }}
                        />
                        <PassphraseMatchIndicator
                          passphrase={newPass}
                          confirm={confirmNewPass}
                          error={rekeyFieldErrors.confirm}
                        />
                      </Field>

                      <Field>
                        <FieldLabel id={`${id}-rekey-kdf-label`}>
                          Protection against guessing
                        </FieldLabel>
                        <SelectField
                          id={`${id}-rekey-kdf`}
                          labelledBy={`${id}-rekey-kdf-label`}
                          value={presetId}
                          disabled={rekeyBusy}
                          options={KDF_PRESETS.map((p) => ({
                            value: p.id,
                            label: p.label,
                          }))}
                          onValueChange={(val) => {
                            if (val) setPresetId(val as KdfPresetId)
                          }}
                        />
                        <FieldDescription>
                          {selectedPreset.summary}
                        </FieldDescription>
                      </Field>

                      <div className="flex justify-end">
                        <ActionButton
                          type="submit"
                          busy={rekeyBusy}
                          icon={<KeyRoundIcon />}
                          disabled={rekeyBusy}
                        >
                          Change passphrase
                        </ActionButton>
                      </div>
                    </form>
                  </FieldGroup>
                </CardContent>
              </Card>

              <Card className="bg-danger-bg ring-danger-edge">
                <CardHeader>
                  <CardTitle as="h2" className="flex items-center gap-2">
                    <AlertTriangleIcon
                      className="size-4 shrink-0 text-danger-icon"
                      aria-hidden
                    />
                    <span>Danger zone</span>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-danger-fg">
                      Deletes the vault and all its snapshots for good.
                    </span>
                    <Button
                      type="button"
                      variant="destructive"
                      onClick={() => setResetOpen(true)}
                    >
                      <Trash2Icon data-icon="inline-start" aria-hidden />
                      Reset vault
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </>
          }
        />
      </CardStack>

      <LeaveGuardDialog
        guard={leaveGuard}
        description={
          rekeyBusy ? "The passphrase is being changed right now." : undefined
        }
        changes={leaveChanges}
      />

      <ConfirmDialog
        open={restoreOpen}
        onOpenChange={setRestoreOpen}
        returnFocus={() => backupsHeadingRef.current}
        title={
          restoreTarget
            ? `Restore snapshot v${restoreTarget.version}?`
            : "Restore snapshot?"
        }
        description={
          <>
            It is from <Time iso={restoreTarget?.created_at} />
            {NBSP}UTC. Everything you added or changed since then leaves the
            vault, preferences too. {kept}
          </>
        }
        action="Restore snapshot"
        destructive={false}
        onConfirm={async () => {
          if (!restoreTarget) return
          const targetVer = restoreTarget.version
          try {
            await restoreRevision(restoreTarget.id)
          } catch (caught) {
            if (!isConflict(caught)) throw caught
            // The question closes and has no place for the way out.
            return tellConflict(caught)
          }
          toast.add({
            title: `Restored snapshot v${targetVer}`,
            type: "success",
          })
        }}
      />

      <ConfirmDialog
        open={rekeyAsk}
        onOpenChange={setRekeyAsk}
        returnFocus={() =>
          rekeyWrongRef.current
            ? curPassRef.current
            : rekeyFormRef.current?.querySelector<HTMLElement>("[type=submit]")
        }
        title={samePhrase ? "Change the protection?" : "Change the passphrase?"}
        description={`This also deletes ${plural(meta.revisions.length, "snapshot")} for good.`}
        action={samePhrase ? "Change protection" : "Change passphrase"}
        onConfirm={changePassphrase}
      />

      {/* Unified Reset modal with per-field errors and single error banner */}
      <Dialog
        open={resetOpen}
        onOpenChange={(next) => {
          if (!next && resetBusy) return
          resetCloseGuard.onOpenChange(next)
        }}
        onOpenChangeComplete={(isOpen) => {
          if (!isOpen) {
            setResetPass("")
            setResetWord("")
            setResetPassError(null)
            setResetWordError(null)
            setResetServerError(null)
          }
        }}
      >
        <DialogContent>
          <form onSubmit={handleConfirmReset} noValidate className="contents">
            <DialogHeader>
              <DialogTitle>Reset the vault?</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <FieldGroup>
                <p className="text-sm text-pretty text-muted-foreground">
                  This deletes the vault and all its snapshots for good. Export
                  a backup first if you want a copy.
                </p>

                <DialogError message={resetServerError} />

                <Field
                  data-invalid={
                    resetPassError && !resetPassError.old ? "true" : undefined
                  }
                >
                  <FieldLabel htmlFor={`${id}-reset-pass`}>
                    Current passphrase
                  </FieldLabel>
                  <PasswordInput
                    id={`${id}-reset-pass`}
                    inputRef={resetPassRef}
                    autoComplete="current-password"
                    busy={resetBusy}
                    invalid={Boolean(resetPassError && !resetPassError.old)}
                    value={resetPass}
                    onChange={(next) => {
                      setResetPass(next)
                      setResetPassError(aged)
                    }}
                  />
                  <RefusalLine refusal={resetPassError} />
                </Field>

                <Field
                  data-invalid={
                    resetWordError && !resetWordError.old ? "true" : undefined
                  }
                >
                  <FieldLabel htmlFor={`${id}-reset-word`}>
                    Type RESET to confirm
                  </FieldLabel>
                  <Input
                    id={`${id}-reset-word`}
                    ref={resetWordRef}
                    disabled={resetBusy}
                    autoComplete="off"
                    spellCheck={false}
                    translate="no"
                    aria-invalid={
                      (resetWordError && !resetWordError.old) || undefined
                    }
                    value={resetWord}
                    onChange={(e) => {
                      setResetWord(e.target.value)
                      setResetWordError(aged)
                    }}
                  />
                  <RefusalLine refusal={resetWordError} />
                </Field>
              </FieldGroup>
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={resetBusy}
                onClick={() => resetCloseGuard.onOpenChange(false)}
              >
                Cancel
              </Button>
              <ActionButton
                type="submit"
                variant="destructive"
                busy={resetBusy}
                icon={<Trash2Icon />}
                disabled={resetBusy}
              >
                Reset vault
              </ActionButton>
            </DialogFooter>
          </form>
          <LeaveGuardDialog guard={resetCloseGuard} />
        </DialogContent>
      </Dialog>

      {/* Import encrypted backup: controlled Disclosure + recessed metadata summary */}
      <Dialog
        open={importOpen}
        onOpenChange={(next) => {
          if (!next && importBusy) return
          importCloseGuard.onOpenChange(next)
        }}
        onOpenChangeComplete={(isOpen) => {
          if (!isOpen) {
            importReadSessionRef.current += 1
            setImportJson("")
            setImportFileName(null)
            setImportRawOpen(false)
            setImportPass("")
            setImportError(null)
          }
        }}
      >
        <DialogContent>
          <form onSubmit={handleImportBackup} noValidate className="contents">
            <DialogHeader>
              <DialogTitle>Import backup</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <FieldGroup>
                <p className="text-sm text-pretty text-muted-foreground">
                  This replaces all credentials, one-time codes and preferences.{" "}
                  {kept}
                </p>

                {importError ? (
                  <SaveRefused
                    {...importError}
                    onReloaded={() => setImportError(null)}
                  />
                ) : null}

                <Field>
                  <FieldLabel htmlFor={`${id}-import-file`}>
                    Backup file
                  </FieldLabel>
                  {/* The browser's own file box forgets the name when it is
                      emptied, which choosing the same file again needs. */}
                  <div className="flex items-center gap-2">
                    <Button
                      id={`${id}-import-file`}
                      type="button"
                      variant="outline"
                      disabled={importBusy}
                      aria-describedby={`${id}-import-name`}
                      onClick={() => importFileRef.current?.click()}
                    >
                      Choose file
                    </Button>
                    <span
                      id={`${id}-import-name`}
                      className="min-w-0 truncate text-sm text-muted-foreground"
                      translate="no"
                    >
                      {importFileName ?? "No file chosen"}
                    </span>
                    <input
                      ref={importFileRef}
                      type="file"
                      accept="application/json,.json"
                      hidden
                      onChange={(e) => {
                        const file = e.currentTarget.files?.[0]
                        e.currentTarget.value = ""
                        if (file) void loadBackupFile(file)
                      }}
                    />
                  </div>
                </Field>

                {parsedBackup ? (
                  <div className="rounded-lg border border-border bg-muted p-3">
                    <DefinitionList columns={2}>
                      <Definition label="Version">
                        {parsedBackup.version !== null
                          ? `v${parsedBackup.version}`
                          : DASH}
                      </Definition>
                      <Definition label="Exported">
                        {parsedBackup.exportedAt ? (
                          <>
                            <Time iso={parsedBackup.exportedAt} />
                            {NBSP}UTC
                          </>
                        ) : (
                          DASH
                        )}
                      </Definition>
                    </DefinitionList>
                  </div>
                ) : null}

                <Disclosure
                  summary="Backup as text"
                  open={importRawOpen}
                  onOpenChange={setImportRawOpen}
                >
                  <Field>
                    <FieldLabel htmlFor={`${id}-import-json`}>
                      Paste the backup here
                    </FieldLabel>
                    <Textarea
                      id={`${id}-import-json`}
                      autoComplete="off"
                      rows={5}
                      spellCheck={false}
                      translate="no"
                      className="font-mono text-xs"
                      disabled={importBusy}
                      value={importJson}
                      onChange={(e) => {
                        setImportJson(e.target.value)
                        setImportFileName(null)
                      }}
                    />
                  </Field>
                </Disclosure>

                <Field>
                  <FieldLabel htmlFor={`${id}-import-pass`}>
                    Passphrase of this backup
                  </FieldLabel>
                  <PasswordInput
                    id={`${id}-import-pass`}
                    autoComplete="off"
                    busy={importBusy}
                    value={importPass}
                    onChange={(next) => {
                      setImportPass(next)
                    }}
                  />
                  <FieldDescription>
                    The one you had when you made it
                  </FieldDescription>
                </Field>
              </FieldGroup>
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={importBusy}
                onClick={() => importCloseGuard.onOpenChange(false)}
              >
                Cancel
              </Button>
              <ActionButton
                type="submit"
                busy={importBusy}
                disabled={!importJson.trim() || !importPass}
              >
                Import backup
              </ActionButton>
            </DialogFooter>
          </form>
          <LeaveGuardDialog guard={importCloseGuard} />
        </DialogContent>
      </Dialog>
    </>
  )
}
