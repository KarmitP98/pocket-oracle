# Plan: Device auth, HTTPS, and Home Assistant webhook push

Status: **planned, not implemented.** Branch: `feat/lan-api` (builds on the uncommitted LAN API work).
Orchestration follows `~/.claude/rules/orchestration.md`: Planner → Questioner → parallel Executors →
Reviewer → Documentation, with a User agent reporting progress throughout.

---

## 1. Context

LAN mode (`LAN=1`, `start.ps1 -Lan`) currently exposes `/api/v1` (GET, SSE stream, POST actions) to the
whole network with `AUTH_MODE=none`. That has three problems:

1. **No access control.** Any device on the Wi-Fi can read window titles, git state and pending AI asks,
   and can approve AI permission prompts through `/decide`, which amounts to running commands on the laptop.
2. **No transport security.** On plain HTTP, anyone who knows the Wi-Fi password can sniff traffic (WPA2)
   or intercept it by ARP spoofing (any Wi-Fi type). Tokens would leak too.
3. **Home Assistant polls.** The `ha/` package polls every 15–60 s and needs an inbound port on the laptop.

Goals:

- **Auth:** per-device tokens with scopes, created on the laptop, revocable live.
- **HTTPS:** an optional TLS listener for LAN clients, using a local CA made with built-in Windows tools.
- **HA push:** the server POSTs state to an HA webhook, so HA reads need no inbound port and update in
  near real time.
- **Unchanged:** the phone over USB (`adb reverse` → `127.0.0.1:8080`), the local AI hooks, `?demo=1`, zero
  npm dependencies, and no build step.

## 2. Prerequisites (before Phase 1)

- [ ] Commit the LAN API work already in the tree (`src/events.js`, `src/auth.js`, `src/router.js`,
      `src/routes/stream.js`, the laptop/skills caches, `docs/API.md`, `CLAUDE.md`, `start.ps1`).
- [ ] Decide on the other uncommitted work in the tree: `ha/`, `public/dashboard.html`,
      `public/js/dashboard.js`, `public/css/dashboard.css`, the `/dashboard` route in
      `src/routes/static.js`, and the `DESIGN_GUIDE.md` / `design-showcase.html` edits. This plan
      touches `ha/` and `public/js/dashboard.js`, so that work must be committed first, or its owner
      must agree to these changes.

## 3. Target design

### 3.1 Trust model

| Caller | How it is recognised | Gets |
|---|---|---|
| Loopback (phone via adb, local hooks, local browser) | `req.socket.remoteAddress` is 127.0.0.1 / ::1 | All scopes, no token (unchanged behaviour) |
| LAN device with a valid token | `Authorization: Bearer po_…`, or a stream ticket | Only the scopes in its device record |
| LAN device without a token | – | `GET /api/v1` discovery and static files only; everything else 401 |
| Home Assistant (push) | Server → HA, outbound only | Nothing inbound unless HA also uses controls (then: a `control`-only token) |

### 3.2 Scopes

| Scope | Routes / topics |
|---|---|
| `read` | `GET /data`, `/context` (asks redacted), `/laptop`, `/skills`, `/context-events`, `POST /stream-ticket`, `/stream` topics `context`, `usage`, `laptop` |
| `control` | `POST /volume`, `/media`, `/seek`, `/device`, `/open-taskmgr`, `/close-window`, `/relogin`, `/run-skill`, `/commit-close` |
| `asks` | `/stream` topic `asks`, the unredacted `ask` / `askWaiting` in `context`, `POST /answer`, `/decide` |
| (loopback only) | `/question`, `/permission`, `/question-clear`, `/claude-status`, `/agy-status`, `/agy-activity` (`local: true`, unchanged) |

**Rule: the `asks` scope only works over TLS or loopback.** On a plain-HTTP LAN connection the server
drops `asks` from the device's effective scopes (`req.socket.encrypted` is false), so approving prompts is
never possible over an unencrypted link. There is no override flag.

**Redaction:** for callers without `asks`, the `context` payload has `ask: null` and `askWaiting: 0`.
`windowTitle` stays in `read` (see Q3 in §4).

### 3.3 Tokens and the device store

