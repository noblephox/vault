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
import { ConfirmDialog } from "@/components/kit/confirm-dialog"
import { Definition, DefinitionList } from "@/components/kit/definition"
import { DialogError } from "@/components/kit/form-errors"
import { FormCard, FormGrid } from "@/components/kit/form-layout"
import { Meter } from "@/components/kit/meter"
import { NumberField } from "@/components/kit/number-field"
import { PageHeader } from "@/components/kit/page-header"
import { SelectField } from "@/components/kit/select-field"
import { EmptyState } from "@/components/kit/states"
import { StatusBadge } from "@/components/kit/status-badge"
import { Time } from "@/components/kit/time"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Card,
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
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { describeError } from "@/lib/api"
import {
  DEFAULT_KDF_PRESET,
  KDF_PRESETS,
  type KdfPresetId,
  formatKdfSummary,
  getKdfPreset,
  matchKdfPreset,
} from "@/lib/crypto/kdf"
import { assessPassphraseStrength } from "@/lib/crypto/password"
import type { RevisionSummary } from "@/lib/vault-api"
import { useVault } from "@/lib/vault-store"

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KiB`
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

  const [autoLockMin, setAutoLockMin] = React.useState(
    payload?.settings.auto_lock_minutes ?? 15
  )
  const [clipClearSec, setClipClearSec] = React.useState(
    payload?.settings.clipboard_clear_seconds ?? 30
  )

  const [currentPass, setCurrentPass] = React.useState("")
  const [newPass, setNewPass] = React.useState("")
  const [confirmNewPass, setConfirmNewPass] = React.useState("")
  const [presetId, setPresetId] = React.useState<KdfPresetId>(() => {
    if (!meta) return DEFAULT_KDF_PRESET
    const matched = matchKdfPreset(meta.kdf_params)
    return matched === "custom" ? DEFAULT_KDF_PRESET : matched
  })
  const [rekeyError, setRekeyError] = React.useState<string | null>(null)
  const [rekeyBusy, setRekeyBusy] = React.useState(false)

  const [resetPass, setResetPass] = React.useState("")
  const [resetConfirmOpen, setResetConfirmOpen] = React.useState(false)
  const [resetInlineError, setResetInlineError] = React.useState<string | null>(
    null
  )

  const [restoreTarget, setRestoreTarget] =
    React.useState<RevisionSummary | null>(null)

  const [importOpen, setImportOpen] = React.useState(false)
  const [importJson, setImportJson] = React.useState("")
  const [importPass, setImportPass] = React.useState("")
  const [importBusy, setImportBusy] = React.useState(false)
  const [importError, setImportError] = React.useState<string | null>(null)

  if (!payload || !meta) return null

  const strength = assessPassphraseStrength(newPass)
  const selectedPreset = getKdfPreset(presetId)

  const prefsDirty =
    autoLockMin !== payload.settings.auto_lock_minutes ||
    clipClearSec !== payload.settings.clipboard_clear_seconds

  async function handleSavePreferences() {
    try {
      await updatePreferences({
        auto_lock_minutes: autoLockMin,
        clipboard_clear_seconds: clipClearSec,
      })
      toast.add({
        title: "Preferences saved",
        description: "Encrypted inside your vault.",
        type: "success",
      })
    } catch (caught) {
      toast.add({
        title: "Failed to save preferences",
        description: describeError(caught),
        type: "error",
      })
    }
  }

  async function handleRekey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setRekeyError(null)
    if (!currentPass) {
      setRekeyError("Enter your current master passphrase.")
      return
    }
    if (newPass.length < 10) {
      setRekeyError("New passphrase must be at least 10 characters.")
      return
    }
    if (newPass !== confirmNewPass) {
      setRekeyError("New passphrase confirmation does not match.")
      return
    }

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
      setRekeyError(describeError(caught))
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
      setImportOpen(false)
    } catch (caught) {
      setImportError(describeError(caught))
    } finally {
      setImportBusy(false)
    }
  }

  function handleOpenResetConfirm() {
    setResetInlineError(null)
    if (!resetPass) {
      setResetInlineError(
        "Enter the current master passphrase before resetting the vault."
      )
      return
    }
    setResetConfirmOpen(true)
  }

  return (
    <>
      <PageHeader
        title="Settings"
        actions={
          <Button variant="outline" onClick={lockVault}>
            <LockIcon aria-hidden />
            Lock vault
          </Button>
        }
      />

      <FormGrid
        left={
          <>
            <FormCard title="Session and clipboard">
              <Field>
                <FieldLabel htmlFor={`${id}-autolock`}>
                  Auto-lock idle timeout (minutes)
                </FieldLabel>
                <NumberField
                  id={`${id}-autolock`}
                  min={0}
                  max={240}
                  step={5}
                  value={autoLockMin}
                  onValueChange={(val) => {
                    if (typeof val === "number") setAutoLockMin(val)
                  }}
                />
                <FieldDescription>
                  Set to 0 to disable automatic idle locking.
                </FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor={`${id}-clip`}>
                  Clipboard auto-clear (seconds)
                </FieldLabel>
                <NumberField
                  id={`${id}-clip`}
                  min={0}
                  max={300}
                  step={5}
                  value={clipClearSec}
                  onValueChange={(val) => {
                    if (typeof val === "number") setClipClearSec(val)
                  }}
                />
                <FieldDescription>
                  Clears copied passwords and TOTP codes automatically (0 to
                  disable).
                </FieldDescription>
              </Field>

              <div className="flex justify-end">
                <ActionButton
                  disabled={!prefsDirty}
                  onAction={handleSavePreferences}
                >
                  Save preferences
                </ActionButton>
              </div>
            </FormCard>

            <Card>
              <CardHeader>
                <CardTitle>Encrypted backups and revisions</CardTitle>
                <CardDescription>
                  Backups remain end-to-end encrypted with AES-256-GCM. The
                  server also retains previous encrypted versions on each save.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" onClick={handleDownloadBackup}>
                      <DownloadIcon aria-hidden />
                      Export encrypted backup
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => setImportOpen(true)}
                    >
                      <UploadIcon aria-hidden />
                      Import backup
                    </Button>
                  </div>

                  {meta.revisions.length === 0 ? (
                    <EmptyState
                      icon={HistoryIcon}
                      title="No archived revisions yet"
                      description="Previous encrypted snapshots appear here automatically after you update the vault."
                    />
                  ) : (
                    <div className="surface divide-y divide-border overflow-clip">
                      {meta.revisions.slice(0, 8).map((rev) => (
                        <Item key={rev.id} variant="row">
                          <ItemContent>
                            <ItemTitle>Version v{rev.version}</ItemTitle>
                            <ItemDescription>
                              <Time iso={rev.created_at} mode="stamp" /> ·{" "}
                              {formatBytes(rev.blob_bytes)}
                            </ItemDescription>
                          </ItemContent>
                          <ItemActions>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setRestoreTarget(rev)}
                            >
                              <RotateCcwIcon aria-hidden />
                              Restore
                            </Button>
                          </ItemActions>
                        </Item>
                      ))}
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
              <DefinitionList columns={2}>
                <Definition label="Active KDF" span>
                  <span className="font-mono text-xs" translate="no">
                    {formatKdfSummary(meta.kdf_params)}
                  </span>
                </Definition>
                <Definition label="Vault version">v{meta.version}</Definition>
                <Definition label="Encrypted size">
                  {formatBytes(meta.blob_bytes)}
                </Definition>
              </DefinitionList>

              <form
                onSubmit={handleRekey}
                noValidate
                className="flex flex-col gap-4"
              >
                {rekeyError ? (
                  <Alert variant="destructive">
                    <AlertTriangleIcon aria-hidden />
                    <AlertTitle>Passphrase rotation failed</AlertTitle>
                    <AlertDescription>{rekeyError}</AlertDescription>
                  </Alert>
                ) : null}

                <Field>
                  <FieldLabel htmlFor={`${id}-cur-pass`}>
                    Current passphrase
                  </FieldLabel>
                  <Input
                    id={`${id}-cur-pass`}
                    type="password"
                    autoComplete="current-password"
                    disabled={rekeyBusy}
                    value={currentPass}
                    onChange={(e) => {
                      setCurrentPass(e.target.value)
                      setRekeyError(null)
                    }}
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor={`${id}-new-pass`}>
                    New passphrase
                  </FieldLabel>
                  <div className="flex flex-col gap-1.5">
                    <Input
                      id={`${id}-new-pass`}
                      type="password"
                      autoComplete="new-password"
                      disabled={rekeyBusy}
                      value={newPass}
                      onChange={(e) => {
                        setNewPass(e.target.value)
                        setRekeyError(null)
                      }}
                    />
                    {newPass ? (
                      <div className="flex flex-col gap-1 pt-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <StatusBadge
                            look={{
                              tone: strength.tone,
                              label: strength.label,
                            }}
                          />
                          <span className="text-xs text-muted-foreground tabular-nums">
                            ~{strength.entropyBits} bits
                          </span>
                        </div>
                        <Meter
                          label="New passphrase strength"
                          value={strength.score}
                          max={4}
                          variant="inline"
                          hideLabel
                          format={() => `${strength.score}/4`}
                        />
                      </div>
                    ) : null}
                  </div>
                </Field>

                <Field>
                  <FieldLabel htmlFor={`${id}-confirm-new`}>
                    Confirm new passphrase
                  </FieldLabel>
                  <Input
                    id={`${id}-confirm-new`}
                    type="password"
                    autoComplete="new-password"
                    disabled={rekeyBusy}
                    value={confirmNewPass}
                    onChange={(e) => {
                      setConfirmNewPass(e.target.value)
                      setRekeyError(null)
                    }}
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor={`${id}-rekey-kdf`}>
                    Target KDF hardness
                  </FieldLabel>
                  <SelectField
                    id={`${id}-rekey-kdf`}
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
                  <Button type="submit" disabled={rekeyBusy}>
                    {rekeyBusy ? (
                      <>
                        <Spinner data-slot="spinner" aria-hidden />
                        Re-encrypting vault...
                      </>
                    ) : (
                      <>
                        <KeyRoundIcon aria-hidden />
                        Rotate passphrase
                      </>
                    )}
                  </Button>
                </div>
              </form>
            </FormCard>

            <Card>
              <CardHeader>
                <CardTitle>Danger zone</CardTitle>
                <CardDescription>
                  Permanently wipe the encrypted vault and all server revisions.
                  The server gate requires a fresh proof derived from the
                  current passphrase before allowing a reset.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-4">
                  <Field>
                    <FieldLabel htmlFor={`${id}-reset-pass`}>
                      Verify current passphrase
                    </FieldLabel>
                    <Input
                      id={`${id}-reset-pass`}
                      type="password"
                      autoComplete="current-password"
                      value={resetPass}
                      onChange={(e) => {
                        setResetPass(e.target.value)
                        setResetInlineError(null)
                      }}
                    />
                    {resetInlineError ? (
                      <FieldError>{resetInlineError}</FieldError>
                    ) : null}
                  </Field>

                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="destructive"
                      onClick={handleOpenResetConfirm}
                    >
                      <Trash2Icon aria-hidden />
                      Reset vault
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          </>
        }
      />

      <ConfirmDialog
        open={restoreTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRestoreTarget(null)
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
          setRestoreTarget(null)
          toast.add({
            title: `Restored version v${targetVer}`,
            type: "success",
          })
        }}
      />

      <ConfirmDialog
        open={resetConfirmOpen}
        onOpenChange={setResetConfirmOpen}
        title="Permanently reset vault?"
        description="This verifies your passphrase against the server gate and permanently deletes the encrypted vault and all backup revisions."
        action="Reset vault"
        destructive
        onConfirm={async () => {
          await resetVault(resetPass)
          setResetPass("")
          setResetConfirmOpen(false)
          toast.add({
            title: "Vault reset",
            description: "You can now initialize a new encrypted vault.",
            type: "info",
          })
        }}
      />

      <Dialog
        open={importOpen}
        onOpenChange={setImportOpen}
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
              <div className="flex flex-col gap-4">
                {importError ? <DialogError>{importError}</DialogError> : null}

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
                      const file = e.target.files?.[0]
                      if (!file) return
                      void file.text().then((text) => {
                        setImportJson(text)
                        setImportError(null)
                      })
                    }}
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor={`${id}-import-json`}>
                    Encrypted backup JSON
                  </FieldLabel>
                  <Textarea
                    id={`${id}-import-json`}
                    rows={5}
                    className="font-mono text-xs"
                    disabled={importBusy}
                    value={importJson}
                    onChange={(e) => {
                      setImportJson(e.target.value)
                      setImportError(null)
                    }}
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor={`${id}-import-pass`}>
                    Backup passphrase
                  </FieldLabel>
                  <Input
                    id={`${id}-import-pass`}
                    type="password"
                    autoComplete="off"
                    disabled={importBusy}
                    value={importPass}
                    onChange={(e) => {
                      setImportPass(e.target.value)
                      setImportError(null)
                    }}
                  />
                </Field>
              </div>
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={importBusy}
                onClick={() => setImportOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={importBusy}>
                {importBusy ? (
                  <>
                    <Spinner data-slot="spinner" aria-hidden />
                    Decrypting backup...
                  </>
                ) : (
                  "Decrypt and restore"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
