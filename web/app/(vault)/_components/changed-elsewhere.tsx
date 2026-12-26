"use client"

import * as React from "react"
import { AlertTriangleIcon } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"

/** Says before saving what a save would do to somebody else's change. */
export function ChangedElsewhere({
  fields,
  deleted = false,
}: {
  /** Labels of the fields changed on both sides. */
  fields: readonly string[]
  deleted?: boolean
}) {
  // The form may be scrolled past its top: this must be read before saving.
  const ref = React.useRef<HTMLDivElement>(null)
  const what = deleted ? "deleted" : fields.join()
  React.useEffect(() => {
    if (what) ref.current?.scrollIntoView?.({ block: "nearest" })
  }, [what])

  if (!what) return null
  return (
    // Shaped like the DialogError it can stand under.
    <Alert variant="warn" ref={ref} className="gap-x-2 rounded-lg px-3 py-2">
      <AlertTriangleIcon aria-hidden />
      <AlertTitle>
        {deleted
          ? "Deleted somewhere else"
          : `Also changed somewhere else: ${fields.join(", ")}`}
      </AlertTitle>
      <AlertDescription>
        {deleted
          ? "What you see here is still complete. Saving adds it again."
          : "Your version is shown here. Saving it replaces the other one."}
      </AlertDescription>
    </Alert>
  )
}
