# BuildMap optimization review (2027-01-01)

Baseline: approved release a1139db7719cfea51128d0a67e5bd1c8a77a2088. This branch is isolated. **No production traffic switch, database migration, deletion of customer data, new cost, or user-facing design change.**

## Changes
- Community primary content no longer waits for optional right sidebar. The desktop sidebar loads after the main screen; widths <=1100px skip both list/detail side requests entirely. Widening the window reloads the visible sidebar once. Abort signals and route generation guard stale results.
- Opening notifications requests the full inbox once instead of separately fetching a count. Reuse the date formatter rather than building one for each row; skip rendering/loading an explicitly empty attachment list. Older API responses lacking metadata still use the current visibility-checked image endpoint.
- Profile history and optional fallback project list are read in parallel after the existing profile visibility check.
- Optimize generated release JS and CSS with existing locked Terser and Lightning CSS tools. Pin already-installed transitive packages as direct build dependencies (zero new package versions); do not remove dependencies that are used by the alternate Next/Vinext builds. Preserve stable asset links for compatibility, fingerprinted assets for normal release, original authored source, and existing server controls.
- Source-only OG editable SVG moved to docs/branding and removed from generated assets. It had no references; actual published OG PNG, icon, logo, and favicon remain. Generated old community fingerprint files are cleaned on repeat builds, matching the existing fast shell convention.
- DB source review confirms indexes already cover feed and project timelines, notifications, discussions, and image lookup. No schema changes without an observed bottleneck. Image metadata loading remains viewport-bounded; batching could be evaluated in a future isolated database test with larger data and authorization parity. Historical QA logs, alternative deployment scripts, and old UI used by documented review tools are not junk and remain.

## Evidence
Built exact baseline release assets vs candidate release assets, using actual browser HTML/JS/CSS under a local server; all API responses were synthetic fixtures intercepted by the browser, not production requests. Fixed simulated response delay 150ms, 3 samples each, 24 total across 390 and 1440 pixel widths. Primary ready is aria-busy=false observed in browser (wall times contain browser scheduling variation). No claim of real-production network timing.

| Screen | Baseline requests | Candidate requests | Baseline median | Candidate median |
|---|---:|---:|---:|---:|
| Mobile feed | 4 | 2 | 1198ms | 768ms |
| Mobile notifications | 6 | 3 | 1373ms | 1204ms |
| Desktop feed | 4 | 4 | 937ms | 1198ms |
| Desktop notifications | 6 | 5 | 1188ms | 902ms |

Desktop feed primary path is shorter by design, but observed wall-time did not improve in this small run. Don't claim a timing improvement there; repeat larger controlled tests before making performance guarantees. Candidate desktop sidebar renders with original content, and resizing mobile to desktop fetches it once. Screenshots four baseline/candidate pairs (both routes, both widths) were pixel identical, no horizontal overflow or page errors. Minified home and login smoke passes at both widths. Test fixture source retained for repeat runs.

| Release assets (unique five JS/CSS files) | Baseline | Candidate | Reduction |
|---|---:|---:|---:|
| Raw bytes | 233781 | 203035 | 13.2% |
| Gzip bytes (level 9 measurement) | 64215 | 57724 | 10.1% |

TypeScript pass. Proxy, community media and discussion contract tests: 9 passes; Node 24 requires --experimental-transform-types for discussion parameter properties. Wrangler release dry-run passed; no deployment or database calls occurred. npm lock-only audit reported no vulnerabilities; no cost incurred.

## Run again
From apps/web, use prior release's prepared assets folder and candidate local release folder:
- node scripts/prepare-cutover-full-qa.mjs --release --community-release --discussion-release --media-release (expects existing cutover-provider-stage package; generates files only)
- node scripts/community-optimization-browser.cjs <baseline_assets> <candidate_assets>
- node scripts/optimization-fast-smoke.cjs
- npm run typecheck
- node --experimental-transform-types --test scripts/cloudflare-full-app-proxy.test.mjs scripts/community-media-transport.test.mjs scripts/discussion-transport.test.mjs

For the Windows home PC, QA_CHROME can be set to its Chrome executable.

Rollback: current production remains the verified release before this work, Cloudflare version ed6b7fc2-1ed5-4fdd-a161-2497864cd6c2. If candidate is ever approved and deployed, reverting only static/Worker version suffices since no database schema or backend changes were introduced.

Separate recommendation: actual first-use and empty public feed onboarding still needs product review. Not changed in optimization.
