# ShopSphere 2.0 — Premium Hybrid, phases 1–2

The reusable identity uses an original orbital mark, midnight navy, teal, mint, neutral surfaces and amber reserved for ratings/offers/warnings. The brand name is ShopSphere (no domain suffix). Inter and Manrope are bundled as licensed local font subsets with their OFL notices. Manrope is used for display typography instead of Plus Jakarta Sans.

- Design tokens: `client/src/design/tokens.css`, exposed in the Tailwind configuration.
- Reusable components: `client/src/design/primitives.jsx` and `components.css` (logo, action buttons, surfaces, badges, fields).
- Preview-only interactive gallery: `/design-system`, also available in local Vite development. The gallery doesn't mount auth/cart/recommendations providers and does not call any API.
- Existing storefront: branding and visual tokens applied to shared navigation/footer, product cards, auth and actions without replacing business logic or page layouts. Full page redesigns are later phases.
- Preview safety: `feat/ui-ux-redesign` has an explicit build marker and database guard. The existing API proxy checks must stay in force. For connected browsing the server-only transport explicitly pins this exact Git preview branch to the existing protected recommendations preview backend (isolated database `shopsphere_preview`), regardless of inherited `VITE_API_URL` values. All other preview branches still require their exact configured isolated API URL. Runtime Vercel OIDC and existing Trusted Sources remain mandatory. Never point this branch at production. The gallery works without database/payment configuration; the storefront fails closed without preview runtime identity or when the approved backend is unavailable.
- Release gate: review the gallery and existing storefront on preview first. Do not merge or promote until separately approved.

Run `npm test` in client and `npm run build` for the client build. Backend integration tests must use temporary isolated databases and test credentials, never production.
