import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { AuthenticatorScreen } from "@/app/(vault)/_components/authenticator-screen"
import { CredentialsScreen } from "@/app/(vault)/_components/credentials-screen"
import { SettingsScreen } from "@/app/(vault)/_components/settings-screen"
import { VaultGate } from "@/app/(vault)/_components/vault-gate"
import { VaultProvider } from "@/lib/vault-store"

import { credential, fakeServer, totp } from "./vault-fake-server"
import { unlocked } from "./vault-unlocked"

vi.mock("next/navigation", () => ({
  usePathname: () => "/credentials",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))
afterEach(() => vi.restoreAllMocks())

/*
 * A browser keeps what is typed into a text field in its form history, on
 * disk, unless the field says no (Security Invariant 1).
 */
const NO_TEXT = /^(checkbox|radio|file|hidden|button|submit|range)$/
const seen = new Set<string>()
function check() {
  const fields = [
    ...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      "input, textarea"
    ),
  ].filter((field) => !NO_TEXT.test(field.type) && !isMirror(field))
  // PasswordInput names its kind for the password manager. Browsers do not keep
  // it, also while it is shown as text.
  const kept = fields.filter(
    (field) =>
      !/^(off|(new|current)-password)$/.test(
        field.getAttribute("autocomplete") ?? ""
      )
  )
  expect(kept.map((field) => field.outerHTML)).toEqual([])
  for (const field of fields) seen.add(field.labels?.[0]?.textContent ?? "")
  return fields.length
}
/** The kit's number field has a hidden twin that nobody can type into. */
const isMirror = (field: Element) =>
  field.getAttribute("aria-hidden") === "true" &&
  field.getAttribute("tabindex") === "-1"

const press = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getAllByRole("button", { name })[0])
  })
}
const dialog = () =>
  waitFor(() =>
    expect(document.querySelector("[data-slot=dialog-content]")).not.toBeNull()
  )
const many = <T,>(make: (id: string) => T) =>
  Array.from({ length: 14 }, (_, i) => make(`Entry ${i}`))
const data = () =>
  fakeServer({
    credentials: many((id) => credential(id, { tags: ["work"] })),
    totps: many((id) => totp(id, { tags: ["work"] })),
  })
const edit = async () => {
  await press(/^Actions for Entry 0\b/)
  await act(async () => {
    fireEvent.click(await screen.findByRole("menuitem", { name: "Edit" }))
  })
  await dialog()
}

describe("no text field is kept in the browser's form history", () => {
  it.each([
    ["Credentials", CredentialsScreen, "New credential", "Title"],
    ["Authenticator", AuthenticatorScreen, "New one-time code", "Issuer"],
  ] as const)("%s", async (_name, Page, create, first) => {
    for (const open of [() => press(create).then(dialog), edit]) {
      const { unmount } = await unlocked(data(), <Page />)
      expect(check()).toBeGreaterThan(0)
      await open()
      for (const more of screen.queryAllByRole("button", {
        name: /^(Generate|Password generator|Advanced|Show|Import|Setup link)/,
      }))
        await act(async () => void fireEvent.click(more))
      expect(check()).toBeGreaterThan(4)
      expect([...seen].join()).toMatch(first)
      // Beside a password field a browser notes the username, fills in the saved
      // passphrase, and offers to save the entry's password in its place.
      expect(document.querySelector("[type=password]")).toBeNull()
      expect([...seen].join()).toMatch(/Tags.*Notes/)
      unmount()
    }
  })

  it("the tag filter's own search", async () => {
    await unlocked(data(), <CredentialsScreen />)
    await act(async () => {
      fireEvent.click(document.getElementById("cred-tag")!)
    })
    check()
  })

  it("Settings with its dialogs", async () => {
    for (const name of ["Import backup", "Reset vault"]) {
      const { unmount } = await unlocked(data(), <SettingsScreen />)
      expect(check()).toBeGreaterThan(3)
      await press(name)
      await dialog()
      if (name === "Import backup") await press("Backup as text")
      check()
      unmount()
    }
    expect([...seen].join()).toMatch(/Paste the backup here/)
  })

  it("the lock screen and Create", () => {
    for (const status of [data().status(), { initialized: false as const }]) {
      const { unmount } = render(
        <VaultProvider initialStatus={status}>
          <VaultGate />
        </VaultProvider>
      )
      expect(check()).toBeGreaterThan(0)
      unmount()
    }
  })
})

it.each([
  [CredentialsScreen, "New credential", "[id$=-password]", "password"],
  [AuthenticatorScreen, "New one-time code", "[id$=-secret]", "secret key"],
] as const)("%o hides a secret without a password field", async (...row) => {
  const [Page, create, at, name] = row
  await unlocked(data(), <Page />)
  await press(create)
  await dialog()
  const field = document.querySelector<HTMLInputElement>(at)!
  const dots = "[-webkit-text-security:disc]"
  expect(field).toHaveClass(dots)
  await press(`Show ${name}`)
  expect(field).not.toHaveClass(dots)
  await press(`Hide ${name}`)
  expect(field).toHaveClass(dots)
  expect(field.type).toBe("text")
})
