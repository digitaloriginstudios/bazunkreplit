# Bazunk Social operations

Open **Bazunk Social** in the sidebar in Bazunk admin. The overview shows open profile and video reports, uploads, recent plays, placements and feature-flag status. It links to existing account, video, placement and commission tools. The Content tab lists Social content by type and creator username. Public collections appear in the inventory; private collections and wishlists remain private.

Use the switches in Social rollout to change individual flags. **Turn all on** and **Turn all off** apply every Social flag in one transaction in the displayed environment. Each changed flag gets an audit entry. History and rollback are available in Feature Toggles.

- **Profile reports** — review the allegation and use Account moderation for account actions. Record a review note to close the report without changing marketplace access.
- **Copyright** — the public form at `/legal/social-copyright` issues a reference and asks for a content link, claimant details and confirmation of authority. Review the complaint, use the appropriate moderation or rights-holder process, then record the outcome. Recording the outcome does not remove the content or contact the claimant.
- **Commission signals** — review recent attributed orders where a creator is also a party to an order, or where a payment reference spans distinct buyers or affiliate codes. Signals are for investigation. Reversals, holds and payouts use the existing affiliate tools.
- **Stream usage** — Cloudflare provides account-wide stored minutes, storage capacity and delivered minutes over seven completed UTC days. The API caches the readings for two minutes. If the Stream token lacks GraphQL analytics access, configure an account-scoped `CLOUDFLARE_STREAM_ANALYTICS_TOKEN` on the API. Missing readings appear as unavailable.

## Verification

- Run `pnpm --filter @workspace/api-server exec node --test test/socialOps.test.mjs`. It uses embedded PostgreSQL and mocked Cloudflare responses.
- Run `node tests/mobile/social-ops.mjs` with Playwright installed under `tests/mobile` and `BASE_URL` pointed at the local frontend. The script intercepts API requests. It covers copyright submission and retry, report resolution, missing metrics and layout at mobile and desktop widths.
- Before launch, configure Cloudflare Stream and verify upload without a caption file, moderation and signed playback with a staging account. Check Stream usage with real credentials and rehearse the reporting and affiliate-review workflows. Keep the individual Social feature flags off until these checks pass.
