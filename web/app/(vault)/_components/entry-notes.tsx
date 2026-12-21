"use client"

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
      <PopoverContent align="end" className="grid w-80 gap-2">
        <PopoverHeader className="flex-row items-center justify-between gap-2">
          <PopoverTitle>Notes</PopoverTitle>
          <CopyButton
            value={notes}
            label={`${name} notes`}
            size="icon-sm"
            onCopy={(val) => copySecret(val, `${name} notes`)}
          />
        </PopoverHeader>
        <FadeScroll label={`${name} notes`} contain className="max-h-64">
          <p className="text-sm break-words whitespace-pre-wrap text-foreground">
            {notes}
          </p>
        </FadeScroll>
      </PopoverContent>
    </Popover>
  )
}
