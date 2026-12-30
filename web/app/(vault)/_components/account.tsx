"use client"

import * as React from "react"
import { LogOutIcon } from "lucide-react"

import { ActionButton } from "@/components/kit/action-button"
import { ConfirmDialog } from "@/components/kit/confirm-dialog"
import { OperatorBadge } from "@/components/kit/operator"
import { toast } from "@/components/ui/toast"
import { describeError } from "@/lib/api"
import {
  DEFAULT_LOGIN_URL,
  type SignOut,
  safeLoginUrl,
  submitLogout,
} from "@/lib/auth"
import { useVault } from "@/lib/vault-store"

/** Who the proxy in front of Vault let in. Not to be confused with the passphrase. */
export type Account = {
  name: string
  /** How they signed in, for people ("SSO"). */
  method?: string
  /** Null when there is no session to end, as with a client certificate. */
  signOut: SignOut | null
}

/**
 * Ends the proxy's session. The vault locks as well, in every tab, but only once
 * the proxy has answered: a sign-out that failed leaves everything as it was.
 */
function useSignOut(signOut: SignOut | null) {
  const { lockVault } = useVault()
  if (!signOut) return undefined
  return async () => {
    await submitLogout(signOut.logoutEndpoint, {
      allowCrossOrigin: signOut.allowCrossOrigin,
    })
    lockVault("manual")
    if (signOut.afterLogout === "reload") window.location.reload()
    else
      window.location.replace(safeLoginUrl(signOut.loginUrl, DEFAULT_LOGIN_URL))
  }
}

/** At the foot of the side menu. */
export function AccountBadge({ account }: { account: Account }) {
  const { name, method, signOut } = account
  return (
    <OperatorBadge
      name={name}
      detail={method}
      onLogout={useSignOut(signOut)}
      logoutScope={signOut?.scope}
      logoutProduct="Vault"
      confirmLogout={signOut?.confirmLogout}
    />
  )
}

/** Under the lock screen, where there is no side menu. */
export function AccountLine({ account }: { account: Account }) {
  const { name, signOut } = account
  const leave = useSignOut(signOut)
  const [asking, setAsking] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  if (!signOut || !leave) return null

  const label = signOut.scope ? "Sign out everywhere" : "Sign out"
  const leaveNow = async () => {
    setBusy(true)
    try {
      await leave()
    } catch (caught) {
      toast.add({
        title: "Could not sign out",
        description: describeError(caught),
        type: "error",
      })
      setBusy(false)
    }
  }
  return (
    <div className="flex min-w-0 items-center justify-center gap-2 text-sm text-muted-foreground">
      <span className="min-w-0 truncate">Signed in as {name}</span>
      <ActionButton
        type="button"
        variant="ghost"
        busy={busy}
        icon={<LogOutIcon />}
        onClick={() =>
          signOut.confirmLogout ? setAsking(true) : void leaveNow()
        }
      >
        {label}
      </ActionButton>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        destructive={Boolean(signOut.scope)}
        title={`Sign out of ${signOut.scope ?? "Vault"}?`}
        description={
          signOut.scope
            ? `This ends your active session across every panel under ${signOut.scope}.`
            : "You will need to sign in again to open Vault."
        }
        action={label}
        onConfirm={leave}
      />
    </div>
  )
}
