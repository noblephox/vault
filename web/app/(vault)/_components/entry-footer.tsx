import { CutText } from "@/components/kit/cut-text"
import { OverflowList } from "@/components/kit/overflow-list"
import { Tag } from "@/components/kit/tag"
import { cn } from "@/lib/utils"

import { EntryNotes } from "./entry-notes"

/**
 * The quiet last line of an entry card: tag pills, non-default parameters,
 * notes. It is there and equally high in every card, so the cards of a page
 * are alike; the notes button stands in the RowMenu's column.
 */
export function EntryFooter({
  name,
  tags,
  notes,
  params,
  className,
}: {
  name: string
  tags: string[]
  notes: string
  params?: string
  className?: string
}) {
  return (
    <div
      data-slot="entry-foot"
      className={cn(
        "flex h-11 shrink-0 items-center gap-1.5 text-xs leading-4 text-muted-foreground",
        className
      )}
    >
      <div className="min-w-0 flex-1">
        {tags.length > 0 ? (
          <OverflowList max={3} lines={1} noun="tags">
            {tags.map((tag) => (
              <Tag key={tag}>{tag}</Tag>
            ))}
          </OverflowList>
        ) : null}
      </div>
      {params ? (
        <CutText className="max-w-40 shrink-0 tabular-nums" translate="no">
          {params}
        </CutText>
      ) : null}
      {notes.trim().length > 0 ? (
        <span className="-mr-1.5 flex shrink-0">
          <EntryNotes name={name} notes={notes} />
        </span>
      ) : null}
    </div>
  )
}
