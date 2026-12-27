# ShopSphere 2.0 — Premium Hybrid, phases 1–2

The reusable identity uses an original orbital mark, midnight navy, teal, mint, neutral surfaces and amber reserved for ratings/offers/warnings. The brand name is ShopSphere (no domain suffix). Inter and Manrope are bundled as licensed local font subsets with their OFL notices. Manrope is used for display typography instead of Plus Jakarta Sans.

- Design tokens: `client/src/design/tokens.css`, exposed in the Tailwind configuration.
- Reusable components: `client/src/design/primitives.jsx` and `components.css` (logo, action buttons, surfaces, badges, fields).
- Preview-only interactive gallery: `/design-system`, also available in local Vite development. The gallery doesn't mount auth/cart/recommendations providers and does not call any API.
- Existing storefront: branding and visual tokens applied to shared navigation/footer, product cards, auth and actions without replacing business logic or page layouts. Full page redesigns are later phases.
- Preview safety: `feat/ui-ux-redesign` has an explicit build marker and database guard. The existing API proxy checks must stay in force. For connected browsing the server-only transport explicitly pins this exact Git preview branch to the existing protected recommendations preview backend (isolated database `shopsphere_preview`), regardless of inherited `VITE_API_URL` values. All other preview branches still require their exact configured isolated API URL. Runtime Vercel OIDC and existing Trusted Sources remain mandatory. Never point this branch at production. The gallery works without database/payment configuration; the storefront fails closed without preview runtime identity or when the approved backend is unavailable.
- Release gate: review the gallery and existing storefront on preview first. Do not merge or promote until separately approved.

Run `npm test` in client and `npm run build` for the client build. Backend integration tests must use temporary isolated databases and test credentials, never production.

## Phase 3 — Home and navigation

- Light sticky navigation with a category dropdown, scoped search, account menu, order access, cart count and a responsive mobile menu. The underlying routes and search event tracking are unchanged.
- Editorial home composition: product discovery hero, budget-selectable Smart Kit Builder, live category tiles, featured filtering and the existing recommendation and history sections. Catalogue failures have a retry affordance; category loading is independent of product loading.
- Footer contains functional destinations only. The original homepage headphone photo (Unsplash `photo-1505740420928-5e560c06d30e`) is now served locally from `public/images/home-headphones.jpg` for a reliable first paint; catalogue photos still come from product records.
- `client/src/design/storefront.css` holds responsive styling scoped to the homepage and shared navigation/footer. Other page layouts, preview proxy configuration and backend behavior are unchanged.

## Phase 4 — Catalogue and product discovery

- Dedicated catalogue composition with breadcrumb, responsive filter sidebar/mobile filter panel, active filter chips, truthful product totals, sort, grid/list views, compact pagination and new product cards using actual price, stock, imagery and ratings. Existing cart and product routes are retained.
- Search, category, availability, sorting, pagination, price, rating and view are URL-backed; reset returns to default filters while retaining the chosen view. In-flight catalogue requests are aborted/ignored when filters change. Shopper search strings are treated as literal text rather than regex expressions by the existing API.
- Price/rating filtering is compatible with the already deployed isolated backend. When active, it evaluates all server-filtered candidates in pages of 50 (up to 500 candidates), then paginates the exact matches. If the candidate set is larger or the catalogue changes while loading, the interface asks the shopper to narrow or retry rather than misreport partial results. No backend/proxy/environment changes are needed; for much larger catalogues, indexed server-side price/rating filters are the next scaling step.

## Phase 5 — Product details

- Two-panel editorial product layout with a responsive image stage, keyboard-dismissible native image viewer, copyable product link, actual product pricing/availability, rating count, and purchase summary. There is one product image in the current schema, so no fabricated gallery, variants, reviews, discounts, warranties or delivery promises.
- Quantity controls account for stock already represented in the cart and retain the ten-per-add selection limit. Cart feedback and Buy now retain the current cart/checkout semantics; server checkout remains authoritative for price, stock and order creation.
- Product navigation resets state and cancels outdated product requests. Product not found and retryable network errors are distinct, and a failed recommendation section cannot block purchasing. Existing view/cart recommendation tracking and provenance labels remain.
- Actual category, brand and optional attributes are displayed when present. Scoped details styling does not alter checkout, other page layouts, deployment protection, proxy configuration or backend data.

