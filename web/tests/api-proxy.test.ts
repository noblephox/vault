// @vitest-environment node
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { GET, HEAD, POST, PUT } from "@/app/api/[...path]/route"
import { ashyMeta } from "@/lib/ashy-meta"

const params = (path: string[]) => ({ params: Promise.resolve({ path }) })
const ORIGINAL_STRIP_TRAILING = ashyMeta.stripTrailingSlash

beforeEach(() => {
  vi.stubEnv("BACKEND_URL", "http://api:8000")
  vi.stubEnv("PROXY_SECRET", "")
  vi.stubEnv("BACKEND_TOKEN", "")
})
afterEach(() => {
  ashyMeta.stripTrailingSlash = ORIGINAL_STRIP_TRAILING
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function backendReturns(response: Response) {
  const fetch = vi.fn(async () => response)
  vi.stubGlobal("fetch", fetch)
  return fetch
}

describe("/api proxy Vault route allowlist & path validation (S3-03)", () => {
  it("allows Vault API routes and blocks non-Vault routes like /api/healthz with 404", async () => {
    const fetch = backendReturns(new Response("{}"))
    for (const segs of [
      ["v1", "vault"],
      ["v1", "vault", "status"],
      ["v1", "vault", "challenge"],
      ["v1", "vault", "init"],
      ["v1", "vault", "unlock"],
      ["v1", "vault", "rekey"],
      ["v1", "vault", "revisions", "42"],
    ]) {
      const res = await GET(
        new NextRequest(`http://panel/api/${segs.join("/")}`),
        params(segs)
      )
      expect(res.status, segs.join("/")).toBe(200)
    }
    expect(fetch).toHaveBeenCalledTimes(7)

    fetch.mockClear()
    for (const blocked of [
      ["healthz"],
      ["v1", "healthz"],
      ["v1", "vault", "revisions", "abc"],
      ["v1", "vault", "unknown"],
      ["admin"],
    ]) {
      const res = await GET(
        new NextRequest(`http://panel/api/${blocked.join("/")}`),
        params(blocked)
      )
      expect(res.status, blocked.join("/")).toBe(404)
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it("rejects dot segments, malformed percent-encoding, slashes, backslashes, control chars, and empty internal segments with 400", async () => {
    const fetch = backendReturns(new Response("{}"))
    for (const bad of [
      ["v1", "vault", ".."],
      ["v1", "vault", "%2e%2e"],
      ["v1", "vault", "%252e%252e"],
      ["v1", "vault", "%ZZ"],
      ["v1", "", "vault"],
      ["", "v1", "vault"],
      ["v1", "vault", "foo/bar"],
      ["v1", "vault", "foo%2fbar"],
      ["v1", "vault", "foo\\bar"],
      ["v1", "vault", "foo\u0000bar"],
    ]) {
      const res = await GET(
        new NextRequest("http://panel/api/v1/vault/status"),
        params(bad)
      )
      expect(res.status, JSON.stringify(bad)).toBe(400)
    }
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe("/api proxy response headers (S6, S8, S3-10)", () => {
  it("drops backend Set-Cookie, security headers, and Connection-nominated hop-by-hop headers, and sets private no-store Cache-Control", async () => {
    const h = new Headers()
    h.append("set-cookie", "a=1")
    h.append("set-cookie", "b=2")
    h.set("content-security-policy", "default-src *")
    h.set("x-frame-options", "ALLOWALL")
    h.set("connection", "x-hop-secret, cache-control")
    h.set("x-hop-secret", "strip-me")
    h.set("x-custom", "kept")
    backendReturns(new Response("{}", { headers: h }))
    const res = await GET(
      new NextRequest("http://panel/api/v1/vault/status"),
      params(["v1", "vault", "status"])
    )
    expect(res.headers.getSetCookie()).toEqual([])
    expect(res.headers.get("content-security-policy")).toBeNull()
    expect(res.headers.get("x-frame-options")).toBeNull()
    expect(res.headers.get("x-hop-secret")).toBeNull()
    expect(res.headers.get("cache-control")).toBe("private, no-store")
    expect(res.headers.get("x-custom")).toBe("kept")
  })

  it("drops a redirect to another origin, rewrites one under BACKEND_URL", async () => {
    backendReturns(
      new Response(null, {
        status: 302,
        headers: { location: "http://internal-db:5432/x" },
      })
    )
    let res = await GET(
      new NextRequest("http://panel/api/v1/vault/status"),
      params(["v1", "vault", "status"])
    )
    expect(res.headers.get("location")).toBeNull()
    backendReturns(
      new Response(null, {
        status: 302,
        headers: { location: "http://api:8000/v1/vault/revisions/7" },
      })
    )
    res = await GET(
      new NextRequest("http://panel/api/v1/vault/status"),
      params(["v1", "vault", "status"])
    )
    expect(res.headers.get("location")).toBe("/api/v1/vault/revisions/7")
  })
})

describe("/api proxy request forwarding", () => {
  it("supports HEAD requests without a body", async () => {
    const fetch = backendReturns(
      new Response(null, { status: 200, headers: { "x-total": "42" } })
    )
    const res = await HEAD(
      new NextRequest("http://panel/api/v1/vault/status", { method: "HEAD" }),
      params(["v1", "vault", "status"])
    )
    expect(res.status).toBe(200)
    expect(res.headers.get("x-total")).toBe("42")
    const [, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit]
    expect(init.method).toBe("HEAD")
    expect(init.body).toBeUndefined()
  })

  it("respects stripTrailingSlash configuration", async () => {
    const fetch = backendReturns(new Response("{}"))
    ashyMeta.stripTrailingSlash = false
    await GET(
      new NextRequest("http://panel/api/v1/vault/status/"),
      params(["v1", "vault", "status", ""])
    )
    const [firstUrl] = fetch.mock.calls[0] as unknown as [URL, RequestInit]
    expect(firstUrl.href).toBe("http://api:8000/v1/vault/status/")

    ashyMeta.stripTrailingSlash = true
    await GET(
      new NextRequest("http://panel/api/v1/vault/status/"),
      params(["v1", "vault", "status", ""])
    )
    const [secondUrl] = fetch.mock.calls[1] as unknown as [URL, RequestInit]
    expect(secondUrl.href).toBe("http://api:8000/v1/vault/status")
  })

  it("strips browser cookie, x-nonce, proxy secret, incoming authorization, Connection-nominated headers, and forwards only canonical X-Forwarded-User", async () => {
    vi.stubEnv("AUTH_MODE", "headers")
    vi.stubEnv("BACKEND_TOKEN", "server-only-token")
    const fetch = backendReturns(new Response("{}"))
    const req = new NextRequest("http://panel/api/v1/vault/status", {
      headers: {
        cookie: "session=secret",
        "x-nonce": "csp-nonce-123",
        authorization: "Bearer forged-client-token",
        "x-proxy-secret": "edge-secret",
        "x-forwarded-user": "alice",
        connection: "x-client-hop, authorization, x-forwarded-user",
        "x-client-hop": "should-be-dropped",
      },
    })
    await GET(req, params(["v1", "vault", "status"]))
    const [, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit]
    const forwarded = new Headers(init.headers)
    expect(forwarded.get("cookie")).toBeNull()
    expect(forwarded.get("x-nonce")).toBeNull()
    expect(forwarded.get("x-proxy-secret")).toBeNull()
    expect(forwarded.get("x-client-hop")).toBeNull()
    // Server-injected headers survive client Connection header attacks
    expect(forwarded.get("x-forwarded-user")).toBe("alice")
    expect(forwarded.get("authorization")).toBe("Bearer server-only-token")
  })

  it("sets authorization only from BACKEND_TOKEN when configured", async () => {
    vi.stubEnv("BACKEND_TOKEN", "server-only-token")
    const fetch = backendReturns(new Response("{}"))
    const req = new NextRequest("http://panel/api/v1/vault/status", {
      headers: { authorization: "Bearer client-token" },
    })
    await GET(req, params(["v1", "vault", "status"]))
    const [, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit]
    const forwarded = new Headers(init.headers)
    expect(forwarded.get("authorization")).toBe("Bearer server-only-token")
  })
})

describe("/api proxy limits and error logging (S7, S3-04)", () => {
  it("answers 504 and logs cleanly when the backend doesn't answer in time", async () => {
    vi.useFakeTimers()
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {})
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: unknown, init: RequestInit) =>
          new Promise((_, reject) =>
            init.signal?.addEventListener("abort", () => {
              const err = new Error("aborted")
              err.name = "AbortError"
              reject(err)
            })
          )
      )
    )
    const pending = GET(
      new NextRequest("http://panel/api/v1/vault/status?token=secret"),
      params(["v1", "vault", "status"])
    )
    await vi.advanceTimersByTimeAsync(31_000)
    expect((await pending).status).toBe(504)
    expect(errorLog).toHaveBeenCalledWith(
      "[api-proxy]",
      "GET",
      "/v1/vault/status",
      "AbortError"
    )
  })

  it("answers 502 and logs cleanly when the backend is unreachable", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {})
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed")
      })
    )
    const res = await GET(
      new NextRequest("http://panel/api/v1/vault/status"),
      params(["v1", "vault", "status"])
    )
    expect(res.status).toBe(502)
    expect(errorLog).toHaveBeenCalledWith(
      "[api-proxy]",
      "GET",
      "/v1/vault/status",
      "TypeError"
    )
  })

  it("allows 12 MiB vault writes and refuses bodies over 12 MiB + 64 KiB before forwarding", async () => {
    const fetch = backendReturns(new Response("{}"))
    const okReq = new NextRequest("http://panel/api/v1/vault", {
      method: "PUT",
      headers: {
        "content-length": String(12 * 1024 * 1024),
        "sec-fetch-site": "same-origin",
      },
      body: "x",
    })
    expect((await PUT(okReq, params(["v1", "vault"]))).status).toBe(200)
    expect(fetch).toHaveBeenCalledTimes(1)

    fetch.mockClear()
    const tooBig = new NextRequest("http://panel/api/v1/vault/init", {
      method: "POST",
      headers: {
        "content-length": String(12 * 1024 * 1024 + 64 * 1024 + 1),
        "sec-fetch-site": "same-origin",
      },
      body: "x",
    })
    expect((await POST(tooBig, params(["v1", "vault", "init"]))).status).toBe(
      413
    )
    expect(fetch).not.toHaveBeenCalled()
  })
})
