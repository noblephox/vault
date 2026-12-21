import { NextResponse, type NextRequest } from "next/server"

import { withCsp } from "@/lib/csp"
import { fromProxy } from "@/lib/proxy-trust"

// The panel's proxy (Next 16's middleware). Enforces access-proxy trust and
// attaches the per-request CSP nonce (lib/csp.ts).
export function proxy(request: NextRequest) {
  if (!fromProxy(request.headers)) {
    return new NextResponse("Forbidden", { status: 403 })
  }
  return withCsp(request)
}

export const config = {
  // Every rendered page; not static files, /healthz, or the /api proxy's JSON
  // (which enforces proxy trust and its own static CSP).
  matcher: "/((?!_next/static|_next/image|icon|apple-icon|healthz$|api/).*)",
}
