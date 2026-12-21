import { describe, expect, it } from "vitest"

import {
  applyTagSuggestion,
  rankTags,
  suggestTags,
} from "@/lib/tag-suggestions"

const ranked = rankTags([
  ["infra", "dns"],
  ["infra", "git"],
  ["cloud", "infra"],
  ["cloud", "prod"],
  ["database", "prod"],
  ["personal", "email"],
])

describe("rankTags", () => {
  it("orders by use, then alphabetically", () => {
    expect(ranked.slice(0, 3)).toEqual(["infra", "cloud", "prod"])
    expect(ranked.at(-1)).toBe("personal")
  })
  it("counts a tag once per entry", () => {
    expect(rankTags([["a", "a"], ["b"], ["b"]])).toEqual(["b", "a"])
  })
})

describe("suggestTags", () => {
  it("offers the most used tags not chosen yet", () => {
    expect(suggestTags(ranked, "")).toEqual(ranked.slice(0, 8))
    expect(suggestTags(ranked, "cloud, infra")).not.toContain("infra")
    expect(suggestTags(ranked, "cloud, infra")[0]).toBe("prod")
  })
  it("narrows to the tag being typed, prefix matches first", () => {
    expect(suggestTags(ranked, "cloud, d")).toEqual(["database", "dns", "prod"])
    expect(suggestTags(ranked, "pro")).toEqual(["prod"])
    expect(suggestTags(ranked, "a")).toEqual([
      "infra",
      "database",
      "email",
      "personal",
    ])
  })
  it("caps at 8 even with many tags", () => {
    const many = rankTags(Array.from({ length: 100 }, (_, i) => [`tag${i}`]))
    expect(suggestTags(many, "")).toHaveLength(8)
    expect(suggestTags(many, "tag9")).toHaveLength(8)
    expect(suggestTags(many, "tag9")[0]).toBe("tag90")
    expect(applyTagSuggestion("tag9", "tag90", many)).toBe("tag90")
    expect(suggestTags(many, "tag9x")).toEqual([])
  })
})

describe("applyTagSuggestion", () => {
  it("replaces the tag being typed", () => {
    expect(applyTagSuggestion("cloud, da", "database", ranked)).toBe(
      "cloud, database"
    )
  })
  it("appends after complete tags", () => {
    expect(applyTagSuggestion("cloud, infra", "prod", ranked)).toBe(
      "cloud, infra, prod"
    )
    expect(applyTagSuggestion("", "prod", ranked)).toBe("prod")
  })
})
