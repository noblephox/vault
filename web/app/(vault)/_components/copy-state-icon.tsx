"use client"

import { CheckIcon, CopyIcon } from "lucide-react"

import { cn } from "@/lib/utils"

/** Copy icon that swaps to a tick, for rows that are themselves the copy button. */
export function CopyStateIcon({ copied }: { copied: boolean }) {
  return (
    <span aria-hidden className="inline-grid place-items-center">
      <CopyIcon
        className={cn(
          "col-start-1 row-start-1 size-3.5 transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
          copied ? "scale-50 opacity-0" : "scale-100 opacity-100"
        )}
      />
      <CheckIcon
        data-copy-tick=""
        className={cn(
          "col-start-1 row-start-1 size-3.5 text-ok-icon transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
          copied ? "scale-100 opacity-100" : "scale-50 opacity-0"
        )}
      />
    </span>
  )
}
