# ShopSphere 2.0 — Phase 11: performance and accessibility

The home page and application providers remain eager; other route components
and their page-specific styles load when navigated to. Protected routes still
check the authenticated user and admin role before rendering. The shared shell
stays mounted during route loading and displays a retryable page-level error if
a chunk fails to load.

Razorpay's official hosted Checkout SDK is not loaded on initial browsing.
It loads only when initiating an eligible gateway payment, with a shared
in-flight promise, timeout, and retry after failure. Existing order validation,
session checks, and server-side payment verification remain in place.

Simultaneous public category reads share one request, but the result is not
cached across requests. Superseded homepage catalogue requests are aborted.
Image decoding is asynchronous and product cards handle missing images, announce
add-to-cart feedback, and enforce the existing local stock limit.

Route titles identify the page without leaking record IDs; on pathname changes
the keyboard focus moves to the main landmark (not on query-only filter changes).
Loading status and recoverable route errors are announced.

## Build comparison

Production-mode Vite builds with the same local API configuration, measured
from their manifests (entry assets and recursively imported static chunks;
excluding lazy routes, fonts and images). Binary sizes below are decimal kB,
gzip level 9, rounded; network transfer depends on the server and browser.

| Initial assets | Before | After |
| --- | ---: | ---: |
| JavaScript, raw | 426.9 kB | 283.7 kB |
| CSS, raw | 123.2 kB | 40.2 kB |
| JavaScript + CSS, gzip | 150.7 kB | 101.4 kB |

Initial compressed JS + CSS decreased by about 33%. This is a bundle-size
measurement, not a Lighthouse score or real-user Web Vitals result. First visits
to lazy routes incur an additional chunk fetch.

To reproduce, run `npm run build -- --manifest` in `client` in production mode
using a safe local API URL. Inspect the entry and static-import graph in
`dist/.vite/manifest.json`; sum the raw and gzip-compressed sizes of its unique
JS/CSS assets.

## Regression verification

Client unit tests include deferred SDK load, failure/retry, timeout, concurrent
category requests, and page titles. Browser regressions use disposable local
MongoDB fixtures with local payment simulation, never production records.
