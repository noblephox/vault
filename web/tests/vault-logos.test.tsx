import { act, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

import { VaultShell } from "@/app/(vault)/_components/vault-shell"
import * as brands from "@/lib/brand-icons"

import { fakeServer } from "./vault-fake-server"
import { unlocked } from "./vault-unlocked"

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("@/components/kit/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => children,
}))

afterEach(() => vi.restoreAllMocks())

it("asks for the logos right after the unlock, in an empty vault too", async () => {
  const load = vi.spyOn(brands, "loadBrandIcons").mockImplementation(() => {})
  const shell = (
    <VaultShell defaultOpen>
      <p>page</p>
    </VaultShell>
  )
  const { vault, unlock } = await unlocked(fakeServer(), shell, shell)
  await waitFor(() => expect(screen.getByText("page")).toBeTruthy())
  expect(load).toHaveBeenCalledTimes(1)
  // Locked, it asks for nothing.
  act(() => vault().lockVault())
  expect(load).toHaveBeenCalledTimes(1)
  await unlock()
  expect(load).toHaveBeenCalledTimes(2)
})
