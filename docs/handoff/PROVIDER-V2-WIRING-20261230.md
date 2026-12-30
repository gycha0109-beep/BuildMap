# Provider V2 runtime wiring (source-only)

This branch contains the additive V2 migration foundation followed by actual original OAuth callback, read, action and UI wiring. No live provider request, original ciphertext access, actual key creation, production migration, or deployment was performed.

## Required configuration (names only)

- BUILDMAP_PROVIDER_V2_MODE: legacy (default), staged (new authorization only), active (new verified reads only; no legacy fallback). Both Edge services must get the same mode; keep original Vercel in legacy with its own untouched environment.
- Figma: FIGMA_CLIENT_ID_V2, FIGMA_CLIENT_SECRET_V2, FIGMA_REDIRECT_URI_V2, FIGMA_OAUTH_STATE_SECRET_V2, FIGMA_CREDENTIAL_ENCRYPTION_KEY_V2, FIGMA_CREDENTIAL_PROOF_KEY_V2, FIGMA_V2_APP_CONFIRMED=1 only after separately verifying the new registered app (not same client ID).
- Notion: NOTION_CLIENT_ID_V2, NOTION_CLIENT_SECRET_V2, NOTION_REDIRECT_URI_V2, NOTION_OAUTH_STATE_SECRET_V2, NOTION_CREDENTIAL_ENCRYPTION_KEY_V2, NOTION_CREDENTIAL_PROOF_KEY_V2, NOTION_V2_APP_CONFIRMED=1 only after separately verifying the new registered app (not same client ID).
- GitHub: same GITHUB_APP_ID, GITHUB_APP_CLIENT_ID, GITHUB_APP_SLUG; only additive GITHUB_APP_PRIVATE_KEY_V2, GITHUB_APP_CLIENT_SECRET_V2 (same App), GITHUB_APP_STATE_SECRET_V2, GITHUB_APP_CALLBACK_URL_V2, GITHUB_V2_SAME_APP_CONFIRMED=1 after verifying the same App ID and registration. Do not delete old GitHub keys, change installation, or create another GitHub App just for this migration.
- OAuth state secrets at least 32 bytes; V2 encryption/proof keys must be individual random 32-byte base64 values. No secrets in client code. Callback URIs must match the configured public application origin and original callback route.
- Runtime API provider route gate: BUILDMAP_EDGE_PROVIDER_V2_ROUTES=1, only after deployment approval and verified configuration/migrations. Existing Edge application provider action and write gates remain independent: BUILDMAP_EDGE_APP_PROVIDER_ACTIONS and BUILDMAP_EDGE_APP_WRITE_ENABLED. AI remains OFF unless separately approved.
- Original legacy state secrets are optional for historic proof validation; if absent, historical entries remain stored but a legacy signature is not falsely marked verified. Never copy old ciphertext to V2 and never re-sign old source proofs.

## Cutover sequence

1. Review and apply the three additive SQL migrations 22, 23, 24 only to the authorized database, after backup/schema comparison. Existing rows and RPCs remain unchanged.
2. In staged mode, initiate Figma or Notion via the existing owner-only read connection action. The server preflights existing continuity and stages a separately encrypted token after provider identity/resource verification. Existing Notion credential is not loaded or revoked. The callback redirects to integration page with generation ID; explicit Verify and activate form performs a fresh bounded resource read and signs activation. The Edge shell also redisplays an unfinished stage from owner-scoped status lookup; a stage older than 30 minutes is only abandoned when the owner requests a new authorization. No provider revoke is issued.
3. GitHub staged mode uses the historical active installation ID without creating/installing an App. The same App OAuth callback verifies exact installation, repo ID, owner ID and full name against historical DB binding. Store a separate v2 HMAC proof without altering its binding. Active mode uses only this proof against current historical fingerprint and an installation-scoped ephemeral token.
4. After real authorized verification and any provider-specific rollback considerations, operator explicitly changes mode to active. The active Figma/Notion reads use only V2 HMAC+AEAD generation, exact owner link and provider resource, V2 refresh lease/CAS. No legacy token access. Legacy disconnect actions intentionally blocked in migration mode; expired new staged credentials can be abandoned and historical bindings remain. Current V2 migration targets existing active single-authority bindings, not first-ever new connections or shared-authority groups; those remain blocked pending a separate feature/policy review.
5. New capture proofs are tagged v2, old stored proofs remain unmodified. Historical proof verification chooses the corresponding key by proof version. Never change a stored proof to conceal a missing legacy key.

No active migration is safe merely because software is deployed; actual OAuth provider authorization must be separately approved and checked. Provider token invalidation may occur on reauthorization even if old ciphertext is untouched. Separate registered Figma/Notion apps are required and must be independently verified by the account owner. The source cannot prove a provider-side registration or entitlement.

## Verification

- Actual disposable PostgreSQL 18 tested migration 22 owner and generation isolation, immutable old credentials; migration 23 exact GitHub old row preservation, cross-owner rejection and stale fingerprint rejection; migration 24 stage status/expired-only retirement.
- Deno check API index and generated 50-action index. Deno test (no --allow-net) handler.test.ts and provider-v2-wiring.test.ts exercised exact runtime callback, bad identity, separate staged verification, active read and proof, original fixture boundaries; synthetic GitHub RSA key only.
- Existing phase52 / phase53a regression contracts, TypeScript check, pure V2 crypto contract. No actual provider calls, no SQL against Supabase, no real credentials.
