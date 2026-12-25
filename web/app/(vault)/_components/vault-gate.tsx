"use client"

import * as React from "react"
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  InfoIcon,
  KeyRoundIcon,
  LockIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
} from "lucide-react"

import { ActionButton } from "@/components/kit/action-button"
import { GateShell } from "@/components/kit/gate-shell"
import { SelectField } from "@/components/kit/select-field"
import { ErrorState, LoadingState } from "@/components/kit/states"
import { StatusBadge, defineStatuses } from "@/components/kit/status-badge"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { kitConfig } from "@/kit.config"
import { ApiError } from "@/lib/api"
import {
  DEFAULT_KDF_PRESET,
  KDF_PRESETS,
  type KdfPresetId,
  formatKdfSummary,
  getKdfPreset,
} from "@/lib/crypto/kdf"
import { bytes } from "@/lib/format"
import { cn } from "@/lib/utils"
import {
  type LockedReason,
  VaultClientError,
  describeVaultError,
  useVault,
} from "@/lib/vault-store"

import { PasswordInput } from "./password-input"
import {
  PassphraseMatchIndicator,
  PasswordStrength,
} from "./password-strength"

const VAULT_META_STATUS = defineStatuses({
  sealed: { tone: "neutral", label: "Sealed", icon: LockIcon },
})

function isCredentialError(caught: unknown): boolean {
  if (caught instanceof ApiError) {
    return caught.status === 401
  }
  if (caught instanceof VaultClientError) {
    return /decrypt|passphrase/i.test(caught.message)
  }
  if (
    caught instanceof DOMException &&
    (caught.name === "OperationError" || caught.name === "DataError")
  ) {
    return true
  }
  return false
}

export function VaultGate() {
  const {
    status,
    statusLoading,
    statusError,
    refreshStatus,
    lockedReason,
    lastAutoLockMinutes,
    clearLockedReason,
    initializeVault,
    unlockVault,
  } = useVault()

  return (
    <GateShell
      product={kitConfig.productName}
      subtitle="Zero-knowledge encrypted credentials and TOTP vault"
      logo={kitConfig.logo}
      icon={kitConfig.icon}
    >
      {statusError && !status ? (
        <Card>
          <CardContent>
            <ErrorState
              title="Vault backend unreachable"
              message={statusError}
              retrying={statusLoading}
              onRetry={() => refreshStatus()}
            />
          </CardContent>
        </Card>
      ) : statusLoading && !status ? (
        <Card>
          <CardContent>
            <LoadingState label="Connecting to vault server..." />
          </CardContent>
        </Card>
      ) : status && !status.initialized ? (
        <InitVaultForm onInit={initializeVault} onRefresh={refreshStatus} />
      ) : status && status.initialized ? (
        <UnlockVaultForm
          version={status.version}
          blobBytes={status.blob_bytes}
          kdfSummary={formatKdfSummary(status.kdf_params)}
          lockedReason={lockedReason}
          lastAutoLockMinutes={lastAutoLockMinutes}
          onDismissLockedReason={clearLockedReason}
          statusLoading={statusLoading}
          statusError={statusError}
          onUnlock={unlockVault}
          onRefresh={() => void refreshStatus()}
        />
      ) : (
        <Card>
          <CardContent>
            <ErrorState
              title="Vault status unavailable"
              message="Could not determine vault initialization state."
              retrying={statusLoading}
              onRetry={() => refreshStatus()}
            />
          </CardContent>
        </Card>
      )}
    </GateShell>
  )
}

