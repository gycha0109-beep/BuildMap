# Versioned provider credential cutover

This is an isolated, additive cutover foundation. No production SQL, provider calls, new credentials, OAuth rotations or original ciphertext modifications were performed.

## Storage and trust

The private v2 table stores a separate generation for each existing active integration binding. Historical binding, project link, provider identity, resource ID and URL remain in place. The original Vercel ciphertext, legacy RPCs and historical evidence stay untouched. New credentials use AES-256-GCM with versioned context binding and separate server-side HMAC proofs; the owner-scoped RPCs disclose sealed data only, not plaintext. Staging does not activate a credential. A subsequent trusted fresh resource read must establish the same resource and generate an activation proof. The active reader checks both proofs and opens only v2 ciphertext. There is no fallback inside the v2 reader. Refresh uses a bounded lease and compare-and-swap. Retirement of the v2 generation leaves the legacy state untouched.

Figma requires the exact original provider user and file. Notion requires the exact original workspace and non-null authorizing user, with the same page/resource; a new bot is permitted. If the historical authorizer is absent or the authorization covers multiple active bindings, stop for explicit continuity review. No guessing or blanket approval.

The authenticated owner can interact with their own isolated credential RPC, but cannot mint the server HMAC or decrypt data with no server keys, cannot update old ciphertext, and cannot affect another owner. Server-side readers must verify proofs before any provider calls. No service-role key is required. Direct owner self-corruption of v2 state is not a trusted activation.

## Modes and next integration

- Unset or legacy: existing readers unchanged.
- staged: only verified v2 staging and activation adapter functions enabled.
- active: only the approved v2 reader/refresh adapter enabled.
- Use separately generated 32-byte standard-base64 encryption and proof keys for each provider (FIGMA_CREDENTIAL_ENCRYPTION_KEY_V2, FIGMA_CREDENTIAL_PROOF_KEY_V2, NOTION_CREDENTIAL_ENCRYPTION_KEY_V2, NOTION_CREDENTIAL_PROOF_KEY_V2). Never copy legacy ciphertext, reuse legacy keys, expose these keys or place them in browser env.

The new adapter is deliberately not wired into existing public OAuth callbacks or capture readers in this isolated phase. Setting these keys and mode alone does not switch the live app. Existing OAuth configuration requires the legacy encryption key, existing Notion callback may revoke prior token, and legacy provenance verification depends on former state/proof secrets. Before activation, add a mode-aware OAuth start/callback and explicit activation endpoint guarded by authenticated owner and same-origin policy; verify provider identity, exact linked resource and fresh read. Use v2 readers only after activation, update UI status, and preserve historical provenance without silently declaring unverifiable old signatures valid. Test provider-specific expiration and refresh semantics; do not enable old and new refreshers at the same time.

Operationally, an OAuth provider may invalidate or rotate an earlier token when reauthorization or refresh occurs. Original ciphertext preservation is not a guarantee that the old Vercel authorization still works. Establish provider-specific continuity/rollback and stop the previous refresher before any real OAuth action. A provider-supported distinct app may be needed. Mode rollback is a software rollback, not a token restoration. Keep v2 rollout staged and use a controlled, explicitly approved live verification, never automatic legacy-token revoke.

## Local verification

Disposable PostgreSQL 18, with no real project data:
- psql -v ON_ERROR_STOP=1 -f supabase/tests/provider_v2_fixture.sql -f supabase/migrations/20261230001429_buildmap_22_versioned_provider_credentials.sql -f supabase/tests/provider_v2_contract.sql

Run only against a disposable database; fixture creates synthetic roles/schema. SQL contract ends in rollback.
- From apps/web: node --experimental-strip-types scripts/provider-v2-contract.mjs
- From apps/web: node scripts/phase52-figma-contract.mjs

Contract verifies owner isolation, wrong provider/workspace/resource, exact preservation of v1 records and bindings, stage vs active, refresh CAS, changed binding rejection and retirement.
