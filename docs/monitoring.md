# Phase 17 — Monitoring & observability

The administrator workspace has a **Monitoring** tab (`/admin?tab=monitoring`).
It uses the existing authenticated, administrator-authorized `GET /api/v1/admin/monitoring` endpoint. Refresh is manual; the response is private and not cacheable. The preview proxy forwards only this allowlisted GET using the existing trusted OIDC and application JWT configuration.

## Signals

- MongoDB: a bounded read-only ping, not a write or a full database diagnostic.
- Redis: status of the bounded telemetry read.
- Background jobs: read-only QStash recovery-schedule status; this does not guarantee delivery of every job.
- Recorded API responses: fixed route group, method, HTTP status, elapsed time, timestamp and a boolean authorized payment-failure report. The dashboard shows counts, 4xx/5xx, p95 and average latency, an hourly trend and up to 12 incidents. Payment reports are not unique failed orders.
- Structured `http.completed` logs are available in Vercel runtime logs. This schema excludes IP addresses, raw paths/query strings, bodies, headers, customer and provider identifiers, secrets and raw exceptions. Legacy diagnostics outside this instrumentation are not a comprehensive privacy audit.

## Isolation and limits

Only the production Vercel backend (main, when a Git ref is available) writes to the existing Redis integration. Local, test and preview deployments do not read or write the production telemetry keys. No MongoDB records or environment changes are required. The metrics are separate from the catalogue-cache keys.

Records are best-effort, first 60 qualifying completed responses per UTC hour, enforced atomically across instances. The dedicated `shopsphere:prod:monitoring:v1:` keys expire 25 hours after the last accepted record in an hour. Reads cover a rolling 24-hour window using 25 bounded hour buckets. At most 1,500 entries are retrieved; capped hours are labeled. Writes have a one-second timeout and a per-instance 60-second backoff on failure. The Vercel invocation uses deferred work rather than awaiting Redis in the response path. A request that crosses the bucket boundary before persistence may be omitted. Raw platform failures before Express, interrupted requests, OPTIONS, monitoring reads, and failed telemetry writes are not included. Rates are not exact total-traffic rates or an unbiased sample. This is not an external uptime monitor, alerting service or SLA tracker.

The cap limits stored history, not all attempted Redis operations. Usage still depends on traffic, cold starts, reads and provider accounting; inspect existing Upstash free-plan usage. No additional paid service is required by this code.

## Verification

Run `npm run test:ci` in a clean server checkout and `npm test` plus both builds in the client. Tests use disposable MongoDB fixtures and a simulated Redis REST endpoint. An isolated preview shows telemetry disabled. A customer must receive 403 and a guest 401; an administrator can open the tab. In production, visit the storefront, sign in as administrator, and refresh Monitoring to inspect observed traffic. No real order or payment is necessary.
