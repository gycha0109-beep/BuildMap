import { createServerClient, parseCookieHeader, serializeCookieHeader } from "@supabase/ssr";
import type {Env} from "./connected-preview";
export function standardClient(request: Request, env: Env, headers: Headers) {
  const cookies = new Map(parseCookieHeader(request.headers.get("cookie") ?? "").map(c=>[c.name,c.value]));
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions: { path: "/", sameSite: "lax", secure: true, httpOnly: true },
    cookies: {
      getAll: () => Array.from(cookies, ([name,value])=>({name,value})),
      setAll: (items, cacheHeaders) => {
        for (const c of items) { cookies.set(c.name,c.value); headers.append("Set-Cookie", serializeCookieHeader(c.name,c.value,{...c.options,path:"/",secure:true,httpOnly:true,sameSite:"lax"})); }
        for(const [name,value] of Object.entries(cacheHeaders ?? {})) headers.set(name,value);
      },
    },
  });
}
