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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { useSecretCopy } from "@/lib/use-clipboard-clear"

/**
 * Notes icon on a card: opens the entry's notes read-only under the card, at
 * the card's width, with a secret-aware copy button (auto-clears clipboard and
 * wipes on vault lock).
 */
export function EntryNotes({ name, notes }: { name: string; notes: string }) {
  const copySecret = useSecretCopy()
  const [open, setOpen] = React.useState(false)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const bodyRef = React.useRef<HTMLDivElement>(null)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip disabled={open}>
        <TooltipTrigger
          render={
            <PopoverTrigger
              ref={triggerRef}
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground hover:text-foreground"
                  aria-label={`Show ${name} notes`}
                >
                  <FileTextIcon aria-hidden />
                </Button>
              }
            />
          }
        />
        <TooltipContent>Show notes</TooltipContent>
      </Tooltip>
      <PopoverContent
        align="end"
        sticky={false}
        anchor={() =>
          triggerRef.current?.closest("[data-slot=card]") ?? triggerRef.current
        }
        initialFocus={bodyRef}
        className="w-(--anchor-width) gap-1"
      >
        <PopoverHeader className="flex-row items-center justify-between gap-2 px-0.5">
          <PopoverTitle className="min-w-0">
            <span className="block text-xs leading-4 text-muted-foreground">
              <span className="sr-only">{name} </span>
              Notes
            </span>
          </PopoverTitle>
          <CopyButton
            value={notes}
            label={`${name} notes`}
            size="icon"
            className="-my-1 -mr-1.5 shrink-0 text-muted-foreground hover:text-foreground"
            onCopy={(val) => copySecret(val, `${name} notes`)}
          />
        </PopoverHeader>
        <div
          ref={bodyRef}
          tabIndex={-1}
          className="min-h-0 px-0.5 outline-none"
        >
          {/* Ends inside a line, so a long note is seen to go on. */}
          <FadeScroll label={`${name} notes`} contain className="max-h-59">
            <p className="text-sm break-words whitespace-pre-wrap text-foreground">
              {notes}
            </p>
          </FadeScroll>
        </div>
      </PopoverContent>
    </Popover>
  )
}
