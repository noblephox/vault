"use client"

import * as React from "react"
import { FileTextIcon } from "lucide-react"

import { FadeScroll } from "@/components/kit/capped-list"
import { CopyButton } from "@/components/kit/copy-button"
import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import { useSecretCopy } from "@/lib/use-clipboard-clear"

/**
 * "Notes" on a card: opens the entry's notes read-only with a secret-aware
 * copy button (auto-clears clipboard and wipes on vault lock).
 */
export function EntryNotes({ name, notes }: { name: string; notes: string }) {
  const copySecret = useSecretCopy()
  const bodyRef = React.useRef<HTMLDivElement>(null)

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="text-muted-foreground hover:text-foreground"
            aria-label={`Show ${name} notes`}
          >
            <FileTextIcon data-icon="inline-start" aria-hidden />
            Notes
          </Button>
        }
      />
      <PopoverContent
        align="end"
        initialFocus={bodyRef}
        className="w-72 gap-2"
      >
        <PopoverHeader className="flex-row items-center justify-between gap-2">
          <PopoverTitle className="min-w-0 truncate">{name} notes</PopoverTitle>
          <CopyButton
            value={notes}
            label={`${name} notes`}
            size="icon-xs"
            className="-my-1 -mr-1 shrink-0"
            onCopy={(val) => copySecret(val, `${name} notes`)}
          />
        </PopoverHeader>
        <div ref={bodyRef} tabIndex={-1} className="min-h-0 outline-none">
          <FadeScroll label={`${name} notes`} contain className="max-h-56">
            <p className="text-sm break-words whitespace-pre-wrap text-foreground">
              {notes}
            </p>
          </FadeScroll>
        </div>
      </PopoverContent>
    </Popover>
  )
}
