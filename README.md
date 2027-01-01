# ShopSphere — MERN Stack E-Commerce Platform

[![React](https://img.shields.io/badge/React-18.3-blue.svg)](https://reactjs.org/)
[![Vite](https://img.shields.io/badge/Vite-6.2-purple.svg)](https://vitejs.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-20+-green.svg)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4.21-lightgrey.svg)](https://expressjs.com/)
[![Tailwind CSS](https://img.shields.io/badge/TailwindCSS-3.4-38bdf8.svg)](https://tailwindcss.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Atlas%20%26%20Mongoose-47A248.svg)](https://www.mongodb.com/)
[![Razorpay](https://img.shields.io/badge/Razorpay-Test%20Mode-0C2340.svg)](https://razorpay.com/)
[![License: ISC](https://img.shields.io/badge/License-ISC-yellow.svg)](https://opensource.org/licenses/ISC)

**ShopSphere** helps shoppers assemble a tech kit within a budget and checks stock when they place an order. A shopper can retry checkout after losing a connection without reserving the items twice.

## Explore ShopSphere

[**Live application**](https://shop-sphere-beryl-tau.vercel.app/) · [**System architecture**](docs/architecture.md) · [**Engineering interview guide**](docs/interview-guide.md)

- [Design system](docs/design-system.md) — original responsive brand and reusable UI.
- [CI/CD](docs/ci-cd.md) — automated tests, protected main and isolated previews.
- [Monitoring and observability](docs/monitoring.md) — bounded admin-only operational metrics.
- [Load testing](docs/load-testing.md) — reproducible benchmarks and query optimization.

The hosted application is a portfolio/demo storefront using Razorpay Test Mode. Use sample delivery details and test payment data only. Orders may still be recorded in the database; no real fulfilment is promised. Benchmark measurements are from disposable, local test fixtures, not production traffic.

## Continuous integration and delivery

[![ShopSphere quality checks](https://github.com/aadityakumar-netizen/SHOP-SPHERE/actions/workflows/quality.yml/badge.svg)](https://github.com/aadityakumar-netizen/SHOP-SPHERE/actions/workflows/quality.yml)

Automatic PR and main-branch checks run backend unit/integration tests, four
isolated legacy HTTP regressions, frontend tests, and both Vite build modes.
The single **ShopSphere CI gate** reports the combined result. Vercel remains
connected to Git for preview and production deployments. See the
[CI/CD guide](docs/ci-cd.md) for safe local reproduction, release verification,
and the one-time GitHub branch protection setup to make passing checks
mandatory before merging. CI does not use production credentials.

## Try the budget kit builder

Open `/kit?budget=10000` in the storefront. Choose categories, change the spending limit, then lock a product or swap it for an alternative. The kit updates without a login. A budget below the cheapest possible combination shows the exact shortfall.

The [optimizer](client/src/utils/kit.js) solves a multiple-choice knapsack problem. Each selected category contributes one item. The goal is to maximize the sum of the displayed ratings, with lower price breaking ties. It considers stock left after the current cart and honors locked items. Prices use integer paise.

The dynamic program retains the cheapest partial kit per rating sum. With ratings measured in tenths of a star, after `k` categories the table has at most `50k + 1` entries. This bound is independent of the budget. The browser checks the chosen items against a fresh catalog before adding the entire kit. Inventory is only reserved during checkout.

Run `npm --prefix client ci` followed by `npm --prefix client test`. The suite compares the optimizer with exhaustive search on 300 deterministic small catalogs and checks inventory changes and exact price boundaries.

Protected branch previews relay catalogue, sign-in, registration, session and recommendation requests through same-origin functions to their isolated preview backend. The live storefront uses the production API directly.

## Create and share custom kits

From the Smart Kit Builder, choose **Build manually**, or use **Customize, save or share this kit** to transfer the optimized selection into the custom editor. Add up to 20 distinct catalog products (multiple products in the same category are allowed), set a budget, and save to your account.

- **Explore kits** (`/kit/community`) offers three editable use-case templates and paginated community kits. Templates select actual available catalogue products and explain missing product types.
- **My kits** (`/kit/mine`) is authenticated. Rename, edit, publish, unpublish or delete your own kits.
- Kits are private by default. Publishing creates a public link at `/kit/shared/:id`; anyone can view it or customize an independent, private copy. Unpublishing or deleting disables the original shared link.
- Store product IDs and catalogue name snapshots, not client-entered prices or stock. Current prices are loaded from the catalogue; missing and out-of-stock products are marked. Adding a kit to the cart confirms the exact items and prices again without reserving inventory.
- The MongoDB `Kit` collection has owner/update and public/update indexes. Owner-only queries are scoped to the authenticated user. Public responses do not expose account IDs, emails or credentials. Existing products, order documents and payments need no migration.

API routes under `/api/v1/kits`: `GET /public`, `GET /public/:id`, `GET /mine`, `GET/PATCH/DELETE /mine/:id`, and `POST /`. The two list endpoints accept `page`; writes are authenticated and use a validated payload of name, description, budgetPaise, productIds and isPublic. API tests run in the isolated backend CI suite.

## Private account wishlist

Tap the heart on a product card, product details or flash sale to save or remove a favourite. Signed-in shoppers can open **Wishlist** from the navigation or their profile. The list is stored in MongoDB, follows the account across devices and is not shared with other shoppers. Guests are prompted to sign in and returned to the shopping page.

- Save up to 100 distinct products, including out-of-stock items. The page displays current catalogue prices, stock and active flash-sale offers; unavailable catalogue entries remain removable.
- Add saved products to the existing cart without removing them from the wishlist. Checkout still validates inventory and prices.
- Authenticated, non-cacheable API: `GET /api/v1/wishlist`, `PUT /api/v1/wishlist/:productId`, `DELETE /api/v1/wishlist/:productId`. Save and remove operations are idempotent; a unique account key and atomic array updates prevent duplicate saves and enforce the cap.
- Price-drop notifications and wishlist-based recommendation signals are not enabled in this release.

## Try intelligent product search

Use the top search bar or catalogue search field. Try a typo such as `headphons`, a synonym such as `earphones`, or a multi-word query such as `wireless headphones`. A query like `headphones under ₹3,000` in the top bar applies a strict price cap of ₹2,999.99; `up to ₹3,000` includes the boundary. Suggestions refresh after a short typing pause and support keyboard navigation. Recent searches are held only in the mounted storefront navbar and can be cleared.

The [lexical ranker](server/src/services/intelligentSearch.service.js) builds weighted token postings over active product metadata, with title, brand, category, tags and description weights. It rewards exact phrases, then synonyms and prefixes, and uses bounded edit distance if there is no lexical match for a term. Each query term must match the product. Relevance order is deterministic; shoppers may still sort by price, rating, or name. Search metadata may be cached in Redis; every returned product, price, stock quantity and active/sale filter is evaluated against the current database. Legacy API clients can continue to use literal substring search.

This is a small-catalogue implementation, not a managed search cluster: at most 2,000 candidate products are ranked per request; when that bound is reached, narrow by category. Existing advanced price/rating filtering reads at most 500 matching products to avoid incomplete results. Preview frontends using the earlier isolated backend retain basic substring results until the backend supports `searchMode=smart`. No database migrations are needed.

## Redis catalogue cache

The optional [Upstash Redis](https://upstash.com/docs/redis/features/restapi) integration shares public
category lists (60-second TTL) and bounded search metadata (45-second TTL) across production
backend instances. Connect the free Redis resource to the **backend, Production only**;
Vercel injects `KV_REST_API_URL` and `KV_REST_API_TOKEN` (the Upstash REST variable names
are also supported). Never put these secrets into client variables. Preview/local run
without Redis; missing credentials, invalid cache data, timeouts or quota exhaustion
fall back to MongoDB. The client always gets current prices, stock and campaign eligibility
from MongoDB. No customer activity, session, order, payment, or personalized data is cached.
Successful product creation, metadata changes and deletion rotate a shared cache generation
to prevent older concurrent fills from becoming visible. If Redis is unavailable during
invalidation, stale public metadata expires within its short TTL; checkout stays independent.
Inspect `cacheStatus` on category and smart search responses: `hit`, `miss` (stored), or `bypass`.
Run `npm --prefix server run test:cache` for isolated cache tests. No actual cloud credentials needed.


## Durable background order-confirmation jobs

Production can use the [Upstash QStash](https://upstash.com/docs/qstash/overall/getstarted)
HTTP message queue. Connect its Free resource to **shopsphere-backend, Production only**,
with auto-upgrade disabled. Vercel injects `QSTASH_URL`, `QSTASH_TOKEN`,
`QSTASH_CURRENT_SIGNING_KEY` and `QSTASH_NEXT_SIGNING_KEY`. Never expose these
to the browser, logs or Git. Preview/local retain the previous confirmation workflow.
Existing orders are not backfilled; demo payments do not enqueue confirmation jobs.

- COD placement and verified Razorpay settlement write an outbox marker on the order in the
  same durable database operation. Publishing occurs only after commit. Checkout never
  waits for the email provider when the order is queue-enabled.
- The message contains only the order ID and a versioned job type. The producer uses a
  fixed production destination, bounded network calls and a stable deduplication key.
  The receiver checks the signed raw body and exact destination using both signing keys,
  before opening the database or calling the provider.
- A MongoDB conditional claim targets the exact order, prevents concurrent sends and
  permits recovery of an abandoned five-minute lease. Resend uses the stable
  `order-confirmation/<order-id>` idempotency key.
- A signed recovery sweep every 15 minutes republishes up to 10 due unfinished jobs,
  including jobs whose original publish failed. Retry at most five send attempts within
  12 hours of the marker (inside Resend's 24-hour idempotency window). Invalid recipients,
  invalid configuration and permanent provider errors close the job without repeated sends.
  No historical orders are modified by recovery.
- Queue failures never roll back stock or payment. This is **at-least-once** processing
  with bounded idempotency, not an exactly-once inbox delivery guarantee. If a failure
  persists beyond the retry window or free quota is exhausted, inspect the order and
  reconcile manually. Provider acceptance is not an inbox-delivery receipt.

Open **Admin dashboard → Overview → Background jobs**. Select **Enable automatic recovery**
if the schedule is not yet active; this creates one deterministic QStash schedule (96
scheduled messages/day, plus jobs and retries). The first queued order also attempts
to establish it. The panel reports queued/retrying, provider-accepted and closed orders,
without exposing credentials or customer information. Check QStash delivery history for
a successful signed recovery call; before rollback, pause the recovery schedule if the
old release does not handle that callback. Free plan quotas still apply.

Run `npm --prefix server run test:jobs` (disposable MongoDB replica set, fake provider
responses, signed callback fixtures). No actual cloud credentials or real emails needed.

## Run a limited flash sale

Sign in as an admin and open **Admin dashboard → Flash sales** (`/admin/flash-sales`). Select a product, enter a lower price, set a unit limit and choose 1 to 1,440 minutes. Check the preview, then select **Launch flash sale** and confirm. The Vercel preview only lets you plan. Launch and end controls are disabled there.

No sale starts on deployment. The storefront shows a countdown and the available allocation during a sale. Active deals refresh every 12 seconds in a visible tab. **End sale** restores regular pricing for new orders immediately. Sold-out deals return to the regular price even if the timer is still running. A cancellation can return a unit to the same sale before its deadline.

- The server keeps the catalog price intact. It checks each cart price again at checkout. A changed price returns HTTP 409 so the shopper can review the updated cart.
- One MongoDB transaction deducts both physical inventory and discounted units. Each discounted order line records the campaign ID. Cancelling an old order cannot increase a new campaign's allowance.
- A sale order awaiting Razorpay or demo payment gets a 15-minute hold. COD, completed demo payments, settled orders and orders without sale items are exempt. The server reclaims overdue holds on catalog, checkout and order requests in batches of up to 10. With no traffic, cleanup waits for a request. Cancellation preserves the order and its retry key.
- A captured payment and stock release compete on the order document. A capture received after cancellation stays flagged for reconciliation.

The checkout suite below also races 100 shoppers for 10 discounts on a product with 15 physical units. It checks for exactly 10 discounted orders, 90 conflicts and 5 units still available at the regular price.

## Reproduce a last-item race

Run these commands from the repository root with Node.js 20 or newer.

```sh
npm --prefix server ci
npm --prefix server run test:checkout
```

The suite starts a disposable single-node MongoDB replica set and an Express API on loopback. On first run it downloads a MongoDB binary unless `MONGOMS_SYSTEM_BINARY` points to an existing installation. No store credentials, seed script, emails or Razorpay requests are needed.

| Scenario | Expected result |
| --- | --- |
| Two customers, one unit | One order and one stock conflict |
| 100 concurrent attempts, 10 units | 10 orders, 90 stock conflicts and zero remaining units |
| 12 submissions of the same checkout | One order ID and one stock deduction |
| Admin and customer cancel concurrently | Inventory returns exactly once |
| Browser confirmation races duplicate webhook deliveries | One payment transition, no fulfillment regression |
| A capture arrives after cancellation | Order remains cancelled and an audit record flags the payment for review |

These are repeatable local correctness checks. They do not measure production throughput.

---

## Architecture & Engineering Highlights

See the [complete system architecture](docs/architecture.md) for deployment, data model, checkout/payment, background jobs, security boundaries, and release flow.

```mermaid
flowchart LR
    U["Shopper or admin"] --> F["React + Vite frontend"]
    F --> A["Express REST API"]
    A --> D[("MongoDB Atlas")]
    A --> R[("Redis: metadata and telemetry")]
    A <-->|"Test mode"| P["Razorpay"]
    A --> Q["QStash"]
    Q -->|"Signed callback"| A
    A --> E["Resend"]
```

### 1. Financial Accuracy: Integer Paise Math
JavaScript's `Number` is an IEEE 754 double-precision float (e.g., `0.1 + 0.2 === 0.30000000000000004`). In e-commerce payments, fractional paise or floating-point rounding discrepancies can cause payment gateways to reject orders or create accounting reconciliation errors.
- **Rule**: All prices, subtotals, shipping fees, and totals are computed and stored as **whole integer paise** (`1 INR = 100 paise`).
- Example: `₹1,499.00` is strictly stored as `149900` paise.
- Currency display helpers (`formatCurrency`) divide by 100 only at the UI boundary.

### 2. Server-Authoritative Pricing
Browser clients only submit `{ productId, quantity }` and shipping details. The backend queries MongoDB directly for the current price and stock. Client-submitted prices, discounts, or totals are completely ignored to eliminate parameter tampering.

### 3. Checkout retries and stock reservation

`POST /api/v1/orders` requires an `Idempotency-Key` header. Use a UUID for each new cart. The browser keeps this key with the cart across reloads and clears it with the cart. Reuse the key and the same request when the outcome is uncertain. In Postman, clear the collection variable `checkoutKey` to begin a separate purchase.

- A new order returns HTTP 201. A matching retry by the same customer returns HTTP 200 with the existing order, even if stock is now zero.
- Changing the items, address or payment method after that key has committed returns HTTP 409. A missing key returns 400. An unavailable item returns 409.
- A partial unique index on `(user, checkoutKey)` protects concurrent writes and leaves earlier orders without keys intact.
- The server combines repeated product lines and updates each active product only when `stock >= quantity`. Stock changes and the order insert commit together. A failed cart reserves nothing.
- Cancelling an unpaid order in `placed` or `processing` restores inventory in the same transaction. Repeating the cancellation does not restore more stock.

See the [order lifecycle service](server/src/services/orderLifecycle.service.js) and [concurrency tests](server/tests/checkoutConcurrency.test.js).

### 4. Cryptographic HMAC-SHA256 Signature Verification
Payment success is never trusted solely because the browser reports a success callback:
1. Razorpay Checkout returns `razorpay_order_id`, `razorpay_payment_id`, and `razorpay_signature`.
2. The backend recomputes `HMAC-SHA256(razorpay_order_id + '|' + razorpay_payment_id, RAZORPAY_KEY_SECRET)`.
3. It compares the computed hash with the received signature using `crypto.timingSafeEqual` (preventing timing attacks).
4. The server checks the stored Razorpay order ID. For configured Razorpay payments it fetches the payment and checks the capture status, identifiers, amount and currency. A gateway lookup failure leaves payment unconfirmed.

### 5. Idempotent Webhooks & Raw Request Body Buffer
Razorpay webhooks calculate their signature over the raw HTTP request body string:
- If standard JSON parsing reformats whitespaces, verification fails.
- `server/src/app.js` captures `req.rawBody = buf` during JSON parsing.
- The server records the event ID and the payment change in one transaction. It uses a digest of the signed body when no event ID is available. Repeated events return HTTP 200.
- Both verification paths apply the same conditional payment update. Only a `placed` order moves to `processing`. A late capture preserves `shipped` or `delivered`.
- Inspect `WebhookEvent.processingNotes` for mismatched captures and captures after cancellation. These need manual reconciliation. The app does not issue automatic refunds.
- Confirmation email runs after commit and uses a separate delivery claim.

### 6. Order Fulfillment State Machine
Order payment status (`pending`, `paid`, `failed`) is decoupled from order fulfillment status:
- Permitted transitions: `placed` &rarr; `processing` &rarr; `shipped` &rarr; `delivered`
- Cancellation of unpaid orders: `placed` or `processing` &rarr; `cancelled` (automatically restores inventory)
- Terminal states: `delivered` and `cancelled` cannot transition backwards.

---

## Project Structure

```text
SHOP-SPHERE/
  .github/workflows/quality.yml   # CI checks and gate
  client/
    api/                        # Protected preview-only API proxies
    lib/                        # Server-only preview transport
    public/                     # Static assets
    src/
      components/               # Storefront and reusable UI
      context/                  # Auth, cart and recommendation state
      design/                   # Branding and design tokens
      hooks/                    # Shared React behavior
      layouts/                  # Layout wrappers
      pages/                    # Route screens
      services/                 # API clients
      utils/                    # Kit optimizer, formatters and routing
      App.jsx                   # Route hierarchy
    tests/
    vercel.json                 # SPA rewrites and asset caching
  server/
    scripts/                    # Seed, isolated regression and load runners
    src/
      config/                   # Environment and provider configuration
      controllers/              # Request handlers
      middleware/               # Authentication, monitoring and errors
      models/                   # Mongoose schemas and indexes
      routes/                   # Versioned REST endpoints
      services/                 # Domain logic and provider adapters
      validators/               # Input rules
      utils/                    # Shared helpers
      app.js                    # Express application
      server.js                 # Server entry point
    tests/
  docs/                         # Architecture, operations and test evidence
  README.md
```

---

## Environment Variables Configuration

### Server (`server/.env`)

```env
# Server Configuration
PORT=5000
NODE_ENV=development
CLIENT_URL=http://localhost:5173

# Use Atlas or an initialized replica set for transactions.
# For Atlas, paste your cluster URI:
# MONGODB_URI=mongodb+srv://<username>:<password>@cluster0.mongodb.net/shopsphere?retryWrites=true&w=majority
MONGODB_URI=mongodb://127.0.0.1:27017/shopsphere?replicaSet=rs0

# JWT Authentication
JWT_SECRET=shopsphere_dev_secret_key_change_in_production_9988776655
JWT_EXPIRES_IN=7d

# Razorpay Test Mode Credentials (https://dashboard.razorpay.com/#/access/api_keys)
RAZORPAY_KEY_ID=rzp_test_placeholder_key_id
RAZORPAY_KEY_SECRET=placeholder_key_secret
RAZORPAY_WEBHOOK_SECRET=placeholder_webhook_secret

# Transactional email through Resend (backend-only; never use VITE_ prefixes)
RESEND_API_KEY=re_placeholder
# Initial restricted testing sender (only the Resend account owner's inbox).
# Replace before emailing customers.
EMAIL_FROM=ShopSphere <onboarding@resend.dev>
EMAIL_REPLY_TO=
```

### Client (`client/.env`)

```env
VITE_API_URL=http://localhost:5000/api/v1
```

---

## Quickstart & PowerShell Commands

Use a dedicated development database on Atlas or a MongoDB replica set. Standalone MongoDB cannot run the checkout transactions. Open terminals at the repository root.

### 1. Install dependencies

```powershell
npm --prefix server ci
npm --prefix client ci
```

Only for a disposable development database, `npm run seed` replaces all products and users with demo fixtures priced at ₹1. Never run this against a live store. The concurrency tests above create their own fixtures.

### 2. Start the Backend Server
```powershell
cd server
npm run dev
```
*Backend runs on `http://localhost:5000` with `nodemon` auto-reload.*

### 3. Start the Frontend Client
```powershell
cd client
npm run dev
```
*Frontend runs on `http://localhost:5173` with Vite HMR.*

### 4. Run the Full Automated Test Suite
In a new PowerShell tab:
```powershell
npm test
```
*Runs integration checks against the local server with demo accounts and test credentials. This suite creates orders and changes test inventory.*

---

## Demo Login Credentials

The seed script creates two pre-configured accounts:

| Role | Email | Password | Access Rights |
| :--- | :--- | :--- | :--- |
| **Customer** | `customer@shopsphere.dev` | `Customer@12345` | Browsing, shopping cart, checkout, order history |
| **Administrator** | `admin@shopsphere.dev` | `Admin@12345` | Storefront + Admin Dashboard, inventory CRUD, fulfillment |

*(You can also use the one-click "Demo Customer" / "Demo Admin" quick-fill buttons on `http://localhost:5173/login`)*.

---

## Razorpay Test Mode Verification Workflow

### Test Credentials (Test Mode Only)
- **Test Card Number**: `4111 1111 1111 1111`
- **Expiry**: Any future date (e.g. `12/30`)
- **CVV**: `123`
- **OTP**: `123456`
- **Test UPI**: `success@razorpay`
- **Test Netbanking**: Any simulated bank (e.g., HDFC, ICICI, SBI)

### Flow:
1. Customer adds products to the shopping cart.
2. At checkout, enters shipping address and places order.
3. On the Order Confirmation page, clicks **"Pay with Razorpay"**.
4. The official Razorpay Checkout popup appears.
5. Upon payment submission, Razorpay returns `razorpay_payment_id`, `razorpay_order_id`, and `razorpay_signature`.
6. The frontend sends these to `POST /api/v1/payments/verify`.
7. The server calculates the HMAC-SHA256 signature using `RAZORPAY_KEY_SECRET` and compares it using `crypto.timingSafeEqual`.
8. Order status transitions from `placed` to `processing`, `paymentStatus` transitions to `paid`, and a cryptographic receipt is displayed.

---

## Postman API Testing Guide

Import the included Postman collection:
1. Open Postman &rarr; **Import** &rarr; Select `ShopSphere_API_Collection.postman_collection.json`.
2. The collection includes 6 organized folders:
   - `1. System Health`: `GET /health`
   - `2. Authentication`: Register, Customer Login, Admin Login, Profile Me
   - `3. Products Catalogue`: List products, categories, search, single product, admin product create
   - `4. Orders & Cart`: Validate cart, create order, order history, single order
   - `5. Razorpay Payments`: Create Razorpay order, verify signature
   - `6. Admin Management`: Dashboard metrics, all orders, update status
3. Logging in via Postman automatically sets the collection variable `customerToken` or `adminToken` for subsequent requests.

---

## Common Errors & Troubleshooting

| Error | Root Cause | Solution |
| :--- | :--- | :--- |
| `MongooseServerSelectionError` / `ETIMEDOUT` | MongoDB Atlas IP whitelist blocking connection | Go to MongoDB Atlas &rarr; Network Access &rarr; Add IP Address &rarr; Allow `0.0.0.0/0` or add your current IP. |
| `bad auth: Authentication failed` | Invalid username or password in `MONGODB_URI` | Verify database user credentials in Atlas Database Access. If your password contains `@` or `#`, URL-encode them. |
| `EADDRINUSE: address already in use :::5000` | Another process is already running on port 5000 | In PowerShell, run: `Get-Process -Id (Get-NetTCPConnection -LocalPort 5000).OwningProcess \| Stop-Process -Force` |
| `Invalid payment signature` | Signature mismatch or altered key secret | Ensure `RAZORPAY_KEY_SECRET` matches the key ID used in Razorpay Dashboard. |
| `Cannot transition order from X to Y` | State machine enforcement | Orders can only progress forward: `placed` &rarr; `processing` &rarr; `shipped` &rarr; `delivered`. |

---

## Placement Interview Talking Points

1. **Why integer paise instead of floating-point rupees?**
   - In floating-point arithmetic (`0.1 + 0.2 !== 0.3`), accumulative rounding errors can lead to transaction mismatches with banks and payment gateways. Storing integers represents the smallest atomic unit of currency (paise for INR, cents for USD), guaranteeing 100% precision.
2. **Why preserve the raw body Buffer for webhooks?**
   - Webhook HMAC-SHA256 signatures are calculated over the exact bytes sent across the wire. If Express parses the JSON and then re-stringifies it, altered keys or whitespace differences invalidate the cryptographic signature. Using `express.json({ verify: (req, res, buf) => { req.rawBody = buf; } })` preserves the exact original payload.
3. **How is inventory race condition / overselling prevented?**
   - The inventory update checks available stock and decrements it in one operation. A transaction makes all the items and the order succeed or fail together. A unique customer and checkout key prevents repeat purchases from network retries.
4. **Why is `timingSafeEqual` used for payment signature verification?**
   - Standard string comparisons (`===`) exit early on the first differing character, leaking execution timing information that can allow attackers to perform timing-based forgery attacks. `crypto.timingSafeEqual` takes constant time regardless of where discrepancies occur.

---

## Personalized Product Recommendation Engine

ShopSphere includes a **deterministic, hybrid product recommendation engine** built directly inside the Express + MongoDB backend with zero paid APIs and zero external ML infrastructure.

> **Honest framing:** This is an algorithmic hybrid Information Retrieval (TF-IDF + cosine similarity) and item-to-item Collaborative Filtering engine — **not** a trained neural network or supervised ML model.

### Architecture Diagram

```mermaid
flowchart LR
  subgraph Client["React / Vite Storefront"]
    UI["Home / Product / Cart / Profile"]
    RC["RecommendationContext"]
    PX["Vercel Preview Proxy (/api/preview-recommendations)"]
  end

  subgraph Server["Express API (Vercel Serverless-Compatible)"]
    AUTH["recommendationAuth Middleware (JWT or HMAC Guest Token)"]
    VAL["Input Validator + Rate Limiters"]
    CTRL["Recommendation Controller"]
    SVC["recommendation.service.js (Scoped Micro-Cache)"]
    SIM["similarity.service.js (TF-IDF + Cosine)"]
    BEH["behaviour.service.js (Decay + Eligible Orders)"]
    COL["collaborative.service.js (Co-Occurrence Aggregations)"]
    RNK["ranking.service.js (Hybrid + Diversity + Explanations)"]
  end

  subgraph DB["MongoDB Atlas"]
    P[("Products")]
    O[("Orders")]
    UIX[("UserInteractions (TTL 90d)")]
    U[("Users")]
  end

  UI --> RC
  RC --> PX --> AUTH
  RC --> AUTH
  AUTH --> VAL --> CTRL --> SVC
  SVC --> SIM
  SVC --> BEH
  SVC --> COL
  SIM --> RNK
  BEH --> RNK
  COL --> RNK
  SVC --> P
  BEH --> O
  BEH --> UIX
  COL --> O
  COL --> UIX
  AUTH --> U
```

### Recommendation Data-Flow Diagram

```mermaid
sequenceDiagram
  actor User as Shopper / Guest
  participant FE as Storefront
  participant API as /api/v1/recommendations
  participant DB as MongoDB

  User->>FE: View / Search / Add to Cart
  FE->>API: POST /interactions (Bearer JWT or signed X-Guest-Session)
  API->>API: Reject 'purchase', validate payload, check opt-out
  API->>DB: Insert UserInteraction (unique bucketed dedupeKey)
  API->>API: Invalidate per-instance actor cache

  User->>FE: Visit Home / Product / Cart
  FE->>API: GET /personalized (or /similar, /frequently-bought-together, /trending)
  API->>DB: Check authoritative User.personalizationEnabled & clearedAt
  API->>DB: Load bounded catalog + interactions + eligible orders
  API->>API: Compute TF-IDF, decayed profile, co-occurrence, hybrid score
  API->>API: Exclude inactive/OOS, diversify categories, pick honest reason
  API-->>FE: Ranked items + reason labels + basis metadata
```

### How Ranking Works

1. **Content-Based Filtering (`similarity.service.js`):**
   - Tokenizes `name` (×3), `category` (×2), optional `brand` (×2.5), optional `tags` (×2), optional `attributes` (×1), and `description` (×1) with stop-word removal and conservative suffix normalization.
   - Builds sublinear TF × smoothed IDF vectors: $\text{idf}(t) = \ln\left(\frac{N + 1}{\text{df}(t) + 1}\right) + 1$.
   - Computes sparse L2-normalized **cosine similarity** in `[0, 1]` plus exact category match and Gaussian log-price proximity:
     $\text{priceSim}(a, b) = \exp\left(-\frac{(\ln p_a - \ln p_b)^2}{2\sigma^2}\right)$
   - Handles missing optional fields (`brand`, `tags`, `attributes`) and identical demo prices (e.g. ₹1) cleanly with zero division-by-zero errors.

2. **Behaviour Weighting & Recency Decay (`behaviour.service.js`):**
   - Configurable default intent weights (`server/src/config/recommendations.js`): `view: +1`, `search: +2`, `wishlist: +3` *(reserved; wishlist events are not currently recorded for recommendations)*, `add_to_cart: +5`, `remove_from_cart: -2`, `purchase: +10`.
   - Exponential recency decay with a 14-day half-life: $w(t) = w_{\text{base}} \cdot e^{-\ln(2)\,\Delta t / t_{1/2}}$.
   - **Trusted purchase signals only:** Client-submitted `purchase` events return HTTP `400`. Purchase signals are derived strictly from backend `Order` documents matching `buildEligibleOrderFilter()`:
     - Included: paid, non-cancelled `razorpay` orders and non-cancelled, non-failed `cod` orders.
     - Excluded: cancelled orders, failed payments, unpaid online orders, and `demo` transactions.

3. **Item-to-Item Collaborative Filtering (`collaborative.service.js`):**
   - Computes normalized cosine co-occurrence over distinct buyer/actor baskets using bounded MongoDB aggregations:
     $\text{co}(i, j) = \frac{|U_i \cap U_j|}{\sqrt{|U_i|\cdot|U_j|}}$
   - Enforces minimum support and co-occurrence thresholds (`>= 2`).
   - **Truthful fallback labels:** `frequently-bought-together` returns `basis: 'co_purchase'` (*Frequently Bought Together*), `'co_interaction'` (*Often Explored Together*), or `'related_fallback'` (*Related Products You May Consider*) — never misrepresenting sparse data.

4. **Hybrid Ranking & Cold-Start Strategy (`ranking.service.js`):**
   $S(u, p) = w_c\,C(u,p) + w_b\,B(u,p) + w_{cf}\,CF(u,p) + w_p\,P(p) + w_r\,R(u,p)$
   - Default weights: `content: 0.30`, `behaviour: 0.25`, `collaborative: 0.20`, `popularity: 0.15`, `recency: 0.10`.
   - **Cold-start renormalization:** Missing signals (e.g. new user, guest with no activity, sparse co-purchases) are removed from the denominator so active weights always sum to `1.0`.
   - Enforces active & `stock > 0` filtering, deduplication, soft category-diversity capping (max 2 per category before relaxing for small catalogs), repetition dampening, deterministic tie-breaking (`score DESC, rating DESC, numReviews DESC, _id ASC`), and explanations mapped strictly to the dominant signal.

### Database Schema & Indexes

- **New collection `userinteractions` (`server/src/models/UserInteraction.js`):**
  - `user` (ObjectId ref `User`), `guestId` (opaque UUID string), `eventType` (`view | search | add_to_cart | remove_from_cart`), `product` (ObjectId ref `Product`), `category`, `searchQuery` (PII-sanitized & length-bounded), `dedupeKey`, `createdAt`.
  - Indexes: unique `{ dedupeKey: 1 }`, `{ user: 1, createdAt: -1 }`, `{ guestId: 1, createdAt: -1 }`, `{ eventType: 1, product: 1, createdAt: -1 }`, `{ eventType: 1, createdAt: -1 }`, and TTL `{ createdAt: 1 }` (`expireAfterSeconds: 7776000` = 90 days).
- **Additive optional fields (zero migration/backfill required):**
  - `Product`: `brand`, `tags`, `attributes`.
  - `User`: `personalizationEnabled` (default `true`), `personalizationClearedAt` (default `null`).

### API Endpoints (`/api/v1/recommendations`)

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/guest-session` | Public (rate-limited) | Issue HMAC-SHA256 signed opaque guest session token |
| `GET` | `/personalized` | Optional JWT / signed guest | Hybrid personalized feed (cold-start fallback supported) |
| `GET` | `/similar/:id` | Public | Content-based similar products (ObjectId or slug) |
| `GET` | `/frequently-bought-together/:id` | Public | Co-purchase / co-interaction / related fallback |
| `GET` | `/trending` | Public | Time-decayed engagement + eligible orders (or rating fallback) |
| `GET` | `/recently-viewed` | Optional JWT / signed guest | Chronological deduped recent views with live stock |
| `POST` | `/interactions` | JWT or signed guest | Track `view`, `search`, `add_to_cart`, `remove_from_cart` (`purchase` rejected) |
| `DELETE` | `/history` | JWT or signed guest | Delete interactions & stamp `personalizationClearedAt` |
| `GET` / `PATCH` | `/preferences` | JWT required | Read/toggle `personalizationEnabled` |

### Privacy, Security & Serverless Caching

- **Signed guest sessions:** Raw unsigned `X-Guest-Id` UUIDs are rejected. Guest tokens are HMAC-SHA256 signed (`v1.<payload>.<sig>`) using a purpose-separated key derived from `RECOMMENDATION_GUEST_SECRET` (or `JWT_SECRET` when unset) and verified with `crypto.timingSafeEqual`.
- **Reset-on-login isolation:** On sign-in, sign-out, or account switch, the client immediately purges its guest token and local dedupe cache — guest activity is **never** automatically imported into authenticated accounts.
- **No cross-account leaks & instant opt-out:** Authoritative `User.personalizationEnabled` and `User.personalizationClearedAt` are always read from MongoDB before touching the per-instance micro-cache. Clearing history deletes interactions and stamps `personalizationClearedAt` without deleting real `Order` receipts.
- **Vercel serverless awareness:** The in-memory `ScopedMicroCache` (15s personalized / 30s public TTL, max 250 entries) is strictly opportunistic per instance and is **not** shared or persistent across serverless instances. Vercel branch previews route through `client/api/preview-recommendations.js` (same-origin, strict route/method allowlist, no cookie forwarding) to avoid CORS errors.
- **Failure isolation:** Recommendation API failures degrade safely to empty/fallback payloads so authentication, browsing, cart, checkout, and payments are never interrupted.

### Complexity Analysis

Let $N$ = bounded catalog size ($le 250$), $L$ = average tokens per product, $H$ = bounded user history ($le 200$ events + $le 50$ orders), $B$ = bounded co-occurrence orders ($le 500$).

- **TF-IDF Indexing:** $O(N \cdot L)$ time, $O(N \cdot L)$ space (cached per instance for 30s).
- **Similarity / Hybrid Ranking:** $O(N \cdot \bar{t})$ where $\bar{t}$ is sparse vector overlap, plus $O(N \log N)$ deterministic sort.
- **Collaborative Filtering:** Bounded MongoDB `$match -> $sort -> $limit -> $group` aggregation; $O(B \cdot \bar{k}^2)$ worst-case basket counting in memory where $\bar{k}$ is items per order.

### Measured Performance Benchmarks

Measured locally on **Node.js `v26.3.0` (win32)** against an isolated `MongoMemoryReplSet` via `npm --prefix server run benchmark:recommendations` *(these are local in-memory measurements, not production Atlas network latencies)*:

| Scenario (Fixture) | Operation | p50 | p95 | p99 |
| :--- | :--- | ---: | ---: | ---: |
| **Current catalog** (17 products, 25 users, 300 interactions, 60 orders) | `personalized` (uncached) | 9.50 ms | 12.53 ms | 14.49 ms |
| | `personalized` (micro-cached) | 0.55 ms | 1.10 ms | 1.72 ms |
| | `similar` (uncached) | 1.83 ms | 3.72 ms | 4.07 ms |
| | `frequently-bought-together` (uncached) | 2.35 ms | 3.21 ms | 3.61 ms |
| | `trending` (uncached) | 3.53 ms | 4.75 ms | 6.38 ms |
| | `recently-viewed` | 2.18 ms | 3.16 ms | 4.11 ms |
| **Growth scale** (120 products, 80 users, 2,000 interactions, 300 orders) | `personalized` (uncached) | 16.22 ms | 18.86 ms | 22.96 ms |
| | `personalized` (micro-cached) | 0.43 ms | 1.16 ms | 1.31 ms |
| | `similar` (uncached) | 3.72 ms | 4.96 ms | 9.85 ms |
| | `frequently-bought-together` (uncached) | 3.90 ms | 5.96 ms | 6.73 ms |
| | `trending` (uncached) | 11.84 ms | 18.55 ms | 19.49 ms |
| | `recently-viewed` | 1.20 ms | 2.68 ms | 3.24 ms |

### Testing Commands

```powershell
# Recommendation unit + HTTP/MongoDB integration suite (19 tests)
npm --prefix server run test:recommendations

# Reproducible isolated performance benchmark
npm --prefix server run benchmark:recommendations

# Existing regression suites
npm --prefix server run test:checkout
npm --prefix server run test:email
npm --prefix client test
npm --prefix client run build
```

### Current Limitations & Future Improvements

- **Small catalog / sparse history:** With a small catalogue and sparse eligible purchase history, collaborative filtering naturally falls back to `related_fallback` until sufficient multi-buyer orders accumulate.
- **No precomputed offline batch matrix:** Item-to-item co-occurrence runs bounded aggregations on read. At 10k+ products, move to scheduled materialized item-similarity documents or Redis caching.
- **No wishlist signal yet:** The `wishlist` weight slot is reserved in `config/recommendations.js` but inactive until wishlist interaction tracking is enabled.
- **Cross-instance cache coherence:** Micro-cache invalidation is per Vercel instance; global invalidation relies on authoritative MongoDB `personalizationEnabled` / `personalizationClearedAt` checks (or Redis pub/sub in a future iteration).

### Interview Talking Points (Recommendation Engine)

- **Why hybrid instead of pure collaborative filtering?** Solves cold-start for new users and small catalogs immediately via TF-IDF content similarity and Bayesian popularity, while smoothly blending real co-purchase signals once thresholds are met.
- **Why reject client `purchase` events?** Prevents metric spoofing; deriving purchase intent solely from non-cancelled paid Razorpay / valid COD `Order` documents guarantees data integrity.
- **How did you secure guest recommendations without login?** HMAC-SHA256 signed opaque guest tokens verified with `timingSafeEqual`, unsigned UUID rejection, and strict reset-on-login isolation so sessions never bleed across accounts.
- **How did you keep it honest in the UI?** UI headings reflect the exact backend `basis` flag (*Frequently Bought Together* vs *Related Products You May Consider*, *Trending Products* vs *Top-Rated Products*) and card chips reflect the dominant scoring signal.

## Remaining Production-Hardening Considerations

For a full enterprise production release beyond the placement portfolio scope:
1. **Live Mode Transition**: Replace Test Mode keys with Razorpay Live credentials and register a production webhook URL with SSL.
2. **Image CDN Hosting**: Replace direct Unsplash URLs with Cloudinary, AWS S3, or Cloudflare Images for client image uploads.
3. **Larger-catalogue scaling**: Redis category and search-metadata caching is implemented. Consider indexed search, materialized similarity data and additional read caching only after measuring larger workloads; keep checkout pricing and inventory authoritative.
4. **Email/SMS Notifications**: Resend provides transactional order-confirmation acceptance tracking; add Resend delivery webhooks and an SMS provider for delivery/bounce and shipping updates.
5. **CSRF & Refresh Token Rotation**: Implement HTTP-only cookies with rotating refresh tokens for enhanced session security.


### Isolated Vercel recommendations preview

- The frontend branch `feat/personalized-recommendations` uses the protected backend branch alias configured in its preview-only `VITE_API_URL` (the exact HTTPS API base in `client/lib/previewBackend.js`).
- The backend must use the separate preview database and JWT configuration. Neither the proxies nor the preview branch should use the production API as a fallback.
- Keep Vercel Authentication enabled on both previews. Authorize the frontend project in the backend project's Trusted Sources for Preview → Preview. Vercel supplies its runtime OIDC token in the function request; the shared server-only transport forwards it as `x-vercel-trusted-oidc-idp-token`. User bearer and guest-session credentials remain separate.
- Missing configuration or identity fails closed with HTTP 503; an inaccessible protected backend returns a safe HTTP 502. No browser cookies, caller-supplied destination, or redirect are forwarded.
- The exact backend alias is pinned deliberately for this isolated branch. If migrating this feature to a different preview branch/project, review and replace that allowlist entry with the new isolated backend alias; do not add the production alias.

The same preview-only transport also serves existing cart, order history, health,
admin and payment routes through `/api/preview-store`. The allowlist rejects
webhooks and other unrequested endpoints; bearer credentials and checkout
idempotency keys are preserved only as required, with the backend retaining its
ownership and administrator checks. Inactive catalogue reads require an actual
preview administrator. Preview builds route these requests same-origin even if
the API URL is missing or points at production. The backend additionally rejects
any preview MongoDB URI that does not explicitly select `shopsphere_preview`
before connecting, and pins the selected database at connection time.

Run the preview transport unit tests with `cd client && npm test` and the
local isolated database/proxy integration tests with `cd server && npm run test:preview`.
The integration test starts a temporary local replica set and simulates the
Vercel service-identity boundary without contacting any hosted deployment.

See [Monitoring & observability](docs/monitoring.md) for the admin-only operational dashboard and its sampling, retention and isolation limits.

[Load and performance testing](docs/load-testing.md) — reproducible isolated HTTP workload, cart-query optimization, measured results and the CI guardrail.

[Architecture and engineering guide](docs/architecture.md) — system diagrams, invariants, operational limits and architecture decisions.


## Author and copyright

Designed and developed by **[Aditya Kumar](https://aditya-portfolio-six-silk.vercel.app/)** ([GitHub](https://github.com/aadityakumar-netizen)).

Copyright © 2026 Aditya Kumar for original contributions to ShopSphere. See [COPYRIGHT.md](COPYRIGHT.md) for attribution and third-party notices. Existing license terms are unchanged.

## Privacy and responsible disclosure

[Privacy & data information](https://shop-sphere-beryl-tau.vercel.app/privacy.html) · [Security reporting](SECURITY.md)