- **Token format:** `po_` + base64url(32 random bytes), from `crypto.randomBytes`. The prefix makes
  leaked tokens easy for secret scanners to spot.
- **Store:** `.devices.json` at the repo root, gitignored:
  ```json
  { "version": 1, "devices": [
    { "id": "d_8f2c", "name": "Kitchen tablet", "hash": "<sha256 hex>", "scopes": ["read","control"],
      "createdAt": "…", "lastSeenAt": "…", "lastSeenIp": "10.0.0.42" } ] }
  ```
  Only the SHA-256 hash of each token is stored. Tokens are high-entropy, so a plain hash is enough and
  no KDF is needed.
- **Lookup:** a `Map(hash → device)`. The presented token is hashed and looked up. The hash comparison
  is constant-time by construction, so no secret-dependent string compare happens.
- **CLI** (`scripts/devices.js`, its own process):
  `add "<name>" --scopes read,control` prints the token **once**. `list` shows names, scopes and last
  seen, never hashes. `revoke "<name>|<id>"` removes a device. `rotate "<name>"` issues a new token and
  invalidates the old one. Writes are atomic (temp file + rename).
- **Live reload:** the server watches `.devices.json` with `fs.watchFile` (1 s interval) and rebuilds the
  map. Devices that were removed or rotated have their open streams closed immediately
  (`events.closeDevice(id)`).
- **Last seen:** updated in memory per request and flushed to disk at most every 60 s, only if changed.

### 3.4 Stream tickets (for browser `EventSource`)

- `POST /api/v1/stream-ticket` (scope `read`, Bearer) returns `{ "ticket": "<32 random bytes b64url>", "expiresIn": 30 }`.
- `GET /api/v1/stream?ticket=…` accepts the ticket once, within 30 s. The connection is bound to that
  device and its scopes at that moment.
- Tickets live in an in-memory `Map`, and expired ones are swept every 30 s.
- Non-browser clients can send `Authorization: Bearer` straight to `/stream`.
- `docs/API.md` gets a reconnect wrapper: on `error`, close, fetch a new ticket, reopen with backoff.

### 3.5 Failure handling

- Missing or invalid credentials → `401` with `WWW-Authenticate: Bearer realm="pocket-oracle"`.
- A valid token without the needed scope → `403`.
- More than 10 failed auth attempts per IP per minute → `429` with `Retry-After`. The counter lives in
  memory with a sliding window.
- Log one line per failure: IP and reason, never the token. Log one line per new device IP.

### 3.6 HTTPS

- **Certificates** (`scripts/make-cert.ps1`, built-in PowerShell PKI cmdlets, no OpenSSL):
  1. Create a **local CA** with `New-SelfSignedCertificate` (`-KeyUsage CertSign`, basic constraints
     CA=true, 10-year life) in `Cert:\CurrentUser\My`. Its private key is non-exportable and never
     leaves the Windows store.
  2. Create a **server certificate** signed by that CA (`-Signer`, 1-year life). Its SANs are the
     machine's hostname, `<hostname>.local`, `localhost`, and every current non-virtual IPv4 address (or
     the `-Ip` values passed in).
  3. Export to `.tls/` (gitignored): `server.pfx` plus `server.pass` (random passphrase, readable only by
     the current user via `icacls`), `ca.cer` (DER, for Android/Windows), `ca.pem` (for curl, Python and
     iOS), and `fingerprint.txt` (SHA-256 of the server certificate, for pinning).
  4. `-Renew` reissues only the server certificate, for example when the IP changes. Clients that
     trusted the CA keep working.
- **Server** (`src/tls.js`): loads the PFX into `https.createServer({ pfx, passphrase }, handle)`. Watches
  `server.pfx` and calls `server.setSecureContext()` on change, so renewing needs no restart. Warns at
  startup if the certificate expires within 30 days or its SANs don't include a current LAN IP.
- **Listeners** (`src/app.js`):

  | Mode | Listeners |
  |---|---|
  | default | HTTP `127.0.0.1:8080` |
  | `LAN=1` | HTTP `0.0.0.0:8080` |
  | `LAN=1 HTTPS=1` | HTTP `127.0.0.1:8080` (phone + hooks) **and** HTTPS `0.0.0.0:8443` (LAN). Plain HTTP is no longer on the LAN. |

  The phone and hooks keep using `http://127.0.0.1:8080`, so no hook installer re-run is needed.
