# Cloudflare free CPU migration benchmark (2026-12-30)

The original Vercel service remains unchanged. Every deployed version below was limited to the isolated read-only preview, used the existing signed-in account and ordinary authenticated RLS access, and blocked mutations/provider callbacks. Database fingerprints for 2 projects, 2 decision cards and 6 bindings remained identical throughout.

| Configuration | Measured HTTP 200 | P50 CPU | P99 CPU |
| --- | ---: | ---: | ---: |
| Original dynamic SSR | initial sample | 18.620 ms | 305.864 ms |
| Static shell / light API | 7 | 8.426 ms | 20.779 ms |
| Embedded queries | 13 | 5.202 ms | 24.783 ms |
| Framework-free Worker, unminified | 18 | 6.013 ms | 17.876 ms |
| Framework-free Worker, minified | 21 | 5.141 ms | 16.007 ms |
| Single owner-scoped joined query | 22 (aggregate) | 4.096 ms | 21.776 ms |
| Official Auth + PostgREST components and pinned SSR storage | 71 aggregate / 81 browser successes | 5.406 ms | 15.495 ms |

Last experimental sample (2026-12-30 01:15:44–01:18:23 UTC) P75 7.093 ms / P90 9.298 ms / P95 11.805 ms, zero errors. Adaptive analytics count can differ from browser-observed count. The 151 KiB experimental bundle had startup time 3 ms; previous full public SDK bundle 253 KiB/startup 10 ms. No re-login was needed. The component experiment depends on a pinned SSR package internal storage module and is not a recommended production implementation. Both bundles passed identical synthetic login-cookie, refresh-cookie, revoked-session, CSRF and write-denial tests. The experimental deployment was rolled back to the stable public SDK version 415e38cb.

Cloudflare documents the Free allowance as 10 ms per request, with occasional overage grace; consistent overage terminates execution (error 1102). All measured success does not prove compliance. See https://developers.cloudflare.com/workers/platform/limits/ and https://developers.cloudflare.com/workers/platform/pricing/ . Paid Workers minimum is $5/month; no upgrade was made. Supabase getClaims does not detect server-side session revocation while an unexpired JWT remains valid, unlike getUser; security semantics were preserved. See https://supabase.com/docs/guides/auth/server-side/advanced-guide .

Zero-cost architectural candidate: Cloudflare static member shell plus narrowly scoped same-origin proxy, with official Supabase Auth/RLS SDK in Supabase Edge Functions. Existing organization is Free, currently no functions. Published free quota 500,000 invocations and 2s CPU per worker (150s wall clock). See https://supabase.com/docs/guides/functions/pricing and https://supabase.com/docs/guides/functions/limits . This removes Vercel but uses the existing managed database provider for server computation. It is not proof of full feature parity yet.
