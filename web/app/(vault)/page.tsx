import { redirect } from "next/navigation"

/** The vault opens on its credentials; there is no page of its own here. */
export default function VaultHomePage() {
  redirect("/credentials")
}