- **TLS settings:** `minVersion: 'TLSv1.2'`, Node's default cipher suites. Add an HSTS header on HTTPS
  responses only (`max-age=31536000`, no `includeSubDomains`).
- **Clients:**
  - Browsers / Android: install `ca.cer` once (Android: Settings → Security → Install certificate → CA).
  - curl: `--cacert .tls/ca.pem`.
  - Python: `verify="ca.pem"`.
  - Custom apps: pin `fingerprint.txt`.
  - HA: see §3.7.

### 3.7 Home Assistant webhook push

- **Server module** `src/integrations/ha-push.js`, enabled by `HA_WEBHOOK_URL`:

  | Env | Default | Purpose |
  |---|---|---|
  | `HA_WEBHOOK_URL` | unset (off) | `http(s)://homeassistant.local:8123/api/webhook/<id>` |
  | `HA_PUSH_MIN_MS` | `5000` | At most one push per interval (trailing, coalesced) |
  | `HA_PUSH_HEARTBEAT_MS` | `60000` | Push even if nothing changed, so HA can detect a dead server |
  | `HA_CA_FILE` | unset | CA bundle if HA serves self-signed HTTPS |

- **Subscribing:** it registers an internal subscriber on the event hub for `usage`, `context` and `laptop`.
  This needs a new `events.subscribeInternal(topics, fn)`; internal subscribers count toward
  `onFirst`/`onLast`, so the laptop sampler runs while push is enabled.
- **Payload:** one combined, versioned JSON object, so every HA sensor updates from any push:
  ```json
  { "v": 1, "at": "<iso>", "instance": "<INSTANCE_ID>",
    "usage": { …same as GET /data… },
    "context": { …GET /context minus windowTitle, ask, windowId… , "askPending": true },
    "laptop": { …GET /laptop… } }
  ```
  Window titles and ask contents are never pushed (matching the current `ha/` README). Asks are reduced
  to a boolean.
- **Delivery:** `http`/`https` stdlib POST, 5 s timeout, `Content-Type: application/json`. On failure,
  exponential backoff (5 s → 5 min cap) that always sends the *latest* state and never queues stale
  ones. Log the host only, never the full URL (the webhook ID is the secret).
- **No inbound port:** HA reads work with the server on loopback only. LAN mode is needed only if HA also
  uses the control buttons.
- **HA side** (`ha/packages/pocket_oracle_push.yaml`): trigger-based template sensors on
  `trigger: webhook` (`allowed_methods: [POST]`, `local_only: true`, `webhook_id: !secret
  pocket_oracle_webhook_id`). They use the **same entity names and `unique_id`s** as the polling
  package `pocket_oracle.yaml`, so `dashboards/laptop.yaml` works with either. The README says to load
  one of the two, not both. It also adds `sensor.pocket_oracle_last_push` and
  `binary_sensor.pocket_oracle_online` (last push < 3 min ago).
- **HA controls** (`pocket_oracle_controls.yaml`): add `headers: { Authorization: !secret
  pocket_oracle_auth }` (secret value `"Bearer po_…"`, token scope `control` only). For an HTTPS URL
  add `verify_ssl: false`, because HA's `rest_command` can't trust a custom CA. Document the trade-off:
  encrypted against sniffing, not against an active man in the middle. The token is control-only, so a
  leak can press buttons but read nothing.

### 3.8 Defaults and config

| Env | Default | Notes |
|---|---|---|
| `AUTH_MODE` | `none` on loopback, **`token` when `LAN=1`** | `none` with LAN stays possible but logs the warning every start |
| `HTTPS` | off | `1` = HTTPS listener on `HTTPS_PORT` (needs `.tls/`) |
| `HTTPS_PORT` | `8443` | |
| `TLS_DIR` | `.tls` | |
| `DEVICES_FILE` | `.devices.json` | |
| `HA_*` | see §3.7 | |

