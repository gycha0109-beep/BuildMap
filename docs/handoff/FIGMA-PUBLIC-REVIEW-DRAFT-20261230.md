# Figma public OAuth review preparation (draft, not submitted)

Provider UI verified 2026-12-30: original BuildMap and new BuildMap Cloudflare are both Draft, accessible only to the owner and team admins. The new Cloudflare application has read-only scopes. Publication is a separate action; public review is not yet requested. Do not publish the original app or expose its credentials. Official reference: https://developers.figma.com/docs/rest-api/oauth-apps/ and https://developers.figma.com/docs/rest-api/scopes/.

## Proposed review form (English)

- App name: BuildMap Cloudflare (existing app, no rename needed). Brand mark: existing BM BuildMap brand. Required raster logo should be approved and generated from the existing mark, not a new brand.
- Audience: Public (any Figma user); optional Community listing OFF unless explicitly approved. Audience cannot be changed after publishing.
- App description: BuildMap is a decision journal for people developing a project. Its optional Figma integration reads a user-selected design file or node and shows a bounded read-only preview. Users can choose individual observations to preserve as evidence for their own project decisions. BuildMap never creates, edits, deletes, shares, or changes permissions on the Figma files. Users can disconnect the authorization in Integrations.
- Website: https://buildmap-connected-preview.gycha0109.workers.dev/ (live, no cost for initial manual app).
- OAuth callback: https://buildmap-connected-preview.gycha0109.workers.dev/api/integrations/figma/callback (already configured).
- Scope justification: file_metadata:read confirms the selected file identity and label; file_content:read retrieves bounded selected page/node/file context for optional evidence. No write, comment or account-info scope. User must already have permission to view the file. Authorization is bound to authenticated BuildMap users; credentials encrypted on server, no access token exposed in browser data. The reviewer must understand the app intentionally does not use AI at launch.
- Privacy/support: public privacy and support contact information should be reviewed against actual storage and disconnect behavior, and published as appropriate before review; no approved standalone public policy located in current source. Do not give legal guarantees or expose actual user account credentials. The form may ask for additional exact fields; read before signing/submitting.

## Reviewer test instructions (proposed)
1. Use a dedicated, isolated reviewer BuildMap account (not the existing owner's account). Reviewer can create a fresh account on the live site; verify email delivery in advance. If an account is prepared, use synthetic data and scoped temporary credentials shared only in the provider's official review form after authorization. No personal project or original Notion/Figma file.
2. Log in and open Projects > create a sample private project, named Figma design-review demo. In Integrations > Figma, add a URL of a synthetic Figma design file that the reviewer is authorized to read.
3. Choose read access. OAuth uses Figma's own consent screen and asks only file_metadata:read + file_content:read. The reviewer can decline consent safely. Reopen and connect to see a bounded file/page preview.
4. Refresh Figma context; see file/node labels. Select one observation as evidence if desired. Review the saved source in Capture/Review, create and approve a manual Decision; nothing is automatically published to other users.
5. Disconnect read access; future preview reads stop. The selected Figma file itself is unchanged. Existing independent private project data remains intact.
6. Test unauthorized file, declined authorization, rate-limit (only if encountered; no repeated calls), signed-state and access ownership. Application reports unavailable and preserves prior records. Respect Figma API Retry-After; no automatic retries.
7. Current general fresh OAuth is deliberately disabled before provider approval. A narrowly scoped reviewer-only permission/configuration needs a safe plan validated against Figma's review mechanics before submission. Do not open general OAuth prematurely or ask reviewer to impersonate existing Figma owner. Actual separate reviewer account/file and verified review credentials are not yet created. Existing owner-only read authorization works; fresh shared link was provider-throttled, verified in local fixture without provider calls.

## Other providers
- Notion developer portal: original '빌드맵 연결' public OAuth; new 'BuildMap Cloudflare' private to development workspace. New owner read verified; general new-user OAuth publication pending. No changes yet.
- GitHub existing app BuildMap Johnny owner authenticated and existing installation read proven; public API unauthenticated GET returned 404, private suspected. Owner settings requires sudo to confirm install audience; no scope changes.
- No provider app public release, permission expansion, legal acceptance, review submission, external data transmission, or paid action is included in this draft.
