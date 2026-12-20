import { FlaskConicalIcon } from "lucide-react"

import { PageHeader } from "@/components/kit/page-header"
import { cn } from "@/lib/utils"

/**
 * The studio page's frame (`/studio`, see app/studio/layout.tsx).
 *
 * The studio is where a look is judged in the real app before the kit
 * changes: same shell, same theme, same components. Build what you are
 * deciding out of `Specimen`s, add `useTweaks` (components/studio/tweaks.tsx)
 * when there are knobs to turn, and put the page back to empty before you
 * commit (`npm run studio:reset`; `npm run studio:check` fails otherwise).
 *
 * With no children it is the empty state every commit carries.
 */
export function Studio({
  title = "Studio",
  children,
}: {
  /** What is being decided: "Table cell entities". */
  title?: string
  children?: React.ReactNode
}) {
  return (
    <>
      <PageHeader title={title} />
      {children ?? (
        <div
          data-slot="studio-empty"
          className="flex min-h-64 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border text-sm text-muted-foreground"
        >
          <FlaskConicalIcon className="size-5" aria-hidden />
          Put stuff here to test how it looks
        </div>
      )}
    </>
  )
}

/** One thing to look at, with a caption saying what it is. */
export function Specimen({
  label,
  note,
  children,
  className,
}: {
  /** Short name: "B. Plain quiet text". */
  label: string
  /** One line on what to look for. */
  note?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section data-slot="specimen" className="grid min-w-0 gap-2">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h2 className="text-sm font-medium">{label}</h2>
        {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      </div>
      <div className={cn("min-w-0", className)}>{children}</div>
    </section>
  )
}

/** Specimens side by side, for comparing options. */
export function SpecimenGrid({ children }: { children: React.ReactNode }) {
  return (
    <div className="@container">
      <div className="grid gap-6 @2xl:grid-cols-2 @5xl:grid-cols-3">
        {children}
      </div>
    </div>
  )
}
