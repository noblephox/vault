import type { Metadata } from "next"
import { cookies } from "next/headers"
import { notFound } from "next/navigation"
import { FlaskConicalIcon, LayoutDashboardIcon } from "lucide-react"

import { AppShell } from "@/components/kit/app-shell"
import { kitConfig } from "@/kit.config"

export const metadata: Metadata = { title: "Studio" }

/**
 * `/studio`: the scratch page for judging a look in the real app (rules in
 * components/studio/studio.tsx). It wears the same shell as a product screen,
 * sidebar included, so widths, themes and dark mode are the real ones.
 *
 * A dev-only work page, not a product page: it is never served by a production
 * build.
 */
export default async function StudioLayout({
  children,
}: {
  children: React.ReactNode
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const cookieStore = await cookies()
  const sidebarState = cookieStore.get("sidebar_state")?.value
  const defaultOpen =
    sidebarState === undefined ? true : sidebarState === "true"

  return (
    <AppShell
      product={`${kitConfig.productName} Studio`}
      icon={kitConfig.icon}
      logo={kitConfig.logo}
      defaultOpen={defaultOpen}
      nav={[
        {
          items: [
            { href: "/studio", label: "Studio", icon: <FlaskConicalIcon /> },
            { href: "/", label: "Vault", icon: <LayoutDashboardIcon /> },
          ],
        },
      ]}
    >
      {children}
    </AppShell>
  )
}
