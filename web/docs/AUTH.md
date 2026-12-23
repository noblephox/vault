# Authentication & Access Flows

Ashy owns **UI presentation, safe redirects, and proxy-boundary checks** — never user storage, password hashing, session signing, or access decisions. Any upstream gateway (Caddy, Nginx, Traefik, Authelia, a custom auth service, etc.) can integrate with Ashy by implementing the small HTTP contract below.

---

## 1. The four flows

| Flow | `AUTH_MODE` | How identity arrives | `/login` route | `OperatorBadge` footer |
|---|---|---|---|---|
| **Public** | `public` | None (open panel; spoofed identity headers are ignored) | Disabled (`404`) | Hidden (`footer={undefined}`) |
| **Headers** *(default)* | `headers` | Upstream authenticates (mTLS, VPN, Zero Trust) and sets `X-Ashy-Username` + `X-Proxy-Secret` | Disabled (`404`) | Display-only label (non-interactive) |
| **Proxy (single-host)** | `proxy` | Upstream `forward_auth` validates a host-only `HttpOnly` cookie and injects `X-Ashy-Username` + `X-Proxy-Secret` | Active at `/login` (`POST /_auth/login`) | Clickable account menu → **Sign out** (`POST /_auth/logout`) |
| **Proxy + Scope (SSO)** | `proxy` + `AUTH_SCOPE` | Dedicated portal (`auth.domain.com`) sets a `Domain=.domain.com` `HttpOnly` cookie; every panel under `*.domain.com` trusts the proxy's `X-Ashy-Username` | Portal serves `/login`; panels set `AUTH_LOGIN_URL=https://auth.domain.com/login` | Clickable account menu → **Sign out everywhere** |

---

## 2. Configuration

Configure defaults in `lib/ashy-meta.ts` (`ashyMeta.auth`) and override at runtime via environment variables so one Docker image works across all four flows without rebuilding.

| Env variable | `ashyMeta.auth` field | Default | Purpose |
|---|---|---|---|
| `AUTH_MODE` | `mode` | `"headers"` | `"public"`, `"headers"`, or `"proxy"` |
| `AUTH_LOGIN_URL` | `loginUrl` | `"/login"` | Login page URL used for `401` and post-logout redirects (set to `"https://auth.domain.com/login"` on panels in SSO mode) |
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

Read `getAuthConfig()` and `getOperatorName()` once in your server layout, pass `auth` to `<AshyProvider>` (enables automatic `401` → login redirects on browser `/api/*` calls), and pass the logout contract to `<OperatorBadge>`:

