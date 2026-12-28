# ShopSphere release pipeline

GitHub Actions runs `ShopSphere quality checks` for pull requests targeting
`main`, pushes to `main`, and manual runs. The Vercel Git integrations remain
the only deployment mechanism: frontend and backend build previews from feature
branches and production from `main`. No deployment tokens, production data,
or Vercel configuration are needed by CI.

| Job | Checks |
| --- | --- |
| Backend tests | Every modern Node test, MongoDB replica-set integrations, then four legacy HTTP suites each in a fresh disposable database |
| Frontend tests and builds | All frontend tests and both production/preview build modes with fixture API addresses |
| ShopSphere CI gate | Succeeds only when both jobs succeed; fails on failed, cancelled or skipped dependencies |

The workflow uses the current Node 22 LTS line, clean lockfile installs,
read-only repository permissions, pinned checkout/setup actions and bounded job
timeouts. Superseded runs for the same PR/branch are cancelled. MongoDB
Memory Server uses MongoDB 7.0.24 and validates the downloaded binary's checksum.

## Local reproduction

From a clean checkout (without `server/.env`), run:

```sh
npm --prefix server ci
npm --prefix server run test:ci
npm --prefix client ci
npm --prefix client test
VITE_API_URL=http://127.0.0.1:5000/api/v1 VERCEL_ENV=production npm --prefix client run build
VITE_API_URL=https://fixture.invalid/api/v1 VERCEL_ENV=preview npm --prefix client run build
```

The last two lines use POSIX shell syntax as on the CI runner. On Windows
PowerShell, set those variables with `$env:VITE_API_URL` and `$env:VERCEL_ENV`
before invoking the build. The backend runner discards inherited application
environment variables and refuses a local config file. It uses loopback-only
MongoDB, random test JWT secrets, fake payment signatures and no email/queue
credentials. The older suites each get a uniquely named disposable database
and an ephemeral HTTP port reported by the fixture process; the seed command
never receives a production URI. It shuts down the fixture API and database.
The first run needs access to the official MongoDB binary download; optionally
set `MONGOMS_SYSTEM_BINARY` to a trusted locally installed MongoDB 7.0.24
executable. Do not use the standalone legacy commands against production.

## Enforce the release gate (one-time repository settings)

Once the first Actions run is green, the repository owner can enforce the
workflow on `main` in GitHub **Settings → Branches** (or use a ruleset under
**Settings → Rules → Rulesets**):

- Require a pull request before merging; a single maintainer can use zero
  mandatory reviewer approvals.
- Require status checks to pass before merging: select the exact
  **ShopSphere CI gate** check published by GitHub Actions.
- Require branches to be up to date before merging, and prevent force pushes.
- Apply the rule to administrators as well if the owner wants the gate to be
  mandatory for every release.

Do not change or disable Vercel Deployment Protection. Vercel's existing Git
integration publishes after merge; no second deployment workflow is needed.
Until the repository rule is active, a direct push or manual merge can bypass
CI. Vercel checks and any optional staged deployment gates are separate from
GitHub branch protection. Always inspect the two Vercel deployment checks and
smoke-test the storefront and public health endpoint after merging.

## What this checks (and what it doesn't)

Tests exercise concurrency, checkout, payment/webhook signatures, authorization,
flash sales, search, recommendations, preview isolation, Redis and QStash
using fixtures. The CI job does not make real orders, send real emails, call
production databases, or verify external payment/provider availability. It
does not execute real-browser tests yet or claim that the production service
is always healthy. On failure, open the failed Actions job, fix the branch,
and wait for the new checks before merging.

Phase 18 adds `npm run test:load` to the backend job. Its isolated bounded HTTP load suite validates response correctness, stock/pricing invariants, rate limiting, cart query count and a generous local p95 regression threshold. See [load testing](load-testing.md).