`start.ps1` gets `-Https` (sets `HTTPS=1`, implies `-Lan`), and fails early with a hint if `.tls/server.pfx`
is missing. `.gitignore` gets `.devices.json` and `.tls/`.

## 4. Phase 0: Planning and clarification (Planner: Opus 5.5 high; Questioner: Opus 5.5 medium)

The Planner owns this document. The Questioner resolves these questions with the user before any executor
starts; each has a recommended default that is used if the user has no preference.

| # | Question | Recommended default |
|---|---|---|
| Q1 | Should loopback stay token-free? | Yes, so the phone and hooks keep working unchanged |
| Q2 | Should `asks` over plain HTTP be blocked outright, or allowed with an explicit flag? | Blocked, with no flag |
| Q3 | Should `windowTitle` need its own scope (`read:titles`)? | No: part of `read`, but never pushed to HA |
| Q4 | Does `/dashboard` (LAN browser page) need pairing UI? | Yes: token via URL fragment, stored in `localStorage`; minimal "not paired" state using existing design tokens |
| Q5 | When HTTPS is on, should plain HTTP still be on the LAN? | No: loopback only |
| Q6 | Push or poll as the default HA package? | Push, with polling kept as the alternative |
| Q7 | Pairing by CLI only, or also approve-on-phone? | CLI only for now |

Exit criteria: all questions answered, §3 updated to match, interface contracts (§5) frozen.

## 5. Interface contracts (frozen before Phase 2, so executors can work in parallel)

```js
// src/auth.js
authorize(req, route, query) -> { ok: true, principal } | { ok: false, code, headers? }
// principal = { kind: 'local'|'device', deviceId|null, name, scopes: Set<string>, tls: boolean }
// Effective scopes already have 'asks' removed when !tls && kind === 'device'.

// src/auth/devices.js
load(); byTokenHash(hashHex) -> device|null; touch(deviceId, ip); onChange(fn(removedIds[]));
addDevice(name, scopes) -> { device, token }; removeDevice(nameOrId); rotate(nameOrId) -> token; list()

// src/auth/tickets.js
issue(principal) -> { ticket, expiresIn }; redeem(ticket) -> principal|null

// src/auth/ratelimit.js
allowAttempt(ip) -> boolean; recordFailure(ip)

// route entries gain:  scope: 'read'|'control'|'asks'  (absent = public, e.g. discovery/static)
// router sets req.principal before calling route.handler(req, res, query)

// src/events.js
register(name, snapshot, { onFirst, onLast, scope, redact(payload, principal) })
subscribe(req, res, topics, named, principal)   // filters topics by scope, applies redact per client
subscribeInternal(topics, fn(topic, payload)) -> unsubscribe
closeDevice(deviceId)
// Dedupe keys on the redacted JSON per variant (two variants max: with / without asks).

// src/tls.js
createTlsServer(handle) -> https.Server | null    // null + log when HTTPS off or certs missing

// src/integrations/ha-push.js
start()   // no-op unless HA_WEBHOOK_URL is set
```

## 6. Phase 1: Foundations (1 Executor, Sonnet 5.5 medium; sequential, small)

Shared files that every track depends on. Done first so the Phase 2 tracks never edit the same file.

- `src/config.js`: add every env key from §3.8 and derive the `AUTH_MODE` default from LAN.
- `.gitignore`: add `.devices.json` and `.tls/`.
- `src/app.js`: add the listener matrix (§3.6) with calls to `require('./tls').createTlsServer` and
  `require('./integrations/ha-push').start()`, against **stub modules** that return `null` / no-op.
  Phase 2 fills in the stubs.
- `src/auth.js`: change the signature to the §5 contract. In `none` mode, return the loopback/all-scopes
  principal for everyone, so behaviour is unchanged.
- Route files (`src/routes/actions.js`, `asks.js`, `status.js`, `stream.js`): add the `scope` fields per
  §3.2. Nothing reads them yet.

Exit: the server starts in all three modes with behaviour identical to today. Reviewer smoke check (curl on
loopback, phone UI, `?demo=1`).

## 7. Phase 2: Parallel executors (Sonnet 5.5 medium each)

