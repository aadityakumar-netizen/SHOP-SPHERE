# Phase 18 — Load & performance testing

## What this adds

- A repeatable real-HTTP workload against Express and disposable MongoDB.
- A regression step in the existing GitHub Actions backend job (and therefore the required ShopSphere CI gate).
- Batched authoritative cart-validation product hydration. The cart still uses current MongoDB prices, stock, active status and Flash Sale allocation; the final order path continues to revalidate and reserve atomically. No cached quotes or changes to payment/checkout semantics.

## Reproduce

From a clean checkout without `server/.env`:

```bash
npm --prefix server ci
npm --prefix server run test:load
```

The runner provisions its own random `shopsphere_load_...` database using MongoMemoryReplSet, binds the HTTP server to an ephemeral loopback port, uses fixture-only JWTs and rejects a target URL or any other argument. It strips inherited environment credentials, refuses a local server .env, blocks outbound application fetches, and cleans up the fixture. MongoDB's test binary may be downloaded if not already cached. For offline execution, set MONGOMS_SYSTEM_BINARY to an installed compatible local mongod executable. It cannot target a hosted store. No Redis, email, QStash or Razorpay credentials are used.

## Workload

Each run seeds 240 synthetic products, 30 fixture users and 600 browsing interactions. The six equally weighted routes are catalogue, categories, typo-tolerant search, product details, authenticated recommendations and a 12-distinct-item cart validation. After an untimed warmup, the three stages issue 24, 72 and 156 requests respectively at 1, 6 and 50 concurrent workers (252 timed requests total). Workers are closed-loop and send the next request after receiving the previous response; results include HTTP transfer and JSON parsing. This is a short burst test, not a constant-arrival-rate or soak test.

The runner asserts response shape, current prices/stock, duplicate, missing, inactive and insufficient-stock cart behavior, live Flash Sale discounts, no degraded recommendation fallback, no orders created and unchanged stock. With normal rate limiting **still enabled**, it consumes exactly 300 allowed requests including setup/warmup and health reads, then checks 12 additional requests receive 429. Those deliberate denials are excluded from the timings. Every stage must have zero unexpected errors and p95 below a deliberately generous 3-second local/CI guardrail. A 12-item cart must issue exactly one product find command (the expiry scan is a separate query). Existing transaction concurrency tests also verify that 100 competing checkout attempts cannot oversell a 10-unit Flash Sale allocation; that is a separate service-level contention test, not a 100-user HTTP benchmark.

## Measured results (28 December 2026)

Three fresh baseline runs and three fresh final optimized runs on Linux, Node v24.24.0, 9 available logical CPUs, MongoDB 7.0.24, all loopback. Timings are the **median of each run's metric**, not a pooled percentile. Baseline used the previously deployed source; it intentionally failed the new one-find guardrail after recording the measurements. The final three runs passed. Raw results: [load-testing-results.json](load-testing-results.json).

| Concurrent workers | Timed requests/run | Baseline p95 | Optimized p95 | Baseline req/s | Optimized req/s |
|---:|---:|---:|---:|---:|---:|
| 1 | 24 | 15.80 ms | 14.32 ms | 123.45 | 153.32 |
| 6 | 72 | 63.31 ms | 37.94 ms | 202.90 | 238.67 |
| 50 | 156 | 545.25 ms | 557.44 ms | 248.88 | 259.93 |

| Cart metric (42 timed validations/run) | Baseline | Optimized |
|---|---:|---:|
| MongoDB product find commands per 12-item validation | 12 | 1 |
| Median run p50 | 171.70 ms | 67.66 ms |
| Median run p95 | 620.39 ms | 572.55 ms |

The deterministic improvement is 11 fewer product database round trips (91.7% reduction). The measured cart p50 fell about 60.6%; the mixed 50-worker p95 was slightly higher, showing that not every latency metric improved. Individual run timings vary, especially during concurrent bursts. No unexpected errors occurred in the 756 timed final requests, and rate-limit, stock and order invariants held on every final run.

## Interpret carefully

These measurements are not live-store capacity, production requests/second, real-user latency, serverless cold starts, Redis cache hit performance, Atlas network performance or a formal production SLA. No production load testing was performed. The default runner deliberately avoids paid services and production infrastructure; additional staging/soak/real-user testing would require a separately provisioned isolated environment and explicit budget approval.