function InitVaultForm({
  onInit,
  onRefresh,
}: {
  onInit: (
    passphrase: string,
    params: ReturnType<typeof getKdfPreset>["params"]
  ) => Promise<{ durationMs: number }>
  onRefresh: () => Promise<void>
}) {
  const id = React.useId()
  const [passphrase, setPassphrase] = React.useState("")
  const [confirm, setConfirm] = React.useState("")
  const [showPass, setShowPass] = React.useState(false)
  const [presetId, setPresetId] = React.useState<KdfPresetId>(DEFAULT_KDF_PRESET)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [passError, setPassError] = React.useState<string | null>(null)
  const [confirmError, setConfirmError] = React.useState<string | null>(null)

  const passInputRef = React.useRef<HTMLInputElement>(null)
  const confirmInputRef = React.useRef<HTMLInputElement>(null)
  const mountedRef = React.useRef(true)
  const preset = getKdfPreset(presetId)

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError(null)
    setPassError(null)
    setConfirmError(null)

    if (passphrase.length < 10) {
      setPassError("Use at least 10 characters for your master passphrase.")
      passInputRef.current?.focus()
      return
    }
    if (passphrase !== confirm) {
      setConfirmError("Passphrase confirmation does not match.")
      confirmInputRef.current?.focus()
      return
    }

    setShowPass(false)
    setBusy(true)
    try {
      await onInit(passphrase, preset.params)
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        await onRefresh()
        if (mountedRef.current) {
          setError(describeVaultError(caught))
        }
        return
      }
      if (mountedRef.current) {
        setError(describeVaultError(caught))
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false)
      }
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Initialize vault</CardTitle>
      </CardHeader>
      <CardContent>
        <form method="dialog" onSubmit={handleSubmit} noValidate className="grid gap-4">
          {error ? (
            <Alert variant="destructive">
              <AlertCircleIcon aria-hidden />
              <AlertTitle>Initialization failed</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <FieldGroup>
            <Field data-invalid={passError ? "true" : undefined}>
              <FieldLabel htmlFor={`${id}-pass`}>Master passphrase</FieldLabel>
              <PasswordInput
                id={`${id}-pass`}
                inputRef={passInputRef}
                autoComplete="new-password"
                autoFocus
                busy={busy}
                invalid={Boolean(passError)}
                revealed={showPass}
                onRevealedChange={setShowPass}
                value={passphrase}
                onChange={(next) => {
                  setPassphrase(next)
                  setPassError(null)
                  setError(null)
                }}
              />
              {passError ? <FieldError>{passError}</FieldError> : null}
              <PasswordStrength
                passphrase={passphrase}
                hideDescription={Boolean(passError)}
              />
            </Field>

            <Field data-invalid={confirmError ? "true" : undefined}>
              <FieldLabel htmlFor={`${id}-confirm`}>
                Confirm passphrase
              </FieldLabel>
              <PasswordInput
                id={`${id}-confirm`}
                inputRef={confirmInputRef}
                autoComplete="new-password"
                busy={busy}
                invalid={Boolean(confirmError)}
                revealed={showPass}
                onRevealedChange={setShowPass}
                showLabel="Show confirmation passphrase"
                hideLabel="Hide confirmation passphrase"
                value={confirm}
                onChange={(next) => {
                  setConfirm(next)
                  setConfirmError(null)
                  setError(null)
                }}
              />
              {confirmError ? <FieldError>{confirmError}</FieldError> : null}
              <PassphraseMatchIndicator
                passphrase={passphrase}
                confirm={confirm}
              />
            </Field>

            <Field>
              <FieldLabel id={`${id}-kdf-label`}>
                Key derivation hardness
              </FieldLabel>
              <SelectField
                id={`${id}-kdf`}
                labelledBy={`${id}-kdf-label`}
                value={presetId}
                disabled={busy}
                options={KDF_PRESETS.map((item) => ({
                  value: item.id,
                  label: item.label,
                }))}
                onValueChange={(next) => {
                  if (next) setPresetId(next as KdfPresetId)
                }}
              />
              <FieldDescription>{preset.summary}</FieldDescription>
            </Field>
          </FieldGroup>

          <ActionButton
            type="submit"
            busy={busy}
            icon={<ShieldCheckIcon />}
            className="w-full max-sm:h-10 pointer-coarse:h-10"
          >
            Create encrypted vault
          </ActionButton>
        </form>
      </CardContent>
    </Card>
  )
}

