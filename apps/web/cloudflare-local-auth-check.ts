import handler from "vinext/server/fetch-handler";
import { anonymousPublicFastPath } from "./lib/cloudflare/public-fast-path";

// Local-only check of the real app router, auth middleware and Supabase client.
// Do not use this entrypoint to serve a connected public Worker.
const localAuthCheckWorker = {
  async fetch(request: Request, env: unknown, context: unknown): Promise<Response> {
    const url = new URL(request.url);
    const readOnly = request.method === "GET" || request.method === "HEAD";
    const pathAllowed = url.pathname === "/login" || url.pathname === "/dashboard" || url.pathname === "/projects";
    if (!readOnly || !pathAllowed || !["127.0.0.1", "localhost"].includes(url.hostname) || request.headers.has("cookie") || request.headers.has("authorization")) {
      return new Response("Local anonymous auth check only", { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    const fast = await anonymousPublicFastPath(request, (env as { ASSETS: { fetch(request: Request): Promise<Response> } }).ASSETS);
    const response = fast ?? await handler.fetch(request, env, context);
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store");
    headers.set("X-Robots-Tag", "noindex, nofollow");
    headers.set("X-BuildMap-Preview", "local-anonymous-auth-check");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
};

export default localAuthCheckWorker;

