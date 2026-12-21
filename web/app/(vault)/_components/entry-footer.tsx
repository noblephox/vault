import { CutText } from "@/components/kit/cut-text"
import { OverflowList } from "@/components/kit/overflow-list"
import { Tag } from "@/components/kit/tag"
import { cn } from "@/lib/utils"

import { EntryNotes } from "./entry-notes"

/** The quiet last line of an entry card: tag pills, non-default parameters, notes. */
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
      className={cn(
        "flex min-h-10 items-center gap-1.5 text-xs leading-4 text-muted-foreground",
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
        <CutText className="max-w-32 shrink-0 tabular-nums" translate="no">
          {params}
        </CutText>
      ) : null}
      {notes.trim().length > 0 ? (
        <EntryNotes name={name} notes={notes} />
      ) : null}
    </div>
  )
}
