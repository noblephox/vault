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
import { CappedList } from "@/components/kit/capped-list"
import { ConfirmDialog } from "@/components/kit/confirm-dialog"
import { Definition, DefinitionList } from "@/components/kit/definition"
import { Disclosure } from "@/components/kit/disclosure"
import { DialogError } from "@/components/kit/form-errors"
import {
  FieldRow,
  FormField,
  FormGrid,
} from "@/components/kit/form-layout"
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
import { StatusBadge, defineStatuses } from "@/components/kit/status-badge"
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
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { ApiError, isSessionEnded } from "@/lib/api"
import {
  DEFAULT_KDF_PRESET,
  KDF_PRESETS,
  type KdfParams,
  type KdfPresetId,
  formatKdfSummary,
  getKdfPreset,
  matchKdfPreset,
} from "@/lib/crypto/kdf"
import { DASH, bytes, plural } from "@/lib/format"
import type { VaultPreferences } from "@/lib/crypto/vault-schema"
import { useLatestRecord } from "@/lib/use-latest-record"
import type { RevisionSummary } from "@/lib/vault-api"
import { RekeyError, rekeyNotDone } from "@/lib/vault-answers"
import { describeVaultError, saveRefusal, useVault } from "@/lib/vault-store"

import { ChangedElsewhere } from "./changed-elsewhere"
import { PasswordInput } from "./password-input"
import {
  PassphraseMatchIndicator,
  PasswordStrength,
} from "./password-strength"
import { useVaultNotices } from "./use-vault-notices"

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
    label: "Auto-lock idle",
    check: (v) =>
      v < 0 || v > 240 ? "Enter a value between 0 and 240 minutes." : null,
  },
  clipboard_clear_seconds: {
    label: "Clipboard clear",
    check: (v) =>
      v < 0 || v > 300 ? "Enter a value between 0 and 300 seconds." : null,
  },
}

const MAX_BACKUP_FILE_BYTES = 10 * 1024 * 1024

const BACKUP_STATUS = defineStatuses({
  verified: { tone: "ok", label: "Valid v1 backup" },
})

type ParsedBackupMeta = {
  version: number | null
  exportedAt: string | null
  kdfSummary: string
}

