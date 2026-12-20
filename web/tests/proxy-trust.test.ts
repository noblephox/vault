import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  DEFAULT_OPERATOR_NAME,
  fromProxy,
  operatorFrom,
  operatorName,
  sameOriginWrite,
} from "@/lib/proxy-trust"

const h = (init: Record<string, string>) => new Headers(init)

describe("sameOriginWrite (S1, CSRF)", () => {
  it("lets reads through from anywhere", () => {
    expect(sameOriginWrite("GET", h({ "sec-fetch-site": "cross-site" }))).toBe(
      true
    )
    expect(sameOriginWrite("HEAD", h({ "sec-fetch-site": "cross-site" }))).toBe(
      true
    )
  })

  it("refuses a cross-site or same-site write, allows same-origin", () => {
    expect(sameOriginWrite("POST", h({ "sec-fetch-site": "cross-site" }))).toBe(
      false
    )
    expect(sameOriginWrite("POST", h({ "sec-fetch-site": "same-site" }))).toBe(
      false
    )
    expect(
      sameOriginWrite("DELETE", h({ "sec-fetch-site": "same-origin" }))
    ).toBe(true)
  })

  it("falls back to Origin against the forwarded host", () => {
    const host = { "x-forwarded-host": "panel.example.dev" }
    expect(
      sameOriginWrite(
        "POST",
        h({ ...host, origin: "https://panel.example.dev" })
      )
    ).toBe(true)
    expect(
      sameOriginWrite("POST", h({ ...host, origin: "https://evil.example" }))
    ).toBe(false)
    expect(sameOriginWrite("POST", h({ ...host, origin: "null" }))).toBe(false)
    expect(
      sameOriginWrite("POST", h({ ...host, origin: "ftp://panel.example.dev" }))
    ).toBe(false)
  })

  it("checks scheme against x-forwarded-proto when present", () => {
    const base = {
      "x-forwarded-host": "panel.example.dev",
      "x-forwarded-proto": "https",
    }
    expect(
      sameOriginWrite(
        "POST",
        h({ ...base, origin: "https://panel.example.dev" }),
        "http://127.0.0.1:3000/api/items"
      )
    ).toBe(true)
    expect(
      sameOriginWrite(
        "POST",
        h({ ...base, origin: "http://panel.example.dev" }),
        "http://127.0.0.1:3000/api/items"
      )
    ).toBe(false)
    expect(
      sameOriginWrite(
        "POST",
        h({
          "x-forwarded-host": "panel.example.dev",
          "x-forwarded-proto": "https, http",
          origin: "https://panel.example.dev",
        })
      )
    ).toBe(true)
    expect(
      sameOriginWrite(
        "POST",
        h({
          "x-forwarded-host": "panel.example.dev",
          "x-forwarded-proto": "http",
          origin: "http://panel.example.dev",
        })
      )
    ).toBe(true)
    expect(
      sameOriginWrite(
        "POST",
        h({
          "x-forwarded-host": "panel.example.dev",
          "x-forwarded-proto": "http",
          origin: "https://panel.example.dev",
        })
      )
    ).toBe(false)
  })

  it("falls back to request URL protocol when x-forwarded-proto is absent", () => {
    const host = { host: "panel.example.dev" }
    expect(
      sameOriginWrite(
        "POST",
        h({ ...host, origin: "https://panel.example.dev" }),
        "https://panel.example.dev/api/items"
      )
    ).toBe(true)
    expect(
      sameOriginWrite(
        "POST",
        h({ ...host, origin: "http://panel.example.dev" }),
        "https://panel.example.dev/api/items"
      )
    ).toBe(false)
    expect(
      sameOriginWrite(
        "POST",
        h({ ...host, origin: "http://panel.example.dev" }),
        "http://panel.example.dev/api/items"
      )
    ).toBe(true)
    expect(
      sameOriginWrite(
        "POST",
        h({ ...host, origin: "https://panel.example.dev" }),
        "http://panel.example.dev/api/items"
      )
    ).toBe(false)
  })

  it("lets a non-browser client (no Origin, no Sec-Fetch-Site) through", () => {
    expect(sameOriginWrite("POST", h({}))).toBe(true)
    expect(
      sameOriginWrite("POST", h({}), "https://panel.example.dev/api/items")
    ).toBe(true)
  })
})