### Phase 6 — Cart & checkout
- Shared purchase surfaces: verified quote status, image fallback, item list, totals, responsive order summary, and checkout fields/selection cards.
- Cart quote is tied to the requested IDs and quantities; stale responses are ignored. Prices remain in integer paise. Missing items prevent a complete quote; saved details are explicitly estimates until validated.
- Delivery details are validated locally and on the backend. Payment methods keep the existing COD, Razorpay test and simulated payment flows. No card details are collected.
- An uncertain create-order response retains the existing checkout reference (no shipping details stored), and retries the same request rather than creating a new reference. Order creation remains authoritative for final price and inventory.

### Phase 7 — Order history & confirmation
- Search by product or order number, filter by recorded fulfillment state or outstanding Razorpay payment, and open the saved order directly. Empty, loading, network failure and zero-result states remain distinct.
- Order details reuse transaction surfaces, snapshot prices, an actual recorded-state timeline, responsive delivery and payment sections, and a printable order summary. No invented courier tracking or delivery estimates.
- Payment state is independent of fulfillment, demo completion never means paid, and only server-reported verified Razorpay records display gateway receipt information. Existing protected API endpoints and order lifecycle remain authoritative.
- Refreshes cancel superseded reads. Gateway actions cannot start while a mutation is pending or the order status is stale; callbacks are scoped to the originating order/session and verification remains server-side.

### Phase 8 — Authentication and customer account
- Shared responsive sign-in/registration form with explicit labels, password visibility, native autocomplete attributes, inline validation matching the backend, single-flight submission and sanitized server-error states. Login and registration preserve approved in-app protected destinations. Hardcoded quick-fill account passwords are no longer exposed by the sign-in UI; existing accounts and preview registration continue to work.
- Customer account uses a responsive identity panel, actual account details, order and shopping shortcuts, existing admin-only entry and a privacy settings surface. No unimplemented profile editing or password-reset actions.
- Recommendation preferences are keyed to the current session, show loading/retry on an unconfirmed read and do not claim success without a server response. Clearing history requires confirmation; purchase records remain untouched. No new backend routes, privilege changes, deployment configuration, or database schema.

### Phase 9 — Smart Kit Builder
- Responsive budget and category planner, per-category cost allocation, remaining budget, review-backed ratings, product links and image fallbacks; real alternatives show the resulting total and require a feasible kit.
- The multiple-choice knapsack optimizer, exact integer-paise math, stable ties, category selection and lock semantics are unchanged. Initial categories account for stock already in the cart.
- Manual refresh retains budget, categories and locks. Failed verification blocks addition until refreshed; changed prices or stock require explicit review before adding. All-or-nothing cart insertion revalidates the exact displayed picks with current cart quantities and a fresh complete catalogue. Superseded/unmounted requests are cancelled.
- No changes to backend, proxy routes, deployment protection or production configuration.

### Phase 10 — Admin dashboard
- Dedicated admin workspace with responsive navigation, truthful all-time server metrics, fulfillment distribution, inventory health, and seven-day order activity in India time. Paid totals are recorded order totals (including test-mode payments), not bank settlements or profit; the daily series is grouped by order creation date.
- Inventory includes archived records through the existing authenticated catalogue transport. Server pagination is always available; literal search/stock filters scan a complete bounded candidate set (500 maximum) and reject incomplete or changed results. Archive/restore retains product records; permanent deletion remains an explicitly confirmed legacy action, with a warning about outstanding orders.
- Product editing validates exact paise and integer stock, sends only changed fields, uses a native accessible dialog and prevents repeated save submissions. An unconfirmed mutation requires refresh rather than automatic retry. Editing stock sets an absolute count, so administrators must check current physical stock.
- Orders use server status/payment filters and pagination, bounded literal search, snapshot line items and expandable delivery details. The UI shows only legal forward transitions and disallows paid-order cancellation; server authorization and the transactional lifecycle remain authoritative. The admin UI cannot issue refunds or mark payments paid.
- Existing preview transport, authentication, data isolation and backend endpoints are unchanged. All new mutations were tested against an isolated local database only.
