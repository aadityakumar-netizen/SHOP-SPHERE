# ShopSphere — system architecture

A modular MERN commerce application with an original storefront, budget-aware Kit Builder, intelligent product discovery, personalized recommendations, controlled Flash Sales and an administrator workspace.

[Live storefront](https://shop-sphere-beryl-tau.vercel.app/) · [Repository overview](../README.md) · [Engineering interview guide](interview-guide.md)

## 1. System context and deployment

ShopSphere is a **modular monolith**, not a microservice cluster. React is independently deployed from the Express API; external providers supply narrowly scoped infrastructure. MongoDB is authoritative for users, orders, prices, stock and payment state.

```mermaid
flowchart LR
    C["Customer or administrator"]
    F["Vercel frontend: React + Vite"]
    B["Vercel backend: Express REST API"]
    M[("MongoDB Atlas: shopsphere")]
    R[("Upstash Redis: metadata and telemetry")]
    P["Razorpay Test Mode"]
    Q["Upstash QStash"]
    E["Resend"]
    C --> F
    F -->|"HTTPS /api/v1 + user JWT"| B
    B --> M
    B -->|"Optional, production only"| R
    B <-->|"Gateway orders and capture checks"| P
    P -->|"Signed webhook"| B
    B -->|"Publish after database commit"| Q
    Q -->|"Signed job or recovery callback"| B
    B -->|"Confirmation email"| E
```

| Layer | Responsibility | Source |
| --- | --- | --- |
| Presentation | Responsive catalogue, product details, kit, cart, checkout, account, orders, Flash Sales and admin screens; lazy-loaded routes | [App](../client/src/App.jsx), [pages](../client/src/pages), [design system](design-system.md) |
| Client state and HTTP | Authentication, cart and recommendation actor state; Axios; environment-aware routing | [contexts](../client/src/context), [API client](../client/src/services/api.js) |
| API boundary | Routing, CORS, Helmet, rate limiting, validation, permission checks and consistent errors | [Express app](../server/src/app.js), [routes](../server/src/routes), [middleware](../server/src/middleware) |
| Domain logic | Transactional checkout, sale quotas, state transitions, payment settlement, ranking and background jobs | [services](../server/src/services) |
| Persistence | Mongoose models, indexes, transactions, order snapshots and interaction retention | [models](../server/src/models) |
| Operations | Shared cache, bounded telemetry, CI, protected release flow and reproducible regression benchmarks | [CI/CD](ci-cd.md), [monitoring](monitoring.md), [load testing](load-testing.md) |

### Environment boundary

```mermaid
flowchart LR
    subgraph Production
        PA["Public frontend / main"]
        PB["Production API"]
        PD[("shopsphere")]
        PR[("Production Redis")]
        PA --> PB
        PB --> PD
        PB --> PR
    end
    subgraph Protected_preview["Protected feature preview"]
        VA["Preview browser"]
        VP["Frontend server-only proxy"]
        VB["Trusted backend preview"]
        VD[("shopsphere_preview")]
        VA -->|"Same-origin API request"| VP
        VP -->|"Runtime Vercel OIDC + separate user auth"| VB
        VB --> VD
    end
```

- The public URL belongs to the production deployment from `main`. A feature preview is not a replacement for production.
- Preview configuration must explicitly identify the isolated backend alias. The [preview transport](../client/lib/previewBackend.js) validates the destination against its allowlist; it forwards the Vercel runtime token as `x-vercel-trusted-oidc-idp-token` server-side, independently of user bearer credentials. Missing configuration or identity fails closed, without a production fallback.
- Configure separate preview database credentials, JWT secret, frontend/backend URLs and Vercel Trusted Sources. The database connection code enforces the preview database name before connecting. Preview/local do not use production Redis or QStash.
- CI uses disposable local replica sets, fixture users, simulated providers and fixture build URLs; it does not need production secrets or records.

## 2. Data model and invariants

This is a logical view of the actual Mongoose models, not a relational database schema. Embedded fields are shown separately for clarity; the sale and confirmation job are not separate MongoDB collections.

```mermaid
erDiagram
    USER ||--o{ ORDER : places
    USER o|--o{ USER_INTERACTION : owns
    PRODUCT o|--o{ USER_INTERACTION : references
    ORDER ||--|{ ORDER_ITEM : embeds
    PRODUCT ||--o{ ORDER_ITEM : references
    PRODUCT ||--o| FLASH_SALE : embeds
    ORDER ||--o| CONFIRMATION_JOB : embeds
    ORDER o|--o{ WEBHOOK_EVENT : correlates
    USER {
        ObjectId id PK
        string email UK
        string passwordHash
        string role
        boolean isActive
        boolean personalizationEnabled
        date personalizationClearedAt
    }
    PRODUCT {
        ObjectId id PK
        string slug UK
        string category
        int pricePaise
        int stock
        boolean isActive
    }
    ORDER {
        ObjectId id PK
        ObjectId user FK
        string checkoutKey
        int totalAmountPaise
        string paymentMethod
        string paymentStatus
        string orderStatus
        date reservationExpiresAt
    }
    ORDER_ITEM {
        ObjectId product FK
        int quantity
        int pricePaise
        int lineTotalPaise
        ObjectId flashSaleId
    }
    FLASH_SALE {
        ObjectId id
        int remaining
        date endsAt
    }
    CONFIRMATION_JOB {
        date confirmationJobCreatedAt
        date confirmationJobDeadline
        string confirmationEmailStatus
        int confirmationEmailAttemptCount
    }
    USER_INTERACTION {
        ObjectId user FK
        string guestId
        ObjectId product FK
        string eventType
        string dedupeKey UK
        date createdAt
    }
    WEBHOOK_EVENT {
        string eventId UK
        ObjectId order FK
        string status
    }
```

| Mechanism | Correctness property |
| --- | --- |
| Unique user email and product slug | Identity and catalogue uniqueness |
| Partial unique order index on user + checkout key | One order for a given user and idempotency key; conflicting reuse is rejected |
| Conditional stock update in a MongoDB transaction | Quantity cannot be reserved beyond available stock; all cart items commit together or roll back |
| Sale ID, end time and remaining allocation checks | Discount cannot be reserved after expiry or beyond the allocation |
| Embedded order item snapshots | Historical totals are not recomputed from later catalogue changes |
| Unique webhook event ID and conditional settlement | Duplicate gateway deliveries do not repeat payment effects |
| Interaction dedupe index and TTL | Prevent duplicate events and bound retention (90 days by default) |
| Email job fields and conditional lease | Bound retries and protect against concurrent confirmation attempts |

All money is calculated as integer paise. Shown prices are not trusted as purchase totals. See [Product](../server/src/models/Product.js), [Order](../server/src/models/Order.js), [UserInteraction](../server/src/models/UserInteraction.js) and [order lifecycle](../server/src/services/orderLifecycle.service.js).

## 3. Browse, search, recommend and build a kit

```mermaid
flowchart TD
    A["Browse / search"]
    B["Express catalogue"]
    C["Redis: short-lived search metadata or categories"]
    D["MongoDB: current active products, price and stock"]
    E["Client cart and Kit Builder"]
    G["Recommendation actor + events"]
    H["Hybrid ranker: similarity / behavior / eligible orders"]
    I["Rehydrate current products"]
    A --> B
    B -->|"Metadata lookup; optional"| C
    B --> D
    C -.->|"On miss or failure, read database"| D
    D --> E
    A --> G
    G --> H
    H --> I
    D --> I
    I --> A
```

- **Search:** weighted token postings over active product metadata, deterministic phrase/synonym/prefix ranking, bounded edit-distance fallback and explicit price filters. Candidate cap: 2,000 for smart ranking; advanced filtering has a separate 500-product bound. [Search service](../server/src/services/intelligentSearch.service.js).
- **Recommendations:** TF-IDF/cosine content similarity, behavioral preferences, bounded co-purchase aggregation and popularity fallbacks. Guest sessions use signed opaque identifiers; authenticated activity stays separate. Only supported browsing events are accepted from clients; purchase signals come from eligible orders. Fresh product hydration prevents returning obsolete price/stock. Users can clear history or disable personalization. [Recommendation services](../server/src/services/recommendations).
- **Kit Builder:** multiple-choice knapsack selects one eligible item per selected category. For each attainable rating sum it retains the cheapest partial kit. The DP state grows with rating points rather than rupee budget, and deterministic ID ordering breaks exact ties. Pins/swaps constrain choices; the cart is subsequently validated on the server. [Kit algorithm](../client/src/utils/kit.js).
- **Redis:** production-only, optional shared caching of category lists (60 seconds) and search metadata (45 seconds). Successful product mutations rotate the cache generation; failed invalidation is bounded by TTL. Redis never determines checkout price, stock, user history or payment state. [Cache service](../server/src/services/catalogueCache.service.js).

## 4. Checkout, payment and asynchronous confirmation

```mermaid
sequenceDiagram
    participant C as Client
    participant A as Express API
    participant D as MongoDB
    participant R as Razorpay
    participant Q as QStash
    C->>A: Validate cart
    A->>D: Batch read current products
    A-->>C: Authoritative quote
    C->>A: Create order with Idempotency-Key
    A->>D: Transaction: check replay, reprice, reserve, insert
    alt Invalid stock or changed expected price
        D-->>A: Reject / rollback
        A-->>C: 409 - refresh cart
    else Accepted order or matching replay
        D-->>A: Durable order
        A-->>C: Order result
        alt COD
            A->>Q: Publish confirmation if queue enabled
        else Razorpay
            C->>A: Initialize gateway order
            A->>R: Create or recover by receipt
            A-->>C: Gateway order details
            C->>R: Test-mode checkout
            par Client callback
                C->>A: Verify payment
            and Gateway notification
                R->>A: Signed webhook
            end
            A->>R: Capture verification as required
            A->>D: Conditional settlement + confirmation marker
            A->>Q: Publish after commit if enabled
        else Demo payment
            C->>A: Complete simulation
            A->>D: Record demo completion, not paid
        end
    end
```

Cart validation is a quote, not a stock reservation. Final order creation revalidates individual products inside a transaction, applies conditional deductions and persists a price snapshot. A retried key returns the matching existing request; differing cart details conflict. Database transactions require a replica set. Razorpay order initialization uses a time-limited claim and stable receipt to address interrupted initialization. Payment verification uses signature/capture checks and shared conditional settlement rather than trusting a browser success screen. Demo payment is explicitly not real money.

```mermaid
stateDiagram-v2
    [*] --> placed
    placed --> processing
    placed --> cancelled
    processing --> shipped
    processing --> cancelled
    shipped --> delivered
    delivered --> [*]
    cancelled --> [*]
```

Fulfillment is separate from payment status. Paid orders require a refund before cancellation (a refund workflow is not implemented here). Unsettled Flash Sale reservations for non-COD orders have a 15-minute expiry; expiry is reconciled on relevant API paths. Cancellation restores product stock and the sale allocation only when the original sale ID still matches. Admin status changes go through the same transition rules.

### Durable order confirmation

```mermaid
sequenceDiagram
    participant D as MongoDB order
    participant A as API
    participant Q as QStash
    participant W as Signed receiver
    participant E as Resend
    A->>D: Commit order or settlement with job marker
    A->>Q: Publish order ID and job type
    Q->>W: Signed callback
    W->>D: Conditional claim of unfinished job
    W->>E: Send using stable idempotency key
    W->>D: Record acceptance or failure
    loop Scheduled recovery, every 15 minutes
        Q->>W: Signed sweep
        W->>D: Find bounded due unfinished jobs
        W->>Q: Republish eligible jobs
    end
```

The order itself is the durable outbox; publishing after commit avoids losing the business transaction on provider failure. The claim has a five-minute lease, at most five send attempts and a 12-hour deadline. Recovery scans at most ten due jobs per sweep. QStash and Resend retries are bounded, not a promise of exactly-once delivery. Provider acceptance does not establish inbox delivery. With the queue disabled, the existing confirmation workflow remains available. [Order jobs](../server/src/services/orderJobs.service.js) · [Configuration](../server/src/services/orderJobConfig.js).

## 5. Security and failure handling

| Boundary or failure | Implemented response |
| --- | --- |
| Unauthenticated requests / inactive account | JWT validation, current user lookup and active status; 401 or 403 |
| Customer attempts admin operation | Backend administrator role check; UI guard is convenience, not authorization |
| Another user's order | Server-side ownership check or explicit admin-only operation |
| Checkout replay or race | Idempotency key, transactional conditional updates and unique index |
| Gateway or queue callback | Raw-body signature validation, event/job identity, constrained processing |
| Preview routing misconfiguration | Fail-closed proxy, explicit backend alias and isolated database enforcement |
| Redis failure or exhausted quota | Short timeout, database fallback for metadata; monitoring may miss records |
| QStash publish or email-send failure | Committed order remains; bounded recovery or manual reconciliation |
| Abuse limits | Express rate limiting, input constraints, bounded search/recommendation workload; no claim of global distributed rate limiting |

The current user JWT is held in browser local storage. It therefore depends on avoiding XSS; a hardened cookie/refresh-token lifecycle remains a future improvement. Preview OIDC and provider credentials are server-only. No real secrets or production data samples are included in this document. Deployment protection is not disabled for testing.

## 6. Operations and evidence

```mermaid
flowchart LR
    A["Feature branch + pull request"] --> B["GitHub Actions"]
    A --> C["Protected Vercel previews"]
    B --> D["Backend regressions + isolated load test"]
    B --> E["Frontend tests + production/preview builds"]
    D --> G["Required CI gate"]
    E --> G
    G --> H["Protected main: merge after review"]
    H --> I["Vercel production builds"]
    I --> J["Read-only production smoke checks"]
```

- [CI/CD guide](ci-cd.md): required checks, isolated test setup, branch protection and rollback.
- [Monitoring guide](monitoring.md): administrator-only sampled API metrics. First 60 qualifying responses per UTC hour, rolling 24-hour view, 25-hour Redis expiry. These are bounded observed responses, not unbiased traffic totals or an external uptime monitor.
- [Load-testing report](load-testing.md) and [raw results](load-testing-results.json): three final loopback runs with 756 timed requests without unexpected errors. The 12-item cart quote reduced product finds from 12 to 1 and the median run p50 from 171.70 ms to 67.66 ms. Mixed-workload 50-worker p95 slightly increased from 545.25 ms to 557.44 ms. No live-store capacity claim. Separate checkout service test: 100 attempts, 10 sale units allocated, 90 conflicts, five regular units intact.
- [Frontend performance](performance.md): lazy route chunks and build-size evidence.
- [Design system](design-system.md): reusable original visual identity and accessible components.

## 7. Architecture decisions and remaining limits

| Decision | Rationale | Trade-off / next step |
| --- | --- | --- |
| Modular monolith plus separate static client | Small deployment surface, shared transaction boundary, easier development | Split domains only when measurement justifies independent scaling |
| MongoDB transactions and live pricing | Correctness across multiple inventory documents and an order | Requires replica set; hot SKUs may contend |
| Cache only public metadata | Shared read optimization without stale checkout authority | Limited catalogue caching and TTL-based fallback |
| Lexical search and algorithmic recommendations | Explainable results without a paid model or search cluster | Sparse behavior and bounded catalogue; evaluate indexed/materialized ranking at larger scale |
| Durable outbox on order plus HTTP queue | Recover confirmation without adding a worker cluster | At-least-once processing, finite retry window and provider quotas |
| Sampled monitoring | Useful admin diagnostics on a small free-tier footprint | Not alerts, full traces, unbiased traffic or an availability SLA |
| Test-mode payment and isolated previews | Safe portfolio demonstrations | Live payments, refunds, verified sending domain and production readiness need separate validation |

This is a production-hosted portfolio application, not a certification of enterprise scale, payment compliance or security. Real-money payments, external alerting, broader end-to-end load/soak tests and provider failure drills remain outside the verified scope.
