# Authentication & Access Flows

Ashy owns **UI presentation, safe redirects, and proxy-boundary checks** — never user storage, password hashing, session signing, or access decisions. Any upstream gateway (Caddy, Nginx, Traefik, Authelia, a custom auth service, etc.) can integrate with Ashy by implementing the small HTTP contract below.

---

## 1. The four flows

| Flow | `AUTH_MODE` | How identity arrives | `/login` route | `OperatorBadge` footer |
|---|---|---|---|---|
| **Public** | `public` | None (open panel; spoofed identity headers are ignored) | Disabled (`404`) | Hidden (`footer={undefined}`) |
| **Headers** *(default)* | `headers` | Upstream authenticates (mTLS, VPN, Zero Trust, an SSO gateway) and sets `X-Forwarded-User` + `X-Proxy-Secret`, optionally `X-Auth-Method` | Disabled (`404`) | Display-only label; **Sign out** when `X-Auth-Method: sso` ([§3](#session-sign-out-in-headers-mode)) |
| **Proxy (single-host)** | `proxy` | Upstream `forward_auth` validates a host-only `HttpOnly` cookie and injects `X-Forwarded-User` + `X-Proxy-Secret` | Active at `/login` (`POST /_auth/login`) | Clickable account menu → **Sign out** (`POST /_auth/logout`) |
| **Proxy + Scope (SSO)** | `proxy` + `AUTH_SCOPE` | Dedicated portal (`auth.domain.com`) sets a `Domain=.domain.com` `HttpOnly` cookie; every panel under `*.domain.com` trusts the proxy's `X-Forwarded-User` | Portal serves `/login`; panels set `AUTH_LOGIN_URL=https://auth.domain.com/login` | Clickable account menu → **Sign out everywhere** |

The identity header defaults to `X-Forwarded-User` (the name oauth2-proxy and Aegis use); change `ashyMeta.operatorHeader` if your proxy sends another one.

---

## 2. Configuration

Configure defaults in `lib/ashy-meta.ts` (`ashyMeta.auth`) and override at runtime via environment variables so one Docker image works across all four flows without rebuilding.

| Env variable | `ashyMeta.auth` field | Default | Purpose |
|---|---|---|---|
| `AUTH_MODE` | `mode` | `"headers"` | `"public"`, `"headers"`, or `"proxy"` |
| `AUTH_LOGIN_URL` | `loginUrl` | `"/login"` | Login page URL used for `401` and post-logout redirects in `proxy` mode (set to `"https://auth.domain.com/login"` on panels in SSO mode). In `headers` mode it is used only when set; otherwise Ashy reloads after sign-out and lets the proxy redirect |
| `AUTH_LOGIN_ENDPOINT` | `loginEndpoint` | `"/_auth/login"` | Same-origin endpoint receiving `POST { username, password }` from `<LoginScreen>` (or cross-origin portal endpoint when `AUTH_ALLOW_CROSS_ORIGIN=1`) |
| `AUTH_LOGOUT_ENDPOINT` | `logoutEndpoint` | `"/_auth/logout"` | Same-origin endpoint receiving `POST` from `<OperatorBadge>` (or cross-origin portal endpoint when `AUTH_ALLOW_CROSS_ORIGIN=1`) |
| `AUTH_ALLOW_CROSS_ORIGIN` | `allowCrossOrigin` | `false` | Opt-in to allow cross-origin `https://` `AUTH_LOGIN_ENDPOINT` / `AUTH_LOGOUT_ENDPOINT` with `credentials: "include"` and include their origins in CSP `connect-src` |
| `AUTH_SCOPE` | `scope` | *(unset)* | Parent cookie scope (e.g. `".domain.com"`). On an SSO portal, allows `https://<sub.domain.com>/...` return URLs; on panels, switches logout copy to **Sign out everywhere** |
| `AUTH_CONFIRM_LOGOUT` | `confirmLogout` | `true` if `scope` set, else `false` | Prompt with `<ConfirmDialog>` before calling `logoutEndpoint` |
| `PROXY_SECRET` | — | *(required in prod)* | Shared secret verified via `X-Proxy-Secret` in `headers` and `proxy` modes (fails closed in production unless `ALLOW_UNAUTHENTICATED_PROXY=1`) |
| `BACKEND_TOKEN` | — | *(optional)* | Server-side bearer token injected on `/api/*` and `backend()` requests |

---

## 3. Wiring a panel in Next.js

### Layout (`app/(ashy)/layout.tsx`)

Read `getAuthConfig()`, `getOperatorName()` and `getAuthMethod()` once in your server layout. Pass `auth` (with the method) to `<AshyProvider>`, which turns a `401` from `/api/*` into a fresh sign-in, and let `signOutFor()` decide whether this request gets a **Sign out** action. Backend reads in the layout go through `orNull()` (`lib/server-api.ts`): a `401` there takes nothing away, the bell's own request from the browser gets the `401` too and leads to the sign-in:

```tsx
import { AppShell } from "@/components/kit/app-shell"
import { AshyProvider } from "@/components/kit/ashy-context"
import { AshyBreadcrumb } from "@/components/kit/crumbs"
import { OperatorBadge } from "@/components/kit/operator"
import { kitConfig } from "@/kit.config"
import { getAuthConfig, signOutFor } from "@/lib/auth"
import { getAuthMethod, getOperatorName } from "@/lib/operator"

export default async function PanelLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const auth = getAuthConfig()
  const operator = auth.mode === "public" ? null : await getOperatorName()
  const method = auth.mode === "public" ? null : await getAuthMethod()
  const signOut = signOutFor(auth, method)

  return (
    <AshyProvider now={new Date().toISOString()} auth={{ ...auth, method }}>
      <AppShell
        product={kitConfig.productName}
        icon={kitConfig.icon}
        logo={kitConfig.logo}
        nav={NAV}
        breadcrumb={<AshyBreadcrumb groups={NAV} home="/" />}
        footer={
          auth.mode === "public" ? undefined : (
            <OperatorBadge
              name={operator}
              logoutEndpoint={signOut?.logoutEndpoint}
              allowCrossOrigin={signOut?.allowCrossOrigin}
              loginUrl={signOut?.loginUrl}
              afterLogout={signOut?.afterLogout}
              logoutScope={signOut?.scope}
              logoutProduct={kitConfig.productName}
              confirmLogout={signOut?.confirmLogout}
            />
          )
        }
      >
        {children}
      </AppShell>
    </AshyProvider>
  )
}
```

### Session sign-out in headers mode

Some proxies authenticate a request in more than one way: a client certificate, an API token, or an SSO session cookie (Aegis does all three). Only the session can be signed out, and only the proxy knows which one it was. It says so in `X-Auth-Method` (`mtls`, `token`, `sso`, ...), which Ashy trusts only together with a valid `X-Proxy-Secret`:

- `X-Auth-Method: sso`: `signOutFor()` returns `logoutEndpoint` (default `/_auth/logout`) and `afterLogout: "reload"`. **Sign out** POSTs to that same-origin path, which the proxy routes to its auth service, and then reloads the page. The browser is now anonymous, so the proxy sends it to its own login page, wherever that is: Ashy never needs the portal's URL. Set `AUTH_LOGIN_URL` only if your proxy answers anonymous page loads with a `401` instead of a redirect.
- Any other method (or no header): the footer stays display-only.
- `<AshyProvider auth={{ ...auth, method }}>` treats a `401` from `/api/*` during an SSO session as an expired session and reloads once (at most every 10 s, so a misbehaving backend can't cause a loop).

### A session that ends while something is typed

While a form or a dialog has unsaved changes (`useLeaveGuard`, `useCloseGuard`), a `401` never takes the page away, in either mode. The refused save says "Your session has ended. Sign in again, then save." with a **Sign in** button that opens the sign-in in a new tab: `loginUrl` in `proxy` mode, the panel's start page with an SSO session (the gateway answers it with its own sign-in). The text stays; once signed in there, Save works here. Without unsaved changes the `401` leads to the sign-in as above. In plain `headers` mode the panel knows of no sign-in, so only the sentence shows.

### Login route (`app/login/page.tsx`)

Ashy already ships [`app/login/page.tsx`](../app/login/page.tsx) wired to `getAuthConfig()` and `<LoginScreen>`:

- In `public` and `headers` modes, `/login` returns `404`.
- In single-host `proxy` mode (`AUTH_MODE=proxy`), `/login` renders `<LoginScreen>` (60px brand logo + product name above a clean card, no filler subtitle, password show/hide toggle, non-empty validation, inline `401`/`429`/expired alerts, resting submit label with continuous spinner until redirect completes).
- On a panel in SSO mode (`AUTH_MODE=proxy`, `AUTH_LOGIN_URL=https://auth.domain.com/login`), `/login` redirects to the portal with the validated `?next=` path (and preserves `?expired=1`).
- On the SSO portal itself (`auth.domain.com` with `AUTH_MODE=proxy` and `AUTH_SCOPE=.domain.com`), `/login` renders `<LoginScreen>`, validates `https://<sub.domain.com>/...` return URLs via `safeReturnUrl()`, and shows `Continuing to <host>` under the button.

---

## 4. Upstream HTTP contract (what any proxy/auth service must implement)

### A. Verified request headers (all `headers` & `proxy` requests)

Before forwarding an authenticated request to Ashy, the reverse proxy MUST:

1. **Strip** any client-supplied `X-Proxy-Secret`, `X-Forwarded-User` and `X-Auth-Method` headers (before `forward_auth` and before `reverse_proxy`).
2. **Set** `X-Proxy-Secret: <PROXY_SECRET>` (checked in constant time by `lib/proxy-trust.ts`).
3. **Set** `X-Forwarded-User: <username>` (the single canonical identity header — wildcard `X-*-User` headers are intentionally not accepted so proxies only need to strip one exact header name).
4. **Optionally set** `X-Auth-Method: <method>`; `sso` marks a session the operator can sign out of ([§3](#session-sign-out-in-headers-mode)).

> **Caddy:** strip with `request_header -Name` as its own step, never with `header_up -Name` in the same block that sets `header_up Name value`. Caddy applies a block's deletes *after* its sets, so that pair silently removes the header you just set.

Ashy's `/api/[...path]` route handler strips browser `Cookie`, `Authorization`, `X-Nonce`, and `X-Proxy-Secret`, drops backend `Set-Cookie` headers, sets `Cache-Control: private, no-store`, enforces `sameOriginWrite()` CSRF checks on non-`GET`/`HEAD`/`OPTIONS` calls, and forwards the verified `X-Forwarded-User` (and `X-Auth-Method`) + server-side `Authorization: Bearer <BACKEND_TOKEN>` to `BACKEND_URL`. In non-`public` modes and on `/login`, `proxy.ts` (`lib/csp.ts`) also sets `Cache-Control: private, no-store` on HTML responses.

### B. `forward_auth` unauthenticated behavior (`proxy` & SSO)

When a request has no valid session cookie:

- **Browser navigation (`Accept` includes `text/html`, path is not `/api/*`):** return `302 Found` with `Location: /login?next=<encoded path+query>` (single-host) or `Location: https://auth.domain.com/login?next=<encoded full URL>` (scoped SSO).
- **API / XHR call (`/api/*` or `Accept: application/json`):** return `401 Unauthorized` JSON (`{ "detail": "Authentication required." }`). Never `302` redirect `fetch()` requests — `<AshyProvider auth={auth}>` handles `401` cleanly in the browser (single-flight redirect with `?expired=1` via `window.location.replace`, held back [while something is typed](#a-session-that-ends-while-something-is-typed)). Reserve `401` on `/api/*` for session expiry; translate downstream `BACKEND_TOKEN` auth errors to `502`/`503` so a bad backend token never triggers a login redirect loop.

In `proxy` mode, always bypass `forward_auth` (identity headers are still stripped) for:
- `/login`
- `/_next/static/*`, `/logo.svg`, `/icon.svg`, `/apple-icon.png`, `/healthz`
- `/_auth/login` and `/_auth/logout` (routed directly to the auth service — Ashy's Next.js server never sees passwords). `<LoginScreen>`'s form has `method="dialog"`, so a browser whose scripts have not loaded yet sends nothing instead of putting the password in the address; give any sign-in form of your own the same line.

### C. Login & logout endpoints (`proxy` & SSO)

| Endpoint | Request | Success | Error |
|---|---|---|---|
| `POST /_auth/login` | `Content-Type: application/json`<br>`{ "username": "...", "password": "..." }` | `200 OK` (or `204`) with `Set-Cookie` and `Cache-Control: no-store` | `401 Unauthorized` `{ "detail": "Invalid username or password." }`<br>`429 Too Many Requests` (optional `Retry-After` seconds + `{ "detail": "Wait 45 seconds..." }`) |
| `POST /_auth/logout` | Same-origin `POST` (`Content-Type: application/json`, `Sec-Fetch-Site: same-origin`) | `204 No Content` (or `200`) with `Set-Cookie` (`Max-Age=0`), `Cache-Control: no-store`, + server session revocation | `4xx`/`5xx` `{ "detail": "..." }` |

`<LoginScreen>` shows the service's own text as sent. When an answer has none (an empty body, a proxy's HTML page, JSON without a message), it never shows the bare status line: a `401` is the title alone ("Invalid credentials"), a `429` adds "Wait 60 seconds and try again." when `Retry-After` gives seconds, and anything else says "The authentication service answered 503."

**Required upstream auth-service security checks:**
- **CSRF on both `/_auth/login` and `/_auth/logout`:** require `Sec-Fetch-Site: same-origin` (with strict `Origin` fallback) on same-origin endpoints. This is especially critical in scoped SSO mode (`Domain=.domain.com`), where sibling subdomains are **same-site** so `SameSite=Lax` cookies still travel on cross-origin same-site `POST` requests. If you explicitly opt into cross-origin portal endpoints (`AUTH_ALLOW_CROSS_ORIGIN=1`), configure CORS with an exact origin allowlist and `Access-Control-Allow-Credentials: true` (never `*`).
- **No redirects on `/_auth/*`:** return JSON `2xx`/`4xx`/`5xx`, never `302` (Ashy sends `redirect: "manual"` and fails closed on redirects).
- **Caching & credentials:** send `Cache-Control: no-store` on `/_auth/*` and `/internal/verify`, rotate session IDs on login, revoke server-side sessions on logout, use constant-time credential verification, and rate-limit `/_auth/login` per IP and per account.

### D. Cookie attributes

- **Single-host `proxy`:** `Set-Cookie: __Host-ashy_session=<opaque-id>; Path=/; HttpOnly; Secure; SameSite=Lax`
- **Scoped SSO (`*.domain.com`):** `Set-Cookie: ashy_session=<opaque-id>; Domain=.domain.com; Path=/; HttpOnly; Secure; SameSite=Lax`

---

## 5. Reference Caddyfile examples

Every example strips the identity headers first, in a `request_header` step of their own (Caddy runs `request_header` before `handle`, `forward_auth` and `reverse_proxy`), and only *sets* headers inside `reverse_proxy`.

### Public (`AUTH_MODE=public`)

```caddyfile
panel.domain.com {
    request_header -X-Forwarded-User
    request_header -X-Auth-Method
    request_header -X-Proxy-Secret
    reverse_proxy 127.0.0.1:3000
}
```

### Headers (`AUTH_MODE=headers`, e.g. upstream mTLS / auth module)

```caddyfile
panel.domain.com {
    request_header -X-Forwarded-User
    request_header -X-Auth-Method
    request_header -X-Proxy-Secret

    # Upstream auth middleware verifies identity and sets {http.auth.user.id}
    reverse_proxy 127.0.0.1:3000 {
        header_up X-Proxy-Secret {$PROXY_SECRET}
        header_up X-Forwarded-User {http.auth.user.id}
    }
}
```

### Headers with an SSO gateway (`AUTH_MODE=headers`, sign-out per request)

The gateway's `/internal/verify` answers `200` with `X-Forwarded-User` and `X-Auth-Method`, or redirects an anonymous browser to its login portal. The panel needs no login or logout URLs.

```caddyfile
app1.domain.com {
    request_header -X-Forwarded-User
    request_header -X-Auth-Method
    request_header -X-Proxy-Secret

    handle /_auth/logout {
        reverse_proxy 127.0.0.1:8081
    }

    handle {
        forward_auth 127.0.0.1:8081 {
            uri /internal/verify
            copy_headers X-Forwarded-User X-Auth-Method
        }
        reverse_proxy 127.0.0.1:3000 {
            header_up X-Proxy-Secret {$PROXY_SECRET}
        }
    }
}
```

### Proxy — single-host cookie (`AUTH_MODE=proxy`)

```caddyfile
panel.domain.com {
    request_header -X-Forwarded-User
    request_header -X-Auth-Method
    request_header -X-Proxy-Secret

    @auth_api path /_auth/login /_auth/logout
    handle @auth_api {
        reverse_proxy 127.0.0.1:8081
    }

    @public path /login /_next/static/* /logo.svg /icon.svg /apple-icon.png /healthz
    handle @public {
        reverse_proxy 127.0.0.1:3000 {
            header_up X-Proxy-Secret {$PROXY_SECRET}
        }
    }

    handle {
        forward_auth 127.0.0.1:8081 {
            uri /internal/verify
            copy_headers X-Forwarded-User
        }
        reverse_proxy 127.0.0.1:3000 {
            header_up X-Proxy-Secret {$PROXY_SECRET}
        }
    }
}
```

### Proxy + Scope — SSO across `*.domain.com`

**1. Auth portal (`auth.domain.com`)** runs Ashy with `AUTH_MODE=proxy` and `AUTH_SCOPE=.domain.com`:

```caddyfile
auth.domain.com {
    request_header -X-Forwarded-User
    request_header -X-Auth-Method
    request_header -X-Proxy-Secret

    handle /_auth/* {
        reverse_proxy 127.0.0.1:8081
    }
    handle {
        reverse_proxy 127.0.0.1:3001 {
            header_up X-Proxy-Secret {$PROXY_SECRET}
        }
    }
}
```

**2. Each panel (`app1.domain.com`, `app2.domain.com`)** runs Ashy with `AUTH_MODE=proxy`, `AUTH_SCOPE=.domain.com`, `AUTH_LOGIN_URL=https://auth.domain.com/login`, `AUTH_LOGOUT_ENDPOINT=/_auth/logout`:

```caddyfile
app1.domain.com {
    request_header -X-Forwarded-User
    request_header -X-Auth-Method
    request_header -X-Proxy-Secret

    handle /_auth/logout {
        reverse_proxy 127.0.0.1:8081
    }

    @public path /login /_next/static/* /logo.svg /icon.svg /apple-icon.png /healthz
    handle @public {
        reverse_proxy 127.0.0.1:3000 {
            header_up X-Proxy-Secret {$PROXY_SECRET}
        }
    }

    handle {
        forward_auth 127.0.0.1:8081 {
            uri /internal/verify?portal=https://auth.domain.com/login
            copy_headers X-Forwarded-User
        }
        reverse_proxy 127.0.0.1:3000 {
            header_up X-Proxy-Secret {$PROXY_SECRET}
        }
    }
}
```
