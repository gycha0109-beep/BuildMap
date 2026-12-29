import handler from "vinext/server/fetch-handler";

// This migration verification Worker is deliberately disconnected from the live database.
const previewWorker = {
  async fetch(request: Request, env: unknown, context: unknown): Promise<Response> {
    const path = new URL(request.url).pathname;
    const readonlyMethod = request.method === "GET" || request.method === "HEAD";
    if (!readonlyMethod || (path !== "/" && !path.startsWith("/_next/static/") && path !== "/favicon.ico")) {
      return new Response("BuildMap Cloudflare migration preview — login, database, and external integrations are not connected. The existing Vercel production service remains active.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
      });
    }
    const response = await handler.fetch(request, env, context);
    const headers = new Headers(response.headers);
    headers.set("X-Robots-Tag", "noindex, nofollow");
    headers.set("X-BuildMap-Preview", "isolated-no-auth");
    headers.set("Cache-Control", "no-store");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
};

export default previewWorker;
