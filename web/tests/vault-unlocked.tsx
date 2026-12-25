import * as React from "react"
import { act, render } from "@testing-library/react"

import {
  type VaultContextValue,
  VaultProvider,
  useVault,
} from "@/lib/vault-store"

import type { fakeServer } from "./vault-fake-server"

/**
 * `children` behind the lock of an unlocked vault, on a `fakeServer`. `vault()`
 * is the store as it is now. Locked, it draws `gate`.
 */
export async function unlocked(
  server: ReturnType<typeof fakeServer>,
  children: React.ReactNode,
  gate: React.ReactNode = <p>locked</p>
) {
  const held: { vault: VaultContextValue | null } = { vault: null }
  function Behind({ children: page }: { children: React.ReactNode }) {
    const vault = useVault()
    React.useLayoutEffect(() => {
      held.vault = vault
    })
    return vault.unlocked ? <>{page}</> : <>{gate}</>
  }
  const initial = server.status()
  const view = (page: React.ReactNode) => (
    <VaultProvider initialStatus={initial}>
      <Behind>{page}</Behind>
    </VaultProvider>
  )
  const { rerender, unmount } = render(view(children))
  const vault = () => held.vault!
  const unlock = (passphrase = "master") =>
    act(async () => {
      await vault().unlockVault(passphrase)
    })
  await unlock()
  return {
    vault,
    unlock,
    unmount,
    rerender: (page: React.ReactNode) => rerender(view(page)),
  }
}
