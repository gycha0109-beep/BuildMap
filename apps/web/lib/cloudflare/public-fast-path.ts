type StaticAssets = { fetch(request: Request): Promise<Response> };

function isAnonymousDocument(request: Request) {
  return (request.method === "GET" || request.method === "HEAD") &&
    !request.headers.has("cookie") && !request.headers.has("authorization") &&
    !request.headers.has("rsc") && !request.headers.has("next-action") &&
    !request.headers.has("next-router-state-tree") &&
    (request.headers.get("accept") ?? "").includes("text/html");
}

// Only short-circuit requests that have no possible session material. All other
// requests, including authenticated and RSC/server-action requests, use the
// existing Next/vinext auth and authorization logic without modification.
export async function anonymousPublicFastPath(request: Request, assets: StaticAssets): Promise<Response | null> {
  if (!isAnonymousDocument(request)) return null;
  const url = new URL(request.url);
  if (url.pathname === "/dashboard" || url.pathname === "/projects" || url.pathname.startsWith("/projects/")) {
    return new Response(null, { status: 307, headers: { Location: "/login", "Cache-Control": "no-store" } });
  }
  if (url.pathname !== "/login" || url.search !== "") return null;
  const assetUrl = new URL("/__buildmap-static/login", url.origin);
  const result = await assets.fetch(new Request(assetUrl, { method: request.method }));
  if (result.status !== 200 || !(result.headers.get("content-type") ?? "").includes("text/html")) return null;
  const headers = new Headers(result.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-BuildMap-Fast-Path", "anonymous-login-static");
  return new Response(result.body, { status: 200, headers });
}
