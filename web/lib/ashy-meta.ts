/**
 * Canonical username header injected by the upstream auth proxy
 * (`X-Forwarded-User`, the name oauth2-proxy and Aegis use).
 * Wildcard header patterns are intentionally not accepted so reverse proxies
 * can strip the exact header name cleanly before setting it.
 * Groups are intentionally NOT checked by default (opt-in per project).
 */
export const CANONICAL_OPERATOR_HEADER = "X-Forwarded-User"

/**
 * How the proxy authenticated this request (`sso`, `mtls`, `token`, ...).
 * Optional: when it says `sso`, the operator has a session that can be
 * signed out, so `headers` mode offers Sign out (docs/AUTH.md).
 */
export const AUTH_METHOD_HEADER = "X-Auth-Method"

/** Fallback display label when no username header is provided. */
export const DEFAULT_OPERATOR_NAME = "Anonymous"

/**
 * Panel authentication integration mode (upstream owns verification):
 * - `"public"`: open panel, no login UI or identity header required.
 * - `"headers"`: upstream authenticates and injects `X-Forwarded-User` (+ `X-Proxy-Secret`,
 *   and optionally `X-Auth-Method`; `sso` enables Sign out).
 * - `"proxy"`: upstream `forward_auth` cookie flow (single-host or scoped `*.domain.com` SSO)
 *   paired with Ashy's `/login` UI and `OperatorBadge` sign-out.
 */
export type AuthMode = "public" | "headers" | "proxy"

export type AuthConfig = {
  mode: AuthMode
  /** Same-origin or portal endpoint receiving `POST { username, password }` (default `"/_auth/login"`). */
  loginEndpoint?: string
  /** Same-origin or portal endpoint receiving `POST` to clear the session (default `"/_auth/logout"`). */
  logoutEndpoint?: string
  /** Login screen URL for 401/logout redirects (default `"/login"`, or `"https://auth.domain.com/login"`). */
  loginUrl?: string
  /** Optional parent cookie scope for SSO portals (e.g. `".domain.com"`). */
  scope?: string
  /** Ask for confirmation via `ConfirmDialog` before signing out. */
  confirmLogout?: boolean
  /**
   * Allow cross-origin `https://` auth endpoints (`loginEndpoint` / `logoutEndpoint`)
   * with `credentials: "include"` and include their origins in CSP `connect-src`.
   * Disabled by default; keep same-origin endpoints proxied per host unless needed.
   */
  allowCrossOrigin?: boolean
}

/**
 * Pure, server-safe panel metadata: zero React or icon imports so server route
 * handlers, formatters, and utilities never pull UI packages into their graph.
 *
 * `kit.config.ts` spreads `ashyMeta` and adds the React `icon` component.
 */
export type AshyMeta = {
  /** The product's name, spelled as everywhere else. One line in the sidebar. */
  productName: string
  /** One sentence for `metadata.description`. */
  description: string
  numbers: {
    /** BCP 47 locale for digits, decimals and compact notation. */
    locale: string
    /**
     * The thousands separator. `null` keeps the locale's own (en-US: "2,870");
     * " " (narrow no-break space) gives "2 870" and never wraps.
     */
    groupSeparator: string | null
  }
  /**
   * Canonical request header for the authenticated username (default
   * `X-Forwarded-User`). At runtime `lib/operator.ts` accepts ONLY this exact
   * header name (no wildcards), falling back to `"Anonymous"` when absent.
   * Group headers are opt-in only.
   */
  operatorHeader: string
  /** Header telling how the request was authenticated (default `X-Auth-Method`). */
  authMethodHeader?: string
  /** Optional auth integration mode and endpoints (`public`, `headers`, `proxy`, or `proxy` + `scope`). */
  auth?: AuthConfig
  /**
   * How long the `/api` proxy and server backend helper wait for the backend
   * to start answering, in ms (default 30 000). Keep it under the browser's 60 s.
   */
  apiTimeoutMs?: number
  /**
   * Strip trailing slashes before forwarding `/api/*` requests to `BACKEND_URL`.
   * Defaults to `false` so backends that expect trailing slashes (e.g. Django/DRF)
   * work out of the box; set `true` for backends that redirect them (e.g. FastAPI).
   */
  stripTrailingSlash?: boolean
  /** Mode of a first visit on a device not set to dark (`light`, `dark`). */
  defaultMode?: string
  /** Default accent (`ash`, `flamingo`, `coral`, `papaya`, `marigold`, `citron`, `kiwi`, `mint`, `lagoon`, `glacier`, `sky`, `cornflower`, `periwinkle`, `lavender`; see docs/COLOR.md). */
  defaultTheme?: string
  /** Default base, the neutral tint (`graphite`, `clay`, `sand`, `moss`, `mist`, `steel`, `dusk`, `heather`). */
  defaultGray?: string
  /** Default contrast level (`crisp`, `balanced`, `soft`). */
  defaultContrast?: string
  /** Optional brand colors for the product tile and glyph. */
  brand?: {
    tile: string
    glyph: string
  }
}

export const ashyMeta: AshyMeta = {
  productName: "Vault",
  description: "Zero-knowledge encrypted credentials and TOTP vault.",
  numbers: { locale: "en-US", groupSeparator: null },
  operatorHeader: CANONICAL_OPERATOR_HEADER,
  auth: { mode: "public" },
  defaultMode: "light",
  defaultTheme: "ash",
  defaultGray: "graphite",
  defaultContrast: "balanced",
  stripTrailingSlash: true,
}