describe("fromProxy and operatorFrom (S3)", () => {
  beforeEach(() => {
    vi.stubEnv("AUTH_MODE", "headers")
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it("trusts requests in development when no secret is configured and warns", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("PROXY_SECRET", "")
    expect(fromProxy(h({}))).toBe(true)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it("fails CLOSED in production when PROXY_SECRET is unset", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {})
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("PROXY_SECRET", "")
    vi.stubEnv("ALLOW_UNAUTHENTICATED_PROXY", "")
    expect(fromProxy(h({}))).toBe(false)
    expect(operatorFrom(h({ "x-ashy-username": "alice" }))).toBeNull()
    expect(err).toHaveBeenCalledTimes(1)
  })

  it("allows unauthenticated proxy in production only with explicit opt-out", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("PROXY_SECRET", "")
    vi.stubEnv("ALLOW_UNAUTHENTICATED_PROXY", "1")
    expect(fromProxy(h({}))).toBe(true)
    expect(operatorFrom(h({ "x-ashy-username": "alice" }))).toBe("alice")
    expect(
      operatorFrom(h({ "x-custom-identity": "bob" }), "x-custom-identity")
    ).toBe("bob")
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it("needs the exact secret when one is configured", () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("PROXY_SECRET", "s3cret-value")
    expect(fromProxy(h({}))).toBe(false)
    expect(fromProxy(h({ "x-proxy-secret": "wrong" }))).toBe(false)
    expect(fromProxy(h({ "x-proxy-secret": "s3cret-value" }))).toBe(true)
  })

  it("ignores the identity header without the secret, and refuses a joined value", () => {
    vi.stubEnv("PROXY_SECRET", "s3cret-value")
    const id = { "x-ashy-username": "alice" }
    expect(operatorFrom(h(id))).toBeNull()
    const ok = { ...id, "x-proxy-secret": "s3cret-value" }
    expect(operatorFrom(h(ok))).toBe("alice")
    expect(
      operatorFrom(h({ ...ok, "x-ashy-username": "evil, alice" }))
    ).toBeNull()
  })

  it("accepts strictly X-Ashy-Username (no wildcards) and ignores other headers", () => {
    vi.stubEnv("PROXY_SECRET", "s3cret-value")
    const sec = { "x-proxy-secret": "s3cret-value" }

    expect(operatorFrom(h({ ...sec, "X-Ashy-Username": "alice" }))).toBe(
      "alice"
    )
    expect(operatorFrom(h({ ...sec, "x-ashy-username": "bob" }))).toBe("bob")

    // Wildcard/alternate headers are ignored by default (cannot spoof or erase identity)
    expect(operatorFrom(h({ ...sec, "X-Auth-Username": "eve" }))).toBeNull()
    expect(
      operatorFrom(h({ ...sec, "X-mTLS-Auth-Username": "eve" }))
    ).toBeNull()
    expect(
      operatorFrom(h({ ...sec, "X-Evil-Auth-Username": "eve" }))
    ).toBeNull()
    expect(operatorFrom(h({ ...sec, "X-Auth-Groups": "admin,ops" }))).toBeNull()
    expect(operatorFrom(h({ ...sec, "Auth-Username": "eve" }))).toBeNull()
    expect(operatorFrom(h({ ...sec, "X-User": "eve" }))).toBeNull()

    // An attacker sending X-Evil-Auth-Username alongside a real X-Ashy-Username cannot erase identity
    expect(
      operatorFrom(
        h({
          ...sec,
          "X-Ashy-Username": "alice",
          "X-Evil-Auth-Username": "attacker",
        })
      )
    ).toBe("alice")
  })

  it("falls back to Anonymous when no username header is provided", () => {
    expect(DEFAULT_OPERATOR_NAME).toBe("Anonymous")
    expect(operatorName(null)).toBe("Anonymous")
    expect(operatorName(undefined)).toBe("Anonymous")
    expect(operatorName("   ")).toBe("Anonymous")
    expect(operatorName("  alice  ")).toBe("alice")
  })
})
