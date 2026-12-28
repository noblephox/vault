"use client"

import { useMemo, useSyncExternalStore } from "react"

import { CopyButton } from "@/components/kit/copy-button"
import { Tag } from "@/components/kit/tag"
import { SpecimenGrid } from "@/components/studio/studio"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Textarea } from "@/components/ui/textarea"

export type DecisionItem = {
  id: string
  title: string
  scope: string
  problem: string
  /** The page to see it on. */
  route?: string
  options: { id: string; label: string; detail?: string }[]
}

/** What an option looks like, by `"<item>.<option>"`. */
export type DecisionSpecimens = Record<string, React.ReactNode>

type Answers = Record<string, { picks: string[]; comment: string }>

const KEY = "ashy-studio-decisions"
const LEAVE: DecisionItem["options"][number] = {
  id: "leave",
  label: "Leave it as it is",
}

/* Answers survive the reloads a running polish loop causes. */
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
const read = () => {
  try {
    return window.localStorage.getItem(KEY) ?? "{}"
  } catch {
    return "{}"
  }
}
const write = (answers: Answers) => {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(answers))
  } catch {
    // Private mode: nothing is kept.
  }
  listeners.forEach((listener) => listener())
}

/**
 * The polish loop's open questions (`npm run polish -- studio`): the problem,
 * its options as checkboxes with a live specimen each, and a comment. "Copy
 * answers" gives the JSON that `npm run polish -- decide` takes.
 */
export function Decisions({
  items,
  specimens = {},
}: {
  items: DecisionItem[]
  specimens?: DecisionSpecimens
}) {
  const raw = useSyncExternalStore(subscribe, read, () => "{}")
  const answers = useMemo(() => JSON.parse(raw) as Answers, [raw])
  const answerOf = (id: string) => answers[id] ?? { picks: [], comment: "" }
  const set = (id: string, next: Partial<Answers[string]>) =>
    write({ ...answers, [id]: { ...answerOf(id), ...next } })
  const done = items.filter((item) => answerOf(item.id).picks.length > 0)
  const json = JSON.stringify(
    done.map((item) => ({ id: item.id, ...answerOf(item.id) })),
    null,
    2
  )

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {done.length} of {items.length} answered
        </p>
        <CopyButton
          value={json}
          label="answers as JSON"
          text="Copy answers"
          variant="outline"
        />
      </div>
      {items.map((item) => {
        const answer = answerOf(item.id)
        const options = item.options.some((option) => option.id === LEAVE.id)
          ? item.options
          : [...item.options, LEAVE]
        const toggle = (option: string, on: boolean) =>
          set(item.id, {
            picks: !on
              ? answer.picks.filter((pick) => pick !== option)
              : option === LEAVE.id
                ? [LEAVE.id]
                : [...answer.picks.filter((pick) => pick !== LEAVE.id), option],
          })
        return (
          <Card key={item.id} data-decision={item.id}>
            <CardHeader>
              <CardTitle>{item.title}</CardTitle>
              <CardDescription>{item.problem}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <Tag>{item.id}</Tag>
                <Tag>{item.scope}</Tag>
                {item.route ? (
                  <Button
                    size="xs"
                    variant="outline"
                    nativeButton={false}
                    render={
                      <a href={item.route} target="_blank" rel="noreferrer" />
                    }
                  >
                    See it on {item.route}
                  </Button>
                ) : null}
              </div>
              <SpecimenGrid>
                {options.map((option) => {
                  const id = `${item.id}-${option.id}`
                  const specimen = specimens[`${item.id}.${option.id}`]
                  return (
                    <div
                      key={option.id}
                      className="grid min-w-0 content-start gap-3"
                    >
                      <div className="flex items-start gap-2">
                        <Checkbox
                          id={id}
                          aria-labelledby={`${id}-label`}
                          checked={answer.picks.includes(option.id)}
                          onCheckedChange={(on) => toggle(option.id, on)}
                        />
                        <label
                          id={`${id}-label`}
                          htmlFor={id}
                          className="grid gap-0.5 text-sm"
                        >
                          <span className="font-medium">{option.label}</span>
                          {option.detail ? (
                            <span className="text-xs text-muted-foreground">
                              {option.detail}
                            </span>
                          ) : null}
                        </label>
                      </div>
                      {specimen ? (
                        <div className="min-w-0">{specimen}</div>
                      ) : null}
                    </div>
                  )
                })}
              </SpecimenGrid>
              <Textarea
                aria-label={`Comment on ${item.title}`}
                placeholder="Anything to add"
                rows={2}
                value={answer.comment}
                onChange={(event) =>
                  set(item.id, { comment: event.target.value })
                }
              />
            </CardContent>
          </Card>
        )
      })}
    </>
  )
}
