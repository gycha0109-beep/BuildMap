// The public landing page is generated from app/page.tsx as a static asset.
// If static routing fails, do not fall back to the expensive dynamic renderer.
// Authentication, provider callbacks and database access remain disabled until
// the separate production integration and free-tier CPU gates have passed.
export default {
  async fetch(): Promise<Response> {
    return new Response("BuildMap Cloudflare migration preview: login, database, and external integrations are not connected. The existing Vercel production service remains active.", {
      status: 503,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
        "X-BuildMap-Preview": "isolated-no-auth",
      },
    });
  },
};