```tsx
import { AppShell } from "@/components/kit/app-shell"
import { AshyProvider } from "@/components/kit/ashy-context"
import { OperatorBadge } from "@/components/kit/operator"
import { kitConfig } from "@/kit.config"
import { getAuthConfig } from "@/lib/auth"
import { getOperatorName } from "@/lib/operator"

export default async function PanelLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const auth = getAuthConfig()
  const operator = auth.mode === "public" ? null : await getOperatorName()

  return (
    <AshyProvider now={new Date().toISOString()} auth={auth}>
      <AppShell
        product={kitConfig.productName}
        icon={kitConfig.icon}
        logo={kitConfig.logo}
        nav={NAV}
        footer={
          auth.mode === "public" ? undefined : (
            <OperatorBadge
              name={operator}
              logoutEndpoint={
                auth.mode === "proxy" ? auth.logoutEndpoint : undefined
              }
              allowCrossOrigin={auth.allowCrossOrigin}
              loginUrl={auth.loginUrl}
              logoutScope={auth.scope}
              logoutProduct={kitConfig.productName}
              confirmLogout={auth.confirmLogout}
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

1. **Strip** any client-supplied `X-Proxy-Secret` and `X-Ashy-Username` headers (before `forward_auth` and before `reverse_proxy`).
2. **Set** `X-Proxy-Secret: <PROXY_SECRET>` (checked in constant time by `lib/proxy-trust.ts`).
3. **Set** `X-Ashy-Username: <username>` (the single canonical identity header — wildcard `X-*-Auth-Username` headers are intentionally not accepted so proxies only need to strip one exact header name).

Ashy's `/api/[...path]` route handler strips browser `Cookie`, `Authorization`, `X-Nonce`, and `X-Proxy-Secret`, drops backend `Set-Cookie` headers, sets `Cache-Control: private, no-store`, enforces `sameOriginWrite()` CSRF checks on non-`GET`/`HEAD`/`OPTIONS` calls, and forwards `X-Ashy-Username` + server-side `Authorization: Bearer <BACKEND_TOKEN>` to `BACKEND_URL`. In non-`public` modes and on `/login`, `proxy.ts` (`lib/csp.ts`) also sets `Cache-Control: private, no-store` on HTML responses.

### B. `forward_auth` unauthenticated behavior (`proxy` & SSO)

When a request has no valid session cookie:

- **Browser navigation (`Accept` includes `text/html`, path is not `/api/*`):** return `302 Found` with `Location: /login?next=<encoded path+query>` (single-host) or `Location: https://auth.domain.com/login?next=<encoded full URL>` (scoped SSO).
- **API / XHR call (`/api/*` or `Accept: application/json`):** return `401 Unauthorized` JSON (`{ "detail": "Authentication required." }`). Never `302` redirect `fetch()` requests — `<AshyProvider auth={auth}>` handles `401` cleanly in the browser (single-flight redirect with `?expired=1` via `window.location.replace`). Reserve `401` on `/api/*` for session expiry; translate downstream `BACKEND_TOKEN` auth errors to `502`/`503` so a bad backend token never triggers a login redirect loop.

Always bypass `forward_auth` (and strip `X-Ashy-Username` + `X-Proxy-Secret`) for:
- `/login`
- `/_next/static/*`, `/logo.svg`, `/icon.svg`, `/apple-icon.png`, `/healthz`
- `/_auth/login` and `/_auth/logout` (routed directly to the auth service — Ashy's Next.js server never sees passwords). `<LoginScreen>`'s form has `method="dialog"`, so a browser whose scripts have not loaded yet sends nothing instead of putting the password in the address; give any sign-in form of your own the same line.

### C. Login & logout endpoints (`proxy` & SSO)

| Endpoint | Request | Success | Error |
|---|---|---|---|
| `POST /_auth/login` | `Content-Type: application/json`<br>`{ "username": "...", "password": "..." }` | `200 OK` (or `204`) with `Set-Cookie` and `Cache-Control: no-store` | `401 Unauthorized` `{ "detail": "Invalid username or password." }`<br>`429 Too Many Requests` (optional `Retry-After` seconds + `{ "detail": "Wait 45 seconds..." }`) |
| `POST /_auth/logout` | Same-origin `POST` (`Content-Type: application/json`, `Sec-Fetch-Site: same-origin`) | `204 No Content` (or `200`) with `Set-Cookie` (`Max-Age=0`), `Cache-Control: no-store`, + server session revocation | `4xx`/`5xx` `{ "detail": "..." }` |

**Required upstream auth-service security checks:**
- **CSRF on both `/_auth/login` and `/_auth/logout`:** require `Sec-Fetch-Site: same-origin` (with strict `Origin` fallback) on same-origin endpoints. This is especially critical in scoped SSO mode (`Domain=.domain.com`), where sibling subdomains are **same-site** so `SameSite=Lax` cookies still travel on cross-origin same-site `POST` requests. If you explicitly opt into cross-origin portal endpoints (`AUTH_ALLOW_CROSS_ORIGIN=1`), configure CORS with an exact origin allowlist and `Access-Control-Allow-Credentials: true` (never `*`).
- **No redirects on `/_auth/*`:** return JSON `2xx`/`4xx`/`5xx`, never `302` (Ashy sends `redirect: "manual"` and fails closed on redirects).
- **Caching & credentials:** send `Cache-Control: no-store` on `/_auth/*` and `/internal/verify`, rotate session IDs on login, revoke server-side sessions on logout, use constant-time credential verification, and rate-limit `/_auth/login` per IP and per account.

### D. Cookie attributes

- **Single-host `proxy`:** `Set-Cookie: __Host-ashy_session=<opaque-id>; Path=/; HttpOnly; Secure; SameSite=Lax`
- **Scoped SSO (`*.domain.com`):** `Set-Cookie: ashy_session=<opaque-id>; Domain=.domain.com; Path=/; HttpOnly; Secure; SameSite=Lax`

---

## 5. Reference Caddyfile examples

### Public (`AUTH_MODE=public`)

```caddyfile
panel.domain.com {
    reverse_proxy 127.0.0.1:3000 {
        header_up -X-Ashy-Username
        header_up -X-Proxy-Secret
    }
}
```

### Headers (`AUTH_MODE=headers`, e.g. upstream mTLS / auth module)

```caddyfile
panel.domain.com {
    # Upstream auth middleware verifies identity and sets {http.auth.user.id}
    reverse_proxy 127.0.0.1:3000 {
        header_up -X-Ashy-Username
        header_up -X-Proxy-Secret
        header_up X-Proxy-Secret {$PROXY_SECRET}
        header_up X-Ashy-Username {http.auth.user.id}
    }
}
```

### Proxy — single-host cookie (`AUTH_MODE=proxy`)

```caddyfile
panel.domain.com {
    @auth_api path /_auth/login /_auth/logout
    handle @auth_api {
        reverse_proxy 127.0.0.1:8081
    }

    @public path /login /_next/static/* /logo.svg /icon.svg /apple-icon.png /healthz
    handle @public {
        reverse_proxy 127.0.0.1:3000 {
            header_up -X-Ashy-Username
            header_up -X-Proxy-Secret
        }
    }

    handle {
        route {
            # Must run inside `route` so `request_header` strips spoofed headers
            # BEFORE `forward_auth` runs (Caddy's default order runs forward_auth first).
            request_header -X-Ashy-Username
            request_header -X-Proxy-Secret
            forward_auth 127.0.0.1:8081 {
                uri /internal/verify
                copy_headers X-Ashy-Username
            }
            reverse_proxy 127.0.0.1:3000 {
                header_up -X-Proxy-Secret
                header_up X-Proxy-Secret {$PROXY_SECRET}
            }
        }
    }
}
```

### Proxy + Scope — SSO across `*.domain.com`

**1. Auth portal (`auth.domain.com`)** runs Ashy with `AUTH_MODE=proxy` and `AUTH_SCOPE=.domain.com`:

```caddyfile
auth.domain.com {
    handle /_auth/* {
        reverse_proxy 127.0.0.1:8081
    }
    handle {
        reverse_proxy 127.0.0.1:3001 {
            header_up -X-Ashy-Username
            header_up -X-Proxy-Secret
        }
    }
}
```

**2. Each panel (`app1.domain.com`, `app2.domain.com`)** runs Ashy with `AUTH_MODE=proxy`, `AUTH_SCOPE=.domain.com`, `AUTH_LOGIN_URL=https://auth.domain.com/login`, `AUTH_LOGOUT_ENDPOINT=/_auth/logout`:

```caddyfile
app1.domain.com {
    handle /_auth/logout {
        reverse_proxy 127.0.0.1:8081
    }

    @public path /login /_next/static/* /logo.svg /icon.svg /apple-icon.png /healthz
    handle @public {
        reverse_proxy 127.0.0.1:3000 {
            header_up -X-Ashy-Username
            header_up -X-Proxy-Secret
        }
    }

    handle {
        route {
            request_header -X-Ashy-Username
            request_header -X-Proxy-Secret
            forward_auth 127.0.0.1:8081 {
                uri /internal/verify?portal=https://auth.domain.com/login
                copy_headers X-Ashy-Username
            }
            reverse_proxy 127.0.0.1:3000 {
                header_up -X-Proxy-Secret
                header_up X-Proxy-Secret {$PROXY_SECRET}
            }
        }
    }
}
```
