# Cloudflare hosting migration: isolated verification

2026-12-30 KST; base main 3ebf1d1436cb77dcad07243dead1e1f4c61d52c8. This branch does **not** change the Vercel production host, Supabase schema, database, integration credentials, or authority boundaries. Do not merge this preparation into main or promote the preview as production until the gates below pass.

## Architecture and current evidence

The existing Next.js 16 App Router remains intact, including 14 pages, 8 route handlers, and proxy. The official Cloudflare vinext adapter can build it without changing application logic. Cloudflare static assets are separate from server modules. The Cloudflare-only entrypoint is deliberately fail-closed: GET/HEAD on the home page and its assets only, no login, no POST, no private/public project reads, and no provider calls. Responses are noindex and no-store. Existing Vercel Next.js commands still work.

- Local compatibility check: 100% supported; no partial or unsupported imports.
- Local vinext build and original Next.js build: pass; typecheck and lint pass; Phase 52 and Phase 53A contract tests pass.
- Local isolated Worker: home 200; 10 referenced assets 200; login/dashboard/provider callback/public project and POST 503; noindex/no-store present.
- Vercel production homepage: HTTP 200; not modified.
- Cloudflare account dashboard confirmed Workers Free ($0), 4,558 of 100,000 requests today and 10 ms CPU per request. The isolated Worker was deployed using the official cf CLI authenticated through the documented Wrangler auth token command in process memory only (no token persisted or emitted). Live preview: https://buildmap-preview.gycha0109.workers.dev/ ; version 9fbc120d-4f95-456c-9ea2-0db951975f7c. Three repeated checks confirmed HTTP 200 home, 10/10 assets, restricted routes/POST 503, noindex/no-store. Vercel still returned HTTP 200. No paid plan, extra binding, database change, or provider redirect changed.
- Official Free plan: 100,000 requests/day account-wide, 10 ms CPU per invocation; SSR and auth can exceed 10 ms. Actual Cloudflare GraphQL analytics shortly after deployment measured HTTP 200 invocations (7 requests): CPU P50 71.725 ms, P99 169.037 ms, zero runtime errors. Restricted 503 invocations (16): P50 0.395 ms, P99 1.347 ms, zero runtime errors. The successful home render is still substantially above the published 10 ms Free budget; runtime rollover can permit occasional over-limit success. This is an independent production-cutover blocker, not proof of free-tier viability. Public home prerendering can reduce load; actual private/dynamic routes still require measured optimization. The local wall-clock measurements are not CPU measurements.
- Dependency audit identified existing Next.js and Zod findings plus adapter transitive findings; no automatic force downgrade/upgrade. Review exposure and patched versions before production, retest exact versions.

References: https://developers.cloudflare.com/workers/static-assets/migration-guides/vercel-to-workers/nextjs/ , https://developers.cloudflare.com/workers/platform/pricing/ , https://developers.cloudflare.com/workers/platform/limits/ .

## Credential/redirect blockers (no values)

The official Vercel CLI enumerated seven Production Secret variables; official env pull returned only [SENSITIVE] placeholders. The original local checkout has only .env.example, and its local DB work script does not hold integration credentials. Never attempt to bypass that restriction or replace encryption keys. No secrets are in this branch.

For a fully connected Cloudflare hosting environment, use the authorized configuration channel:
- Supabase: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (public client key). Existing project, RLS, schema, and records unchanged. Add the new URL to the existing allowed redirect list without removing old entries; confirm auth email link behavior at /auth/confirm.
- Figma: FIGMA_CLIENT_ID, FIGMA_CLIENT_SECRET, FIGMA_OAUTH_STATE_SECRET, FIGMA_CREDENTIAL_ENCRYPTION_KEY, and new authorized FIGMA_REDIRECT_URI or NEXT_PUBLIC_SITE_URL. The state/encryption originals must match existing stored encrypted credentials and provenance. Add an allowed /api/integrations/figma/callback to the existing provider app; do not revoke previous redirect/credentials.
- GitHub: GITHUB_APP_ID, GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET, GITHUB_APP_PRIVATE_KEY, GITHUB_APP_SLUG, GITHUB_APP_STATE_SECRET, NEXT_PUBLIC_SITE_URL, optional GITHUB_APP_CALLBACK_URL (/api/integrations/github/callback). Existing Vercel env list did not show these; verify original configuration and GitHub App authorization before claiming parity.
- Notion: NOTION_CLIENT_ID, NOTION_CLIENT_SECRET, NOTION_OAUTH_STATE_SECRET, NOTION_CREDENTIAL_ENCRYPTION_KEY, optional NOTION_REDIRECT_URI (/api/integrations/notion/callback). Existing Vercel env list did not show these; verify original configuration, preserve encryption and add authorized redirect without deleting Vercel.
- AI: source uses AI SDK string model openai/gpt-5-nano via Vercel AI Gateway. Existing Vercel runtime may use automatic OIDC (not portable). External Workers require an authorized AI_GATEWAY_API_KEY or supported identity federation; preserve model/provider and explicit approved usage budget. Do not make paid model calls to establish preview. https://vercel.com/docs/ai-gateway/authentication-and-byok .

## Reversible release plan

1. DONE: confirmed Workers Free and authorized cf CLI authentication, deployed **only** buildmap-preview with the restricted Cloudflare entrypoint, verified live root/assets, restricted paths and headers. CPU sampling showed the Free budget is not yet established; no production domain/routing changes.
2. Obtain exact original secrets through authorized secure input (never chat, source, logs, screenshots). Configure build-time public values/runtime Worker bindings separately; preserve old Vercel values. Add new redirect URIs only with owner authorization where the provider requires it. Do not rotate old encryption keys or trigger any password/email or provider changes.
3. In a distinct connected test Worker, exercise signup/login, session refresh, private route rejection, project read, non-destructive Capture/Review/Decision tests on isolated account/project data; GitHub/Notion/Figma refresh zero persistence, explicit builder intent, disconnect/history preservation, approved provider callbacks, public/private boundaries, and AI fallback. No live data mutation without an authorized isolated test plan.
4. Verify free-tier CPU and request usage under normal and cold requests. If 10 ms is not viable, report the blocker instead of upgrading or weakening authorization/caching. Do not cache personalized pages or change RLS.
5. Only after exact-head CI and parity pass, prepare an independently reviewed release configuration with the real vinext handler, route/redirect plan and rollback. Keep https://build-map-six.vercel.app/ active until the new host passes verified production smoke. Existing protected-main PR workflow remains mandatory. Current preview must not become the production endpoint by itself.
