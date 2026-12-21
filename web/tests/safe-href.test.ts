import { describe, expect, it } from "vitest"

import { safeExternalUrl, safeHref } from "@/lib/safe-href"

describe("safeHref", () => {
  it("allows same-origin app paths", () => {
    expect(safeHref("/")).toBe("/")
    expect(safeHref("/items/12")).toBe("/items/12")
    expect(safeHref("/items/12?tab=log#top")).toBe("/items/12?tab=log#top")
    expect(safeHref("/components/tables#list-table")).toBe(
      "/components/tables#list-table"
    )
  })

  it("allows same-page # fragment links", () => {
    expect(safeHref("#")).toBe("#")
    expect(safeHref("#list-table")).toBe("#list-table")
    expect(safeHref("#invoice-2041")).toBe("#invoice-2041")
    expect(safeHref("#section/sub?x=1")).toBe("#section/sub?x=1")
  })

  it("rejects unsafe schemes (javascript:, data:, vbscript:, external URLs)", () => {
    for (const bad of [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "JavaScript:void(0)",
      "data:text/html,<script>alert(1)</script>",
      "DATA:text/plain,hi",
      "vbscript:msgbox(1)",
      "mailto:user@example.com",
      "tel:+1234567890",
      "blob:https://evil.example/id",
      "file:///etc/passwd",
      "https://evil.example",
      "https://evil.example#hash",
      "http://evil.example/x",
    ]) {
      expect(safeHref(bad), bad).toBeUndefined()
    }
  })

  it("rejects protocol-relative, backslash, and control-character bypasses", () => {
    for (const bad of [
      "//evil.example",
      "//evil.example/x",
      "//evil.example#hash",
      "/\\evil.example",
      "/items\\evil",
      "/\t/evil.example",
      "/\n/evil.example",
      "/\r/evil.example",
      "/\u0000/evil.example",
      "#foo\\bar",
      "#foo\tbar",
      "#foo\nbar",
      "#foo\u0000bar",
      "#foo\u007fbar",
    ]) {
      expect(safeHref(bad), bad).toBeUndefined()
    }
  })

  it("rejects relative paths, leading whitespace, empty strings, and non-strings", () => {
    for (const bad of [
      "",
      " ",
      " #list-table",
      " /items/12",
      "items/12",
      "foo#bar",
      "./items",
      "../items",
      "?tab=log",
      null,
      undefined,
      123,
      {},
      ["#list-table"],
    ]) {
      expect(safeHref(bad), String(bad)).toBeUndefined()
    }
  })
})

describe("safeExternalUrl (S3-08)", () => {
  it("allows clean http and https URLs", () => {
    expect(safeExternalUrl("https://github.com/login")).toBe(
      "https://github.com/login"
    )
    expect(safeExternalUrl("http://localhost:8080/app?q=1#top")).toBe(
      "http://localhost:8080/app?q=1#top"
    )
    expect(safeExternalUrl("  https://example.com  ")).toBe(
      "https://example.com/"
    )
  })

  it("rejects embedded credentials, non-http(s) schemes, and ASCII control chars", () => {
    for (const bad of [
      "https://user:pass@example.com",
      "https://user@example.com",
      "https://:pass@example.com",
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "ftp://example.com/file",
      "mailto:user@example.com",
      "https://example.com/a\nb",
      "https://example.com/a\rb",
      "https://example.com/a\tb",
      "https://example.com/a\u0000b",
      "https://example.com/a\u007fb",
      "",
      "   ",
      "/relative/path",
      "example.com",
    ]) {
      expect(safeExternalUrl(bad), bad).toBeNull()
    }
  })
})
