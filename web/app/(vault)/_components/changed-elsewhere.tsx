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
  if (!deleted && fields.length === 0) return null
  return (
    <Alert variant="warn">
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
