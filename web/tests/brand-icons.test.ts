import { describe, expect, it } from "vitest"

import {
  brandKeys,
  buildBrandIndex,
  matchBrand,
  siteNameOf,
} from "@/lib/brand-icons"

const index = buildBrandIndex([
  { slug: "cloudflare", title: "Cloudflare", path: "M0" },
  { slug: "github", title: "GitHub", path: "M1" },
  { slug: "postgresql", title: "PostgreSQL", path: "M2" },
  { slug: "bbc", title: "BBC", path: "M3" },
  { notAnIcon: true },
])

describe("buildBrandIndex", () => {
  it("takes a colour only when it is one", () => {
    const of = (hex: unknown) =>
      buildBrandIndex([{ slug: "a1", title: "A1", path: "M0", hex }]).get("a1")
    expect(of("F38020")?.hex).toBe("F38020")
    for (const wrong of ["red", "F38020;}", "#F38020", 7, undefined])
      expect(of(wrong)).toEqual({ slug: "a1", title: "A1", path: "M0" })
  })
})

describe("siteNameOf", () => {
  it("takes the registrable name, not subdomains", () => {
    expect(siteNameOf("https://dash.cloudflare.com/login")).toBe("cloudflare")
    expect(siteNameOf("https://github.com")).toBe("github")
  })
  it("handles two-part public suffixes", () => {
    expect(siteNameOf("https://www.bbc.co.uk")).toBe("bbc")
  })
  it("ignores IPs, single labels and junk", () => {
    expect(siteNameOf("http://10.0.0.5:8080")).toBeNull()
    expect(siteNameOf("http://localhost:3000")).toBeNull()
    expect(siteNameOf("http://[::1]/")).toBeNull()
    expect(siteNameOf("not a url")).toBeNull()
  })
})

describe("brand matching", () => {
  it("prefers the URL's site over the title", () => {
    expect(brandKeys("Work Git", "https://github.com")[0]).toBe("github")
    expect(matchBrand(index, "Work Git", "https://github.com")?.slug).toBe(
      "github"
    )
  })
  it("falls back to the whole name, then the first word", () => {
    expect(matchBrand(index, "Cloudflare")?.slug).toBe("cloudflare")
    expect(
      matchBrand(index, "PostgreSQL Primary DB", "https://db.internal.example")
        ?.slug
    ).toBe("postgresql")
  })
  it("returns null when nothing matches", () => {
    expect(matchBrand(index, "AWS Root")).toBeNull()
    expect(
      matchBrand(index, "Fastmail Personal", "https://app.fastmail.com")
    ).toBeNull()
  })
  it("skips single-character keys while allowing two-character brand keys", () => {
    expect(brandKeys("X", "")).toEqual([])
    expect(brandKeys("VK", "")).toEqual(["vk"])
  })
})
