"use client"

import * as React from "react"
import {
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
import { FormBar } from "@/components/kit/form-bar"
import { DialogError } from "@/components/kit/form-errors"
import {
  FieldRow,
  FormCard,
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
import { PageHeader } from "@/components/kit/page-header"
import { SelectField } from "@/components/kit/select-field"
import { EmptyState } from "@/components/kit/states"
import { StatusBadge, defineStatuses } from "@/components/kit/status-badge"
import { Time } from "@/components/kit/time"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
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
import {
  DEFAULT_KDF_PRESET,
  KDF_PRESETS,
  type KdfParams,
  type KdfPresetId,
  formatKdfSummary,
  getKdfPreset,
  matchKdfPreset,
} from "@/lib/crypto/kdf"
import { bytes } from "@/lib/format"
import type { RevisionSummary } from "@/lib/vault-api"
import { describeVaultError, useVault } from "@/lib/vault-store"

import { PasswordInput } from "./password-input"
import {
  PassphraseMatchIndicator,
  PasswordStrength,
} from "./password-strength"

type PrefsDraft = {
  auto_lock_minutes: number
  clipboard_clear_seconds: number
}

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
    updatePreferences,
    rekeyVault,
    resetVault,
    restoreRevision,
    buildEncryptedBackupJson,
    importEncryptedBackup,
  } = useVault()

  const initialPrefs: PrefsDraft = {
    auto_lock_minutes: payload?.settings.auto_lock_minutes ?? 15,
    clipboard_clear_seconds: payload?.settings.clipboard_clear_seconds ?? 30,
  }
  const { form: prefsForm, formRef: prefsFormRef } = useFormState<PrefsDraft>(
    initialPrefs,
    PREFS_SPEC
  )
  const [prefsSaving, setPrefsSaving] = React.useState(false)

  // Keep preference draft synced when a revision restore or backup import
  // updates the decrypted payload externally.
  const syncedPrefsKey = payload
    ? `${meta?.version ?? 0}:${payload.settings.auto_lock_minutes}:${payload.settings.clipboard_clear_seconds}`
    : ""
  const [lastSyncedPrefsKey, setLastSyncedPrefsKey] =
    React.useState(syncedPrefsKey)
  if (syncedPrefsKey && syncedPrefsKey !== lastSyncedPrefsKey) {
    setLastSyncedPrefsKey(syncedPrefsKey)
    prefsForm.saveAs(initialPrefs)
  }

  const leaveGuard = useLeaveGuard(prefsForm.dirty)

  const [currentPass, setCurrentPass] = React.useState("")
  const [newPass, setNewPass] = React.useState("")
  const [confirmNewPass, setConfirmNewPass] = React.useState("")
  const [showNewPass, setShowNewPass] = React.useState(false)
  const [presetId, setPresetId] = React.useState<KdfPresetId>(() => {
    if (!meta) return DEFAULT_KDF_PRESET
    const matched = matchKdfPreset(meta.kdf_params)
    return matched === "custom" ? DEFAULT_KDF_PRESET : matched
  })
  const [rekeyError, setRekeyError] = React.useState<string | null>(null)
  const [rekeyFieldErrors, setRekeyFieldErrors] = React.useState<{
    current?: string
    next?: string
    confirm?: string
  }>({})
  const [rekeyBusy, setRekeyBusy] = React.useState(false)
  const curPassRef = React.useRef<HTMLInputElement>(null)
  const newPassRef = React.useRef<HTMLInputElement>(null)
  const confirmNewPassRef = React.useRef<HTMLInputElement>(null)

  // Sync KDF preset selector if vault metadata changes after restore/rekey.
  const syncedKdfKey = meta
    ? `${meta.kdf_params.memory_kib}:${meta.kdf_params.iterations}:${meta.kdf_params.parallelism}`
    : ""
  const [lastSyncedKdfKey, setLastSyncedKdfKey] = React.useState(syncedKdfKey)
  if (syncedKdfKey && syncedKdfKey !== lastSyncedKdfKey) {
    setLastSyncedKdfKey(syncedKdfKey)
    if (meta) {
      const matched = matchKdfPreset(meta.kdf_params)
      setPresetId(matched === "custom" ? DEFAULT_KDF_PRESET : matched)
    }
  }

  // Revision restore state: keep snapshot metadata through dialog exit transition.
  const [restoreOpen, setRestoreOpen] = React.useState(false)
  const [restoreTarget, setRestoreTarget] =
    React.useState<RevisionSummary | null>(null)

  // Import backup dialog state
  const [importOpen, setImportOpen] = React.useState(false)
  const [importJson, setImportJson] = React.useState("")
  const [importPass, setImportPass] = React.useState("")
  const [importBusy, setImportBusy] = React.useState(false)
  const [importError, setImportError] = React.useState<string | null>(null)

  const guardedImportOpenChange = React.useCallback(
    (next: boolean) => {
      if (!next && importBusy) return
      setImportOpen(next)
    },
    [importBusy]
  )
  const importCloseGuard = useCloseGuard({
    open: importOpen,
    onOpenChange: guardedImportOpenChange,
    dirty: Boolean(importJson.trim() || importPass),
  })

  // Option A: Unified Reset modal holding both current passphrase + RESET word.
  const [resetOpen, setResetOpen] = React.useState(false)
  const [resetPass, setResetPass] = React.useState("")
  const [resetWord, setResetWord] = React.useState("")
  const [resetBusy, setResetBusy] = React.useState(false)
  const [resetError, setResetError] = React.useState<string | null>(null)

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
      prefsForm.refuse({}, [describeVaultError(caught)])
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
      setCurrentPass("")
      setNewPass("")
      setConfirmNewPass("")
      toast.add({
        title: "Master passphrase rotated",
        description: `Re-encrypted vault in ${(durationMs / 1000).toFixed(2)}s with a fresh server gate seed.`,
        type: "success",
      })
    } catch (caught) {
      setRekeyError(describeVaultError(caught))
    } finally {
      setRekeyBusy(false)
    }
  }

  function handleDownloadBackup() {
    const raw = buildEncryptedBackupJson()
    if (!raw) return
    const blob = new Blob([raw], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `vault-backup-v${meta?.version ?? 1}.encrypted.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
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
        description: `Restored ${counts.credentials} credentials and ${counts.totps} TOTP keys.`,
        type: "success",
      })
      setImportJson("")
      setImportPass("")
      setImportOpen(false)
    } catch (caught) {
      setImportError(describeVaultError(caught))
    } finally {
      setImportBusy(false)
    }
  }

  async function handleConfirmReset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (resetBusy) return
    setResetError(null)
    if (!resetPass) {
      setResetError("Enter your current master passphrase.")
      return
    }
    if (resetWord !== "RESET") {
      setResetError("Type RESET in all caps to confirm permanent deletion.")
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
      setResetError(describeVaultError(caught))
    } finally {
      setResetBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Settings"
        actions={
          <Button variant="outline" onClick={() => lockVault("manual")}>
            <LockIcon data-icon="inline-start" aria-hidden />
            Lock vault
          </Button>
        }
      />

      <FormGrid
        left={
          <>
            <form
              ref={prefsFormRef}
              onSubmit={handleSavePreferences}
              noValidate
            >
              <FormCard title="Session and clipboard">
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
                        onValueChange={(val) => onChange(val ?? 0)}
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
                        onValueChange={(val) => onChange(val ?? 0)}
                      />
                    )}
                  </FormField>
                </FieldRow>
              </FormCard>

              <FormBar form={prefsForm}>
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
              </FormBar>
            </form>

            <Card>
              <CardHeader>
                <CardTitle as="h2">Encrypted backups and revisions</CardTitle>
                <CardDescription>
                  Backups remain end-to-end encrypted with AES-256-GCM. The
                  server also retains previous encrypted snapshots on each save.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" onClick={handleDownloadBackup}>
                      <DownloadIcon data-icon="inline-start" aria-hidden />
                      Export encrypted backup
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => setImportOpen(true)}
                    >
                      <UploadIcon data-icon="inline-start" aria-hidden />
                      Import backup
                    </Button>
                  </div>

                  {meta.revisions.length === 0 ? (
                    <EmptyState
                      icon={HistoryIcon}
                      titleAs="h3"
                      title="No archived revisions yet"
                      description="Previous encrypted snapshots appear here automatically after you update the vault."
                    />
                  ) : (
                    <div className="grid gap-2 border-t border-border pt-3">
                      <span className="text-xs font-medium text-muted-foreground">
                        Archived snapshots
                      </span>
                      <CappedList
                        items={meta.revisions}
                        cap={5}
                        noun="revisions"
                        variant="plain"
                        density="compact"
                        className="divide-y divide-border"
                        getKey={(rev) => rev.id}
                        renderItem={(rev) => (
                          <Item variant="row">
                            <ItemContent>
                              <ItemTitle>v{rev.version}</ItemTitle>
                              <ItemDescription>
                                <Time iso={rev.created_at} mode="stamp" /> ·{" "}
                                {bytes(rev.blob_bytes)}
                              </ItemDescription>
                            </ItemContent>
                            <ItemActions>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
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
              </CardContent>
            </Card>
          </>
        }
        right={
          <>
            <FormCard title="Master passphrase and KDF">
              <DefinitionList>
                <Definition label="Active KDF" mono>
                  {formatKdfSummary(meta.kdf_params)}
                </Definition>
              </DefinitionList>

              <form onSubmit={handleRekey} noValidate className="grid gap-4">
                {rekeyError ? (
                  <Alert variant="destructive">
                    <AlertTriangleIcon aria-hidden />
                    <AlertTitle>Passphrase rotation failed</AlertTitle>
                    <AlertDescription>{rekeyError}</AlertDescription>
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
                  <PasswordStrength passphrase={newPass} />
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
                    disabled={!currentPass || !newPass || !confirmNewPass}
                  >
                    Rotate passphrase
                  </ActionButton>
                </div>
              </form>
            </FormCard>

            {/* Option A: Clean Danger Zone card launching unified Reset modal */}
            <Card>
              <CardHeader>
                <CardTitle as="h2">Danger zone</CardTitle>
                <CardDescription>
                  Permanently wipe the encrypted vault and all server revisions.
                  The server gate requires a fresh proof derived from your
                  current passphrase before allowing a reset.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => setResetOpen(true)}
                  >
                    <Trash2Icon data-icon="inline-start" aria-hidden />
                    Reset vault...
                  </Button>
                </div>
              </CardContent>
            </Card>
          </>
        }
      />

      <LeaveGuardDialog
        guard={leaveGuard}
        changes={prefsForm.changes.map((c) => c.label)}
      />

      <ConfirmDialog
        open={restoreOpen}
        onOpenChange={(next) => {
          setRestoreOpen(next)
        }}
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
          await restoreRevision(restoreTarget.id)
          toast.add({
            title: `Restored version v${targetVer}`,
            type: "success",
          })
        }}
      />

      {/* Option A: Unified Reset modal holding both current passphrase + RESET word */}
      <Dialog
        open={resetOpen}
        onOpenChange={resetCloseGuard.onOpenChange}
        onOpenChangeComplete={(isOpen) => {
          if (!isOpen) {
            setResetPass("")
            setResetWord("")
            setResetError(null)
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
                <Alert variant="destructive">
                  <AlertTriangleIcon aria-hidden />
                  <AlertTitle>This action cannot be undone</AlertTitle>
                  <AlertDescription>
                    Deletes the encrypted vault blob and every archived server
                    revision. Export an encrypted backup first if you want a
                    copy.
                  </AlertDescription>
                </Alert>

                <DialogError message={resetError} />

                <Field>
                  <FieldLabel htmlFor={`${id}-reset-pass`}>
                    Current master passphrase
                  </FieldLabel>
                  <PasswordInput
                    id={`${id}-reset-pass`}
                    autoComplete="current-password"
                    busy={resetBusy}
                    invalid={Boolean(resetError)}
                    value={resetPass}
                    onChange={(next) => {
                      setResetPass(next)
                      setResetError(null)
                    }}
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor={`${id}-reset-word`}>
                    Type RESET to confirm
                  </FieldLabel>
                  <Input
                    id={`${id}-reset-word`}
                    disabled={resetBusy}
                    autoComplete="off"
                    spellCheck={false}
                    translate="no"
                    value={resetWord}
                    onChange={(e) => {
                      setResetWord(e.target.value)
                      setResetError(null)
                    }}
                  />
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
                disabled={!resetPass || resetWord !== "RESET"}
              >
                Reset vault
              </ActionButton>
            </DialogFooter>
          </form>
          <LeaveGuardDialog guard={resetCloseGuard} />
        </DialogContent>
      </Dialog>

      {/* Option A: Parsed backup metadata preview + Disclosure for raw JSON */}
      <Dialog
        open={importOpen}
        onOpenChange={importCloseGuard.onOpenChange}
        onOpenChangeComplete={(isOpen) => {
          if (!isOpen) {
            setImportJson("")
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
                      void file
                        .text()
                        .then((text) => {
                          setImportJson(text)
                          setImportError(null)
                        })
                        .catch(() => {
                          setImportError(
                            "Could not read the selected backup file."
                          )
                        })
                        .finally(() => {
                          inputEl.value = ""
                        })
                    }}
                  />
                </Field>

                {parsedBackup ? (
                  <Card size="sm">
                    <CardHeader>
                      <CardTitle as="h3">Backup file ready</CardTitle>
                      <CardAction>
                        <StatusBadge look={BACKUP_STATUS.verified} />
                      </CardAction>
                    </CardHeader>
                    <CardContent>
                      <DefinitionList columns={2}>
                        <Definition label="Version" mono>
                          {parsedBackup.version !== null
                            ? `v${parsedBackup.version}`
                            : "—"}
                        </Definition>
                        <Definition label="Exported">
                          {parsedBackup.exportedAt ? (
                            <Time iso={parsedBackup.exportedAt} mode="day" />
                          ) : (
                            "—"
                          )}
                        </Definition>
                        <Definition label="KDF" mono span>
                          {parsedBackup.kdfSummary}
                        </Definition>
                      </DefinitionList>
                    </CardContent>
                  </Card>
                ) : null}

                <Disclosure
                  key={parsedBackup ? "parsed" : "raw"}
                  summary="View or paste raw JSON"
                  defaultOpen={!parsedBackup}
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