Each track owns its files exclusively. Each executor reports to the Reviewer when done.

### E1: Auth core
Files: `src/auth.js`, `src/auth/devices.js`, `src/auth/tickets.js`, `src/auth/ratelimit.js`, `scripts/devices.js`.
- Implement §3.3–3.5 against the §5 contracts.
- `token` mode: loopback → local principal; Bearer → hash lookup; `?ticket=` accepted **only** for
  `GET /stream`; apply the TLS rule for `asks`; enforce the rate limit before the lookup.
- CLI: `add | list | revoke | rotate`, atomic writes, prints the token once with a hint on how to use it.

### E2: Router, event hub, routes
Files: `src/router.js`, `src/events.js`, `src/routes/status.js`, `src/routes/stream.js`.
- Router: call `authorize`, set `req.principal`, check `route.scope` against the principal's scopes
  (401 vs 403), and pass `WWW-Authenticate` / `Retry-After` headers through. Discovery shows each
  route's `scope` and the server's `auth` mode.
- Add the `POST /stream-ticket` route.
- Event hub: per-client principal, topic scope filtering, `redact` with per-variant dedupe,
  `subscribeInternal`, `closeDevice`.
- `status.js`: `context` redaction for callers without `asks` (both `GET /context` and the topic), with
  `scope` set on each topic registration.

### E3: HTTPS
Files: `scripts/make-cert.ps1`, `src/tls.js`, `start.ps1`.
- Implement §3.6: CA + server certificate, exports, `-Renew`, icacls on the passphrase file.
- `tls.js`: load, hot reload, expiry and SAN warnings, TLS options, HSTS on HTTPS responses only.
- `start.ps1`: `-Https` switch and the missing-certificate check.

### E4: HA push (server side)
Files: `src/integrations/ha-push.js`.
- Implement §3.7: internal subscription, payload shaping and redaction, coalescing, heartbeat,
  backoff, `HA_CA_FILE`, host-only logging.

### E5: HA package
Files: `ha/packages/pocket_oracle_push.yaml` (new), `ha/packages/pocket_oracle_controls.yaml`,
`ha/secrets.example.yaml`.
- Write the push sensors with the same `unique_id`s as `pocket_oracle.yaml`, plus `last_push` / `online`.
- Add the `Authorization` header to the controls, and an HTTPS URL variant with `verify_ssl: false`.
- New secrets: `pocket_oracle_webhook_id`, `pocket_oracle_auth`.

### E6: `/dashboard` page pairing (only if Q4 = yes)
Files: `public/js/dashboard.js` (plus CSS only if the guide requires it).
- **Design gate:** read `DESIGN_GUIDE.md` in full first and use existing tokens and components only.
- Pairing: read `#token=` once, store it in `localStorage`, `history.replaceState` to strip the
  fragment, send `Authorization: Bearer` on every fetch, show a "Not paired" state on 401.
- `?demo=1` must still render.

## 8. Phase 3: Review and test (Reviewer: Sonnet 5.5 high)

There is no test suite. The Reviewer runs scratch scripts (Node stdlib, PowerShell, curl) against test
servers on spare ports and gives feedback until every row passes. Failing tracks go back to their
executor with a concrete fix.

