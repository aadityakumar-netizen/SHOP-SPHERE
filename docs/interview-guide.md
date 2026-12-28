# ShopSphere — engineering interview guide

This guide is for explaining the implemented project honestly to an SDE recruiter or interviewer. Use the [system architecture](architecture.md) for diagrams and source links.

## 60-second project introduction

ShopSphere is a full-stack MERN commerce platform with an original responsive interface, budget-constrained Kit Builder, typo-tolerant search and hybrid recommendations. Its backend focuses on correctness: server-authoritative integer-paise pricing, MongoDB transactions for stock reservations, idempotent checkout and verified payment settlement. I use optional Redis for public metadata and bounded monitoring, QStash for durable order-confirmation recovery, and GitHub Actions with protected-main CI and isolated Vercel previews. The hosted project uses Razorpay Test Mode; it is not a real-money commerce claim.

## Technical deep dive

| Interview question | What to explain |
| --- | --- |
| How did you prevent overselling? | Conditional stock and sale-allocation decrements inside the same replica-set transaction as the order insert. Concurrent conflicts are retried/rejected without partial reservations. The isolated service test allocates exactly ten sale units across 100 contenders. |
| What happens if checkout is retried? | A partial unique index scopes the idempotency key to the user. The successful order is replayed only for matching normalized request details; different payloads conflict. A losing concurrent transaction rolls back. |
| Why separate quote from reservation? | Quote is a current read, not a promise of availability. Checkout revalidates prices and stock at commit time. Clients cannot choose the charged amount. |
| Why integer paise? | Avoid floating-point rounding during addition, multiplication and gateway amounts; keep display formatting at the edges. |
| What if payment succeeds but the tab closes? | The signed webhook can settle the durable order; callback verification and webhook settlement use conditional updates. Distinguish gateway acceptance from order fulfillment and demo completion. |
| Why not fetch every cart product separately? | The quote endpoint batches IDs into one product query, preserving request order and validation. Final transactional reservation remains per product. See measured query-count and latency evidence below. |
| What does your recommendation algorithm do? | Combines content similarity, behavior, eligible co-purchases and popularity fallback; bounded computation and fresh product hydration. It is not a trained neural network or generative AI feature. |
| How is the Kit Builder different? | Multiple-choice knapsack maximizes discrete rating points while respecting a budget and one eligible choice per category. DP retains the cheapest partial solution per score instead of allocating a table by currency amount. |
| Why Redis? | Cross-instance cache for public category/search metadata and a dedicated telemetry keyspace. Short TTL and generation invalidation handle changes; MongoDB remains authoritative. |
| Why use QStash? | Keep order confirmation recoverable without a permanent worker. Commit an outbox marker, publish after commit, claim with a lease, use stable provider idempotency, recover bounded due jobs. At-least-once is not exactly-once delivery. |
| How do you protect production? | Protected main, CI gate, isolated fixture tests, protected preview frontend/backend with OIDC forwarding and separate MongoDB credentials. Preview routing fails closed. |
| How would you scale further? | Measure bottlenecks first; consider indexed search, offline similarity computation, distributed rate limiting, hot-item contention strategies, alerting and production-grade payment/refund workflows. These are proposals, not current features. |

## Evidence to cite on a CV or in a discussion

| Verified isolated benchmark | Result |
| --- | --- |
| Product database finds per 12-item cart validation | 12 → 1 (91.7% fewer) |
| Median run cart p50 | 171.70 → 67.66 ms (60.6% lower) |
| Mixed-workload p95 at 50 workers | 545.25 → 557.44 ms (slightly higher) |
| Final three loopback runs | 756 timed requests; no unexpected errors |
| Separate checkout contention test | 10 successful allocations, 90 conflicts, 5 regular units preserved |

Suggested CV bullet: **Optimized authoritative cart validation from 12 product database queries to 1, reducing median cart latency by 60.6% in isolated repeatable benchmarks while preserving stock and price invariants.**

Use the [benchmark methodology and raw results](load-testing.md) when explaining these numbers. Do not claim 100 live users, production throughput, real revenue, commercial payments or enterprise-grade SLAs.

## Reviewer walkthrough

1. Visit the [public storefront](https://shop-sphere-beryl-tau.vercel.app/) and explore a catalogue category, try a typo or budget search, and open the Kit Builder.
2. Explain client ranking versus server-authoritative cart validation. Show the product and order models and the transaction path in the [architecture guide](architecture.md).
3. Demonstrate checkout or admin capabilities only with an authorized account and isolated fixtures; do not make real orders or expose admin credentials to recruiters.
4. Open [GitHub Actions](https://github.com/aadityakumar-netizen/SHOP-SPHERE/actions) for CI evidence, and [load testing](load-testing.md) for reproducible measurements.
5. Explain limits: test-mode payments, free-tier infrastructure, small catalogue and sparse real behavioral history. Discuss what would change when demand is proven.