function UnlockVaultForm({
  version,
  blobBytes,
  kdfSummary,
  lockedReason,
  lastAutoLockMinutes,
  onDismissLockedReason,
  statusLoading,
  statusError,
  onUnlock,
  onRefresh,
}: {
  version: number
  blobBytes: number
  kdfSummary: string
  lockedReason: LockedReason
  lastAutoLockMinutes: number
  onDismissLockedReason: () => void
  statusLoading: boolean
  statusError: string | null
  onUnlock: (passphrase: string) => Promise<{ durationMs: number }>
  onRefresh: () => void
}) {
  const id = React.useId()
  const [passphrase, setPassphrase] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [credentialError, setCredentialError] = React.useState(false)
  const [fieldError, setFieldError] = React.useState<string | null>(null)
  const [cooldownUntil, setCooldownUntil] = React.useState<number | null>(null)
  const [cooldownSec, setCooldownSec] = React.useState(0)

  const passInputRef = React.useRef<HTMLInputElement>(null)
  const mountedRef = React.useRef(true)

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  React.useEffect(() => {
    if (cooldownUntil === null) return
    const sync = () => {
      const remaining = Math.max(
        0,
        Math.ceil((cooldownUntil - Date.now()) / 1000)
      )
      setCooldownSec(remaining)
      if (remaining === 0) {
        setCooldownUntil(null)
        setError(null)
        setCredentialError(false)
      }
    }
    sync()
    const timer = window.setInterval(sync, 250)
    return () => window.clearInterval(timer)
  }, [cooldownUntil])

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || cooldownSec > 0) return
    setError(null)
    setCredentialError(false)
    setFieldError(null)
    if (lockedReason) onDismissLockedReason()

    if (!passphrase) {
      setFieldError("Enter your master passphrase to unlock the vault.")
      passInputRef.current?.focus()
      return
    }

    setBusy(true)
    try {
      await onUnlock(passphrase)
      if (mountedRef.current) {
        setPassphrase("")
      }
    } catch (caught) {
      if (!mountedRef.current) return
      if (caught instanceof ApiError && caught.status === 429) {
        const retry = caught.retryAfterSeconds ?? 0
        if (retry > 0) {
          setCooldownUntil(Date.now() + retry * 1000)
          setCooldownSec(retry)
        }
      }
      setCredentialError(isCredentialError(caught))
      setError(describeVaultError(caught))
      requestAnimationFrame(() => passInputRef.current?.focus())
    } finally {
      if (mountedRef.current) {
        setBusy(false)
      }
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Unlock vault</CardTitle>
        <CardAction>
          <div className="flex items-center gap-1.5">
            <StatusBadge
              look={VAULT_META_STATUS.sealed}
              title={`Sealed · v${version} · ${bytes(blobBytes)}`}
              className="tabular-nums"
            >
              v{version} · {bytes(blobBytes)}
            </StatusBadge>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="text-muted-foreground hover:text-foreground"
                    aria-label="Refresh vault status"
                    disabled={busy || statusLoading}
                    onClick={onRefresh}
                  >
                    <RefreshCwIcon
                      className={cn(statusLoading && "animate-spin")}
                      aria-hidden
                    />
                  </Button>
                }
              />
              <TooltipContent>Refresh vault status</TooltipContent>
            </Tooltip>
          </div>
        </CardAction>
      </CardHeader>
      <CardContent>
        <form method="dialog" onSubmit={handleSubmit} noValidate className="grid gap-4">
          {lockedReason === "idle" && !error && cooldownSec === 0 ? (
            <Alert variant="info">
              <InfoIcon aria-hidden />
              <AlertTitle>Locked after inactivity</AlertTitle>
              <AlertDescription>
                Your vault locked automatically after {lastAutoLockMinutes}{" "}
                {lastAutoLockMinutes === 1 ? "minute" : "minutes"} idle.
              </AlertDescription>
            </Alert>
          ) : null}

          {cooldownSec > 0 ? (
            <Alert variant="warn">
              <AlertTriangleIcon aria-hidden />
              <AlertTitle>Too many attempts</AlertTitle>
              <AlertDescription className="tabular-nums">
                Try again in {cooldownSec}s. You can re-type your passphrase
                while waiting.
              </AlertDescription>
            </Alert>
          ) : error ? (
            <Alert variant="destructive">
              <AlertCircleIcon aria-hidden />
              <AlertTitle>Unlock failed</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : statusError ? (
            <Alert variant="warn">
              <AlertTriangleIcon aria-hidden />
              <AlertTitle>Status refresh failed</AlertTitle>
              <AlertDescription>{statusError}</AlertDescription>
            </Alert>
          ) : null}

          <Field data-invalid={fieldError ? "true" : undefined}>
            <FieldLabel htmlFor={`${id}-pass`}>Master passphrase</FieldLabel>
            <PasswordInput
              id={`${id}-pass`}
              inputRef={passInputRef}
              autoComplete="current-password"
              autoFocus
              busy={busy}
              invalid={Boolean(
                fieldError || (credentialError && cooldownSec === 0)
              )}
              value={passphrase}
              onChange={(next) => {
                setPassphrase(next)
                setFieldError(null)
                if (cooldownSec === 0) {
                  setError(null)
                  setCredentialError(false)
                }
              }}
            />
            {fieldError ? (
              <FieldError>{fieldError}</FieldError>
            ) : (
              <FieldDescription>
                <span className="font-mono text-xs" translate="no">
                  {kdfSummary}
                </span>
              </FieldDescription>
            )}
          </Field>

          <ActionButton
            type="submit"
            busy={busy}
            disabled={cooldownSec > 0}
            icon={cooldownSec > 0 ? <LockIcon /> : <KeyRoundIcon />}
            className="w-full tabular-nums max-sm:h-10 pointer-coarse:h-10"
          >
            {cooldownSec > 0 ? `Retry in ${cooldownSec}s` : "Unlock vault"}
          </ActionButton>
        </form>
      </CardContent>
    </Card>
  )
}