| # | Area | Check | Expected |
|---|---|---|---|
| T1 | Regression | Default mode: phone UI, `/context-events`, hooks (`/question` round trip), `?demo=1` | Unchanged |
| T2 | Auth | LAN, no token: `/api/v1` / `/data` / `/stream` | 200 / 401 / 401 |
| T3 | Auth | `read` token: GET data ✓, POST `/volume` | 200 / 403 |
| T4 | Auth | `control` token without `read`: GET `/data` | 403 |
| T5 | Scopes | `read` token on `/context` and the stream `context` topic while an ask is pending | `ask: null`, `askWaiting: 0`; no `asks` events |
| T6 | TLS rule | `asks` token over plain-HTTP LAN: `/decide`, `asks` topic | 403 / topic omitted |
| T7 | TLS rule | `asks` token over HTTPS: full ask round trip via LAN `/decide` | Hook receives the decision |
| T8 | Tickets | Ticket reuse, ticket after 30 s, ticket on a non-stream route | 401 each |
| T9 | Revocation | `devices.js revoke` while the device is streaming | Stream closes within ~1 s; next request 401 |
| T10 | Rotation | Old token after `rotate` | 401; new token works |
| T11 | Rate limit | 11 bad tokens in a minute from one IP | 11th → 429 with `Retry-After`; loopback unaffected |
| T12 | Secrets | grep logs, `.devices.json`, discovery output for tokens / webhook IDs | None found |
| T13 | HTTPS | `curl --cacert ca.pem https://<ip>:8443/api/v1`; without `--cacert` | OK / TLS error |
| T14 | HTTPS | HTTPS on: plain HTTP to `<ip>:8080` | Connection refused (loopback only) |
| T15 | HTTPS | `make-cert.ps1 -Renew` while running | New certificate served without restart |
| T16 | HA push | Local stub HTTP server as the webhook: payload shape, ≤1 push per 5 s under rapid context changes, heartbeat at 60 s | Pass |
| T17 | HA push | Stub returns 500 / goes offline / comes back | Backoff, then latest state delivered, no backlog |
| T18 | HA push | Payload contains no `windowTitle`, no ask contents | Pass |
| T19 | HA YAML | `ha/` YAML parses; unique_ids match between poll and push packages | Pass (real HA check if available, else YAML lint by eye) |
| T20 | Dashboard (E6) | Unpaired → "Not paired"; `#token=` pairs and is stripped from the URL; `?demo=1` renders; design §9 checklist | Pass |
| T21 | Constraints | `package.json` has no dependencies; no build step; no new `public/` tokens outside the guide | Pass |

The Reviewer also checks that changes are minimal (no unrelated refactors) and that every file outside a
track's list is untouched.

## 9. Phase 4: Documentation (Haiku 5.5 medium)

- `docs/API.md`: auth section (pairing CLI, Bearer, scopes table, 401/403/429), stream tickets plus the
  reconnect wrapper, HTTPS client setup per platform, the `asks`-needs-TLS rule.
- `CLAUDE.md`: security model rewrite (trust table, scopes, TLS rule), new files in the `src/` layout,
  new endpoints, new env vars, `.devices.json` / `.tls/` listed as gitignored state.
- `ha/README.md`: push vs poll (choose one package), webhook ID generation, `HA_WEBHOOK_URL`,
  controls token (`control` only), the HTTPS `verify_ssl: false` trade-off, updated networking section
  (push needs no LAN mode).
- `DESIGN_GUIDE.md` + `design-showcase.html`: only if E6 adds a visual state that isn't documented yet.
- Code comments in each new module: a header comment saying what the module owns and why, in the same
  style as the existing `src/` files.

## 10. Phase 5: Wrap-up (Planner)

- A summary of what changed, issues hit, and deviations from this plan (this document is updated to match).
- Follow-ups not in scope: approve-on-phone pairing, per-device topic allowlists, mTLS, MQTT output.

## 11. Progress reporting (User agent: Haiku 5.5 low)

The User agent reports progress after each phase and each track completion in this form:

```
Auth/HTTPS/HA  [■■■□□□]  Phase 2 · E1 ✓ E2 ✓ E3 … E4 ✓ E5 … E6 —  · Review: pending
```

It surfaces blockers immediately (for example "E3: `New-SelfSignedCertificate -Signer` failed on this
machine") instead of waiting for the end of the phase.

## 12. Risks

| Risk | Mitigation |
|---|---|
| Phone or hooks break because they hit auth | Loopback is exempt (Q1); T1 regression gate |
| The laptop's IP changes, so the certificate SAN no longer matches | DHCP reservation recommended; `-Renew` + hot reload; startup warning |
| `fs.watchFile` misses a CLI edit | 1 s polling interval; the CLI also touches the file mtime; T9 |
| HA can't trust the custom CA | Push avoids inbound HA reads; controls use a `control`-only token with documented `verify_ssl: false` |
| Two HA packages loaded at once | Same `unique_id`s make HA reject the duplicate loudly; README says choose one |
| Redaction gaps leak asks to `read` clients | Redaction lives in one place (`status.js`); T5/T6/T18 |
