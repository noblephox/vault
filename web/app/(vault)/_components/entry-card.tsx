import { CutText } from "@/components/kit/cut-text"
import { FactLine } from "@/components/kit/fact-line"
import { OverflowList } from "@/components/kit/overflow-list"
import { Tag } from "@/components/kit/tag"
import { Card, CardContent, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"

import { ENTRY_TINT, EntryMark, useEntryLook } from "./entry-icon"
import { EntryNotes } from "./entry-notes"

/** For the `CardList` of entries: 12px between the coloured cards, and under
 *  the filters and over the pager as much, where the kit has 8. */
export const ENTRY_LIST = "gap-3 [&_[data-slot=card-grid]]:[--grid-gap:0.75rem]"

/**
 * An entry of the vault. The band in its own colour says which one it is: its
 * logo, its tags, what else can be done with it. Under it the name, whose it is
 * and what one came for, to press. Every card is as high as the next, whatever
 * it holds.
 */
export function EntryCard({
  id,
  name,
  label = name,
  url,
  tags,
  notes,
  secret,
  actions,
  note,
  facts,
  rule,
  status,
  children,
}: {
  id: string
  name: string
  /** The name that tells it from others of the same name. */
  label?: string
  url?: string
  tags: readonly string[]
  notes: string
  /** Shown for a while in the place of the tags and buttons: a generated
   *  password needs all of the band to be read. */
  secret?: React.ReactNode
  /** Icon buttons in the band's corner. */
  actions: React.ReactNode
  /** What needs a look, or is not usual, at the end of the name's line. */
  note?: React.ReactNode
  /** Under the name. Only the first is ever cut; the next show when they fit. */
  facts: readonly React.ReactNode[]
  /** Drawn on the band's lower edge. */
  rule?: React.ReactNode
  /** Told to a screen reader when it changes. */
  status: string
  /** The buttons at its foot. */
  children: React.ReactNode
}) {
  const look = useEntryLook(name, url)
  return (
    <Card
      className={cn("min-w-0", ENTRY_TINT)}
      style={{ "--card-edge": look.edge } as React.CSSProperties}
      data-entry={id}
    >
      <div
        data-slot="entry-band"
        style={{ backgroundColor: look.ground }}
        className={cn(
          "relative -mt-(--card-spacing) flex h-12 shrink-0 items-center gap-3 rounded-t-xl bg-muted pl-(--card-spacing)",
          secret ? "pr-(--card-spacing)" : "pr-2"
        )}
      >
        <EntryMark name={name} look={look} />
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {secret ??
            (tags.length > 0 ? (
              <div className="min-w-0 flex-1">
                <OverflowList
                  max={3}
                  lines={1}
                  noun="tags"
                  className="[&>ul]:justify-end"
                >
                  {tags.map((tag) => (
                    <Tag key={tag}>{tag}</Tag>
                  ))}
                </OverflowList>
              </div>
            ) : null)}
        </div>
        {secret ? null : (
          <div className="flex shrink-0 items-center gap-0.5 pointer-coarse:gap-2">
            {notes.trim() ? <EntryNotes name={label} notes={notes} /> : null}
            {actions}
          </div>
        )}
        {rule}
      </div>
      <CardContent className="flex flex-1 flex-col">
        <div className="flex min-w-0 items-baseline justify-between gap-3">
          <CardTitle as="h2" className="min-w-0">
            <CutText className="block text-left">{name}</CutText>
          </CardTitle>
          {note ? (
            <span
              data-slot="entry-note"
              className="shrink-0 text-xs leading-4 text-muted-foreground tabular-nums"
            >
              {note}
            </span>
          ) : null}
        </div>
        <FactLine
          className="leading-4.5 text-muted-foreground *:align-top"
          facts={facts}
        />
        <div data-slot="entry-foot" className="@container/foot mt-auto pt-3">
          {children}
        </div>
        <span className="sr-only" aria-live="polite">
          {status}
        </span>
      </CardContent>
    </Card>
  )
}