function parseBackupPreview(raw: string): ParsedBackupMeta | null {
  if (!raw.trim()) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object") return null
    const obj = parsed as Record<string, unknown>
    if (
      obj.format !== "noblephox-vault-backup-v1" ||
      typeof obj.kdf_salt !== "string" ||
      typeof obj.encrypted_blob !== "string" ||
      !obj.kdf_params ||
      typeof obj.kdf_params !== "object"
    ) {
      return null
    }
    const kdf = obj.kdf_params as Partial<KdfParams>
    if (
      kdf.algorithm !== "argon2id" ||
      typeof kdf.memory_kib !== "number" ||
      typeof kdf.iterations !== "number" ||
      typeof kdf.parallelism !== "number"
    ) {
      return null
    }
    return {
      version: typeof obj.version === "number" ? obj.version : null,
      exportedAt: typeof obj.exported_at === "string" ? obj.exported_at : null,
      kdfSummary: formatKdfSummary(kdf as KdfParams),
    }
  } catch {
    return null
  }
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
  } | null>(null)
  const [rekeyFieldErrors, setRekeyFieldErrors] = React.useState<{
    current?: string
    next?: string
    confirm?: string
  }>({})
  const [rekeyBusy, setRekeyBusy] = React.useState(false)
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
  }

  // The server has told meanwhile that it was not changed.
  if (rekeyError?.open && !asking) {
    const { title, message } = rekeyNotDone()
    setRekeyError({ title, text: message, open: false })
  }

  const rekeyDirty = Boolean(
    currentPass || newPass || confirmNewPass || presetId !== activePresetId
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
  const [importRawOpen, setImportRawOpen] = React.useState(true)
  const [importPass, setImportPass] = React.useState("")
  const [importBusy, setImportBusy] = React.useState(false)
  const [importError, setImportError] = React.useState<string | null>(null)
  const importReadSessionRef = React.useRef(0)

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
    dirty: Boolean(importJson.trim() || importPass),
  })

  // Unified Reset modal state with separate per-field error attribution
  const [resetOpen, setResetOpen] = React.useState(false)
  const [resetPass, setResetPass] = React.useState("")
  const [resetWord, setResetWord] = React.useState("")
  const [resetBusy, setResetBusy] = React.useState(false)
  const [resetPassError, setResetPassError] = React.useState<string | null>(
    null
  )
  const [resetWordError, setResetWordError] = React.useState<string | null>(
    null
  )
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
    dirty: Boolean(resetPass || resetWord),
  })

  if (!payload || !meta) return null

  const selectedPreset = getKdfPreset(presetId)
  const parsedBackup = parseBackupPreview(importJson)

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
        title: "Preferences saved",
        description: "Encrypted inside your vault.",
        type: "success",
      })
    } catch (caught) {
      tellConflict(caught)
      prefsForm.refuse({}, saveRefusal(caught))
    } finally {
      setPrefsSaving(false)
    }
  }

  async function handleRekey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (rekeyBusy) return
    setRekeyError(null)
    setRekeyFieldErrors({})

    if (!currentPass) {
      setRekeyFieldErrors({ current: "Enter your current master passphrase." })
      curPassRef.current?.focus()
      return
    }
    if (newPass.length < 10) {
      setRekeyFieldErrors({
        next: "New passphrase must be at least 10 characters.",
      })
      newPassRef.current?.focus()
      return
    }
    if (newPass !== confirmNewPass) {
      setRekeyFieldErrors({
        confirm: "New passphrase confirmation does not match.",
      })
      confirmNewPassRef.current?.focus()
      return
    }

    setShowNewPass(false)
    setRekeyBusy(true)
    try {
      const { durationMs } = await rekeyVault(
        currentPass,
        newPass,
        selectedPreset.params
      )
      toast.add({
        title: "Master passphrase rotated",
        description: `Re-encrypted vault in ${(durationMs / 1000).toFixed(2)}s with a fresh server gate seed.`,
        type: "success",
      })
    } catch (caught) {
      const error = {
        title:
          caught instanceof RekeyError
            ? caught.title
            : "Passphrase rotation failed",
        text: describeVaultError(caught),
        open: caught instanceof RekeyError && caught.open,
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
        setRekeyFieldErrors({
          current: "Current master passphrase is incorrect.",
        })
        requestAnimationFrame(() => curPassRef.current?.focus())
      } else {
        tellConflict(caught)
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
    if (!backup.latest) {
      toast.add({
        title: "Backup downloaded, but it may be old",
        description: `The server did not answer. The file holds v${backup.version}, the last version this page has seen. Export again when you are connected.`,
        type: "warning",
        timeout: 15_000,
      })
      return
    }
    toast.add({
      title: "Encrypted backup downloaded",
      description: "Contains only AES-256-GCM ciphertext and KDF metadata.",
      type: "success",
    })
  }

  async function handleImportBackup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (importBusy) return
    setImportError(null)
    if (!importJson.trim()) {
      setImportError("Paste or load an encrypted backup JSON file.")
      return
    }
    if (!importPass) {
      setImportError("Enter the passphrase that encrypted this backup.")
      return
    }
    setImportBusy(true)
    try {
      const counts = await importEncryptedBackup(importJson, importPass)
      toast.add({
        title: "Backup restored into vault",
        description: `Restored ${plural(counts.credentials, "credential")} and ${plural(counts.totps, "TOTP key")}.`,
        type: "success",
      })
      setImportJson("")
      setImportFileName(null)
      setImportPass("")
      setImportOpen(false)
    } catch (caught) {
      tellConflict(caught)
      setImportError(describeVaultError(caught))
    } finally {
      setImportBusy(false)
    }
  }

  async function handleConfirmReset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (resetBusy) return
    setResetPassError(null)
    setResetWordError(null)
    setResetServerError(null)

    if (!resetPass) {
      setResetPassError("Enter your current master passphrase.")
      resetPassRef.current?.focus()
      return
    }
    if (resetWord !== "RESET") {
      setResetWordError("Type RESET in all caps to confirm permanent deletion.")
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
        title: "Vault reset",
        description: "You can now initialize a new encrypted vault.",
        type: "info",
      })
    } catch (caught) {
      if (
        caught instanceof ApiError &&
        caught.status === 401 &&
        !isSessionEnded(caught)
      ) {
        setResetPassError("Current master passphrase is incorrect.")
        requestAnimationFrame(() => resetPassRef.current?.focus())
      } else {
        setResetServerError(describeVaultError(caught))
      }
    } finally {
      setResetBusy(false)
    }
  }

  const leaveChanges = [
    ...prefsForm.changes.map((c) => c.label),
    ...(rekeyDirty ? ["Master passphrase / KDF draft"] : []),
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
                    <DialogError errors={prefsForm.otherErrors} />
                    <ChangedElsewhere fields={latestPrefs.changedOnBothSides} />
                    <FieldRow>
                      <FormField
                        form={prefsForm}
                        name="auto_lock_minutes"
                        id={`${id}-autolock`}
                        hint="0 disables idle locking"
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
                        hint="0 disables auto-clear"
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
                <CardTitle as="h2">Encrypted backups and revisions</CardTitle>
                <CardDescription>
                  Backups stay end-to-end encrypted with AES-256-GCM. The server
                  archives previous encrypted snapshots on each save.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <ActionButton
                      variant="secondary"
                      icon={<DownloadIcon />}
                      onAction={handleDownloadBackup}
                    >
                      Export encrypted backup
                    </ActionButton>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setImportRawOpen(true)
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
                    className="grid gap-2 border-t border-border pt-3 outline-none"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-muted-foreground">
                        Archived snapshots
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {meta.revisions.length}
                      </span>
                    </div>

                    {meta.revisions.length === 0 ? (
                      <EmptyState
                        icon={HistoryIcon}
                        titleAs="h3"
                        title="No archived revisions yet"
                        description="Previous encrypted snapshots appear here automatically after you update the vault."
                      />
                    ) : (
                      <div className={CARD_BLEED}>
                        <CappedList
                          items={meta.revisions}
                          cap={5}
                          noun="revisions"
                          variant="plain"
                          className="divide-y divide-border"
                          getKey={(rev) => rev.id}
                          renderItem={(rev) => (
                            <Item variant="row">
                              <ItemContent>
                                <ItemTitle className="tabular-nums">
                                  {`v${rev.version}`}
                                </ItemTitle>
                                <ItemDescription>
                                  <Time iso={rev.created_at} mode="ago" /> ·{" "}
                                  <span className="tabular-nums">
                                    {bytes(rev.blob_bytes)}
                                  </span>
                                </ItemDescription>
                              </ItemContent>
                              <ItemActions>
                                <Button
                                  type="button"
                                  variant="outline"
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
                              </ItemActions>
                            </Item>
                          )}
                        />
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
                <CardTitle as="h2">Master passphrase and KDF</CardTitle>
                <CardDescription>
                  Re-encrypt your vault under a new passphrase or Argon2id
                  preset. Rotating the passphrase clears previous server
                  revision snapshots.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <FieldGroup className="gap-4">
                  <DefinitionList columns={1}>
                    <Definition label="Active KDF" mono>
                      {formatKdfSummary(meta.kdf_params)}
                    </Definition>
                  </DefinitionList>

                  <form method="dialog" onSubmit={handleRekey} noValidate className="grid gap-4">
                {rekeyError ? (
                  <Alert variant="destructive">
                    <AlertCircleIcon aria-hidden />
                    <AlertTitle>{rekeyError.title}</AlertTitle>
                    <AlertDescription>{rekeyError.text}</AlertDescription>
                  </Alert>
                ) : null}

                <Field
                  data-invalid={rekeyFieldErrors.current ? "true" : undefined}
                >
                  <FieldLabel htmlFor={`${id}-cur-pass`}>
                    Current passphrase
                  </FieldLabel>
                  <PasswordInput
                    id={`${id}-cur-pass`}
                    inputRef={curPassRef}
                    autoComplete="current-password"
                    busy={rekeyBusy}
                    invalid={Boolean(rekeyFieldErrors.current)}
                    showLabel="Show current passphrase"
                    hideLabel="Hide current passphrase"
                    value={currentPass}
                    onChange={(next) => {
                      setCurrentPass(next)
                      setRekeyError(null)
                      setRekeyFieldErrors((prev) => ({
                        ...prev,
                        current: undefined,
                      }))
                    }}
                  />
                  {rekeyFieldErrors.current ? (
                    <FieldError>{rekeyFieldErrors.current}</FieldError>
                  ) : null}
                </Field>

                <Field
                  data-invalid={rekeyFieldErrors.next ? "true" : undefined}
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
                      setRekeyError(null)
                      setRekeyFieldErrors((prev) => ({
                        ...prev,
                        next: undefined,
                      }))
                    }}
                  />
                  {rekeyFieldErrors.next ? (
                    <FieldError>{rekeyFieldErrors.next}</FieldError>
                  ) : null}
                  <PasswordStrength
                    passphrase={newPass}
                    hideDescription={Boolean(rekeyFieldErrors.next)}
                  />
                </Field>

                <Field
                  data-invalid={rekeyFieldErrors.confirm ? "true" : undefined}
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
                      setRekeyError(null)
                      setRekeyFieldErrors((prev) => ({
                        ...prev,
                        confirm: undefined,
                      }))
                    }}
                  />
                  {rekeyFieldErrors.confirm ? (
                    <FieldError>{rekeyFieldErrors.confirm}</FieldError>
                  ) : null}
                  <PassphraseMatchIndicator
                    passphrase={newPass}
                    confirm={confirmNewPass}
                  />
                </Field>

                <Field>
                  <FieldLabel id={`${id}-rekey-kdf-label`}>
                    Target KDF hardness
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
                  <FieldDescription>{selectedPreset.summary}</FieldDescription>
                </Field>

                <div className="flex justify-end">
                  <ActionButton
                    type="submit"
                    busy={rekeyBusy}
                    icon={<KeyRoundIcon />}
                    disabled={rekeyBusy}
                  >
                    Rotate passphrase
                  </ActionButton>
                </div>
              </form>
                </FieldGroup>
              </CardContent>
            </Card>
          </>
        }
      />

      {/* Last on the page and full width, so it never unbalances the columns */}
      <Card className="border border-danger-edge bg-danger-bg ring-0">
        <CardHeader>
          <CardTitle as="h2" className="flex items-center gap-2">
            <AlertTriangleIcon
              className="size-4 shrink-0 text-danger-icon"
              aria-hidden
            />
            <span>Danger zone</span>
          </CardTitle>
          <CardDescription>
            Permanently wipe the encrypted vault and all server revisions
            after verifying your current master passphrase.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-danger-fg">
              Requires current passphrase and RESET confirmation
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
      </CardStack>

      <LeaveGuardDialog
        guard={leaveGuard}
        description={
          rekeyBusy
            ? "Passphrase rotation is currently running."
            : undefined
        }
        changes={leaveChanges}
      />

      <ConfirmDialog
        open={restoreOpen}
        onOpenChange={setRestoreOpen}
        returnFocus={() => backupsHeadingRef.current}
        title={
          restoreTarget
            ? `Restore encrypted snapshot v${restoreTarget.version}?`
            : "Restore snapshot?"
        }
        description="Your current vault state will be archived as a new revision before restoring this snapshot."
        action="Restore snapshot"
        destructive={false}
        onConfirm={async () => {
          if (!restoreTarget) return
          const targetVer = restoreTarget.version
          try {
            await restoreRevision(restoreTarget.id)
          } catch (caught) {
            tellConflict(caught)
            throw caught
          }
          toast.add({
            title: `Restored version v${targetVer}`,
            type: "success",
          })
        }}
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
              <DialogTitle>Permanently reset vault?</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <FieldGroup>
                <p className="text-sm text-pretty text-muted-foreground">
                  This deletes the encrypted vault blob and every archived
                  server revision permanently. Export an encrypted backup first
                  if you want a copy.
                </p>

                <DialogError message={resetServerError} />

                <Field data-invalid={resetPassError ? "true" : undefined}>
                  <FieldLabel htmlFor={`${id}-reset-pass`}>
                    Current master passphrase
                  </FieldLabel>
                  <PasswordInput
                    id={`${id}-reset-pass`}
                    inputRef={resetPassRef}
                    autoComplete="current-password"
                    busy={resetBusy}
                    invalid={Boolean(resetPassError)}
                    value={resetPass}
                    onChange={(next) => {
                      setResetPass(next)
                      setResetPassError(null)
                      setResetServerError(null)
                    }}
                  />
                  {resetPassError ? (
                    <FieldError>{resetPassError}</FieldError>
                  ) : null}
                </Field>

                <Field data-invalid={resetWordError ? "true" : undefined}>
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
                    aria-invalid={Boolean(resetWordError) || undefined}
                    value={resetWord}
                    onChange={(e) => {
                      setResetWord(e.target.value)
                      setResetWordError(null)
                      setResetServerError(null)
                    }}
                  />
                  {resetWordError ? (
                    <FieldError>{resetWordError}</FieldError>
                  ) : null}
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
            setImportRawOpen(true)
            setImportPass("")
            setImportError(null)
          }
        }}
      >
        <DialogContent>
          <form onSubmit={handleImportBackup} noValidate className="contents">
            <DialogHeader>
              <DialogTitle>Import encrypted backup</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <FieldGroup>
                <p className="text-sm text-pretty text-muted-foreground">
                  Importing replaces your current credentials, TOTP keys, and
                  preferences. Your current encrypted vault is archived as a
                  revision snapshot first.
                </p>

                <DialogError message={importError} />

                <Field>
                  <FieldLabel htmlFor={`${id}-import-file`} optional>
                    Load backup file (.json)
                  </FieldLabel>
                  <Input
                    id={`${id}-import-file`}
                    type="file"
                    accept="application/json,.json"
                    disabled={importBusy}
                    onChange={(e) => {
                      const inputEl = e.currentTarget
                      const file = inputEl.files?.[0]
                      if (!file) return
                      const fileName = file.name
                      if (file.size > MAX_BACKUP_FILE_BYTES) {
                        setImportError(
                          `"${fileName}" exceeds the 10 MiB backup size limit.`
                        )
                        inputEl.value = ""
                        return
                      }
                      const readSession = ++importReadSessionRef.current
                      void file
                        .text()
                        .then((text) => {
                          if (importReadSessionRef.current !== readSession) {
                            return
                          }
                          setImportJson(text)
                          setImportFileName(fileName)
                          const valid = parseBackupPreview(text)
                          if (valid) {
                            setImportError(null)
                            setImportRawOpen(false)
                          } else {
                            setImportError(
                              `"${fileName}" is not a valid noblephox-vault-backup-v1 JSON file.`
                            )
                            setImportRawOpen(true)
                          }
                        })
                        .catch(() => {
                          if (importReadSessionRef.current !== readSession) {
                            return
                          }
                          setImportError(
                            `Could not read "${fileName}". Check file permissions and try again.`
                          )
                        })
                        .finally(() => {
                          inputEl.value = ""
                        })
                    }}
                  />
                  {importFileName ? (
                    <FieldDescription>
                      Loaded{" "}
                      <span className="font-mono text-xs" translate="no">
                        {importFileName}
                      </span>
                    </FieldDescription>
                  ) : null}
                </Field>

                {parsedBackup ? (
                  <div className="grid gap-3 rounded-lg border border-border bg-muted p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">
                        Backup file ready
                      </span>
                      <StatusBadge look={BACKUP_STATUS.verified} />
                    </div>
                    <DefinitionList columns={2}>
                      <Definition label="Version" mono>
                        {parsedBackup.version !== null
                          ? `v${parsedBackup.version}`
                          : DASH}
                      </Definition>
                      <Definition label="Exported">
                        {parsedBackup.exportedAt ? (
                          <Time iso={parsedBackup.exportedAt} mode="day" />
                        ) : (
                          DASH
                        )}
                      </Definition>
                      <Definition label="KDF" mono span>
                        {parsedBackup.kdfSummary}
                      </Definition>
                    </DefinitionList>
                  </div>
                ) : null}

                <Disclosure
                  summary="View or paste raw JSON"
                  open={importRawOpen}
                  onOpenChange={setImportRawOpen}
                >
                  <Field>
                    <FieldLabel htmlFor={`${id}-import-json`}>
                      Encrypted backup JSON
                    </FieldLabel>
                    <Textarea
                      id={`${id}-import-json`}
                      rows={5}
                      spellCheck={false}
                      translate="no"
                      className="font-mono text-xs"
                      disabled={importBusy}
                      value={importJson}
                      onChange={(e) => {
                        setImportJson(e.target.value)
                        setImportError(null)
                      }}
                    />
                  </Field>
                </Disclosure>

                <Field>
                  <FieldLabel htmlFor={`${id}-import-pass`}>
                    Backup passphrase
                  </FieldLabel>
                  <PasswordInput
                    id={`${id}-import-pass`}
                    autoComplete="off"
                    busy={importBusy}
                    value={importPass}
                    onChange={(next) => {
                      setImportPass(next)
                      setImportError(null)
                    }}
                  />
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
                Decrypt and restore
              </ActionButton>
            </DialogFooter>
          </form>
          <LeaveGuardDialog guard={importCloseGuard} />
        </DialogContent>
      </Dialog>
    </>
  )
}
