# BuildMap social sign-in

## Verified scope
- Supabase built-in Google/GitHub OAuth; identity only, no repository access, no Gmail scope, no AI model or billing activation.
- Existing email/password and 8-digit OTP recovery remain. Users without a verified email are not admitted. Supabase links identities to the same verified email account; the app uses the existing stable auth user identifier for profile and project ownership.
- Same-origin POST, official SDK PKCE S256 and provider state, exact Supabase authorize endpoint, fixed Cloudflare callback, HttpOnly Secure SameSite=Lax 10-minute consent intent. No token or secret printed or placed in source. External redirect restricted to exact host/path/provider. The backend rejects unrecognized providers.
- Google auth-only project and Web OAuth client configured; public publication must be verified before showing the Google button. GitHub login-only OAuth app is separate from the existing repository integration app.
- Test fixtures cover missing acknowledgement, unsupported provider, cross-origin rejection, no live service calls during fixture, minimum scopes, PKCE verifier cookies, stale/missing consent, bad code, verified email and matching identity, existing profile reuse; production start confirmed GitHub consent requests read-only email/profile.
- The official Google/GitHub providers incur no model usage. Existing free hosting plan maintained; no extra billing account linked.

## Future provider constraints
- ChatGPT: official identity-only authorization exists, currently select commercial partners. Request client ID: https://developers.openai.com/siwc/request-client-id . Partner approval and client review are required. Optional user-plan AI usage is a separate permission, not necessary for identity. No application submitted; no button until a production client is available.
- Claude: beta OAuth, Admin on a first-party Claude Console organization, a proven owned domain (DNS control; hosted shared domains do not qualify) and publication review: https://platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-with-claude-setup . Linked billing/Claude usage is separate. No application submitted, no button until the service can really authenticate.
