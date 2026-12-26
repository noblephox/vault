import { CutText } from "@/components/kit/cut-text"
import { FactLine } from "@/components/kit/fact-line"
import { OverflowList } from "@/components/kit/overflow-list"
import { Tag } from "@/components/kit/tag"
import { Time } from "@/components/kit/time"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { cn } from "@/lib/utils"

import { CopyStateIcon } from "./copy-state-icon"
import { EntryIcon } from "./entry-icon"
import { EntryNotes } from "./entry-notes"

/** One of the foot's two halves: lit from edge to edge, and nothing else lights. */
export const ENTRY_HALF =
  "group/half flex size-full min-w-0 cursor-pointer items-center gap-2 px-(--card-spacing) text-left transition-colors enabled:hover:bg-table-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset forced-colors:-outline-offset-2 disabled:cursor-default"

/** The copy icon right behind what it copies. */
export function HalfCopyIcon({ copied }: { copied: boolean }) {
  return (
    <span className="flex shrink-0 text-muted-foreground transition-colors group-hover/half:text-foreground">
      <CopyStateIcon copied={copied} />
    </span>
  )
}

/**
 * An entry of the vault: who it is, one quiet line about it, and a foot of two
 * equal halves to press. Above the foot everything stands one `--card-spacing`
 * apart, and every card is as high as the next, whatever it holds.
 */
export function EntryCard({
  id,
  name,
  url,
  facts,
  actions,
  line,
  rule,
  status,
  children,
}: {
  id: string
  name: string
  url?: string
  /** Under the name. Only the first is ever cut; the next show when they fit. */
  facts: readonly React.ReactNode[]
  actions: React.ReactNode
  /** An `EntryLine`, or what takes its place for a while. */
  line: React.ReactNode
  /** Drawn on the foot's upper edge, in place of its line. */
  rule?: React.ReactNode
  /** Told to a screen reader when it changes. */
  status: string
  /** The two halves. */
  children: React.ReactNode
}) {
  return (
    <Card className="min-w-0" data-entry={id}>
      {/* The logo is as high as the two lines beside it: it starts at the
          card's own padding, and so do they. */}
      <CardHeader
        style={{ "--card-action-drop": "0px" } as React.CSSProperties}
      >
        <div className="flex min-w-0 items-center gap-3">
          <EntryIcon name={name} url={url} />
          <div className="flex min-w-0 flex-1 flex-col">
            <CardTitle as="h2" className="min-w-0">
              <CutText className="block text-left">{name}</CutText>
            </CardTitle>
            <FactLine
              className="leading-4.5 text-muted-foreground *:align-top"
              facts={facts}
            />
          </div>
        </div>
        <CardAction className="-mr-1.5">
          <div className="flex items-center gap-0.5 pointer-coarse:gap-2">
            {actions}
          </div>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        <div className="mb-(--card-spacing) flex h-5.25 shrink-0 items-center gap-3 text-xs leading-4 text-muted-foreground">
          {line}
        </div>
        <div
          data-slot="entry-foot"
          className="@container/foot -mx-(--card-spacing) mt-auto -mb-(--card-spacing) overflow-clip rounded-b-xl bg-subtle"
        >
          {rule ?? <div className="h-px bg-(--row-divider)" />}
          <div className="grid h-12 grid-cols-2 divide-x divide-(--row-divider) [&>:first-child]:rounded-bl-xl [&>:last-child]:rounded-br-xl">
            {children}
          </div>
        </div>
        <span className="sr-only" aria-live="polite">
          {status}
        </span>
      </CardContent>
    </Card>
  )
}

/** What needs a look and how old it is; at the other end its tags and notes. */
export function EntryLine({
  name,
  updated,
  warning,
  params,
  tags,
  notes,
}: {
  name: string
  updated: string
  warning?: string | null
  params?: string
  tags: readonly string[]
  notes: string
}) {
  return (
    <>
      <span data-slot="entry-age" className="max-w-3/5 truncate tabular-nums">
        {warning ? (
          <>
            <span className="text-warn-label">{warning}</span> ·{" "}
          </>
        ) : null}
        {params ? <span translate="no">{params} · </span> : null}
        <span className={cn((warning || params) && "sr-only")}>Updated </span>
        <Time iso={updated} mode="ago" />
      </span>
      <div className="flex min-w-0 flex-1 items-center justify-end gap-1">
        {tags.length > 0 ? (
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
        ) : null}
        {notes.trim() ? (
          <span className="-my-2 -mr-1.5 flex shrink-0">
            <EntryNotes name={name} notes={notes} />
          </span>
        ) : null}
      </div>
    </>
  )
}
