import { AsyncLocalStorage } from "node:async_hooks";
import { createServerClient,parseCookieHeader,serializeCookieHeader } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
export type Client=ReturnType<typeof createServerClient>;
export type ContextEnv={url:string;publicKey:string};
type Context={client:Client;updates:string[]};
const scope=new AsyncLocalStorage<Context>();
export async function createClient():Promise<Client>{
 const context=scope.getStore();
 if(!context)throw Error("Missing request context");
 return context.client;
}
export async function runWithContext(request:Request,env:ContextEnv,handler:()=>Promise<Response>,makeClient?: (request:Request)=>SupabaseClient){
 const jar=new Map(parseCookieHeader(request.headers.get("Cookie")??"").map(c=>[c.name,c.value]));
 const updates:string[]=[];
 const client=makeClient?makeClient(request):createServerClient(env.url,env.publicKey,{
  cookieOptions:{path:"/",sameSite:"lax",secure:true,httpOnly:true},
  cookies:{getAll:()=>Array.from(jar,([name,value])=>({name,value})),setAll:(items)=>{for(const c of items){jar.set(c.name,c.value);updates.push(serializeCookieHeader(c.name,c.value,{...c.options,path:"/",secure:true,httpOnly:true,sameSite:"lax"}));}}},
 });
 return await scope.run({client,updates},async()=>{
  const response=await handler();
  const headers=new Headers(response.headers);
  for(const cookie of updates)headers.append("Set-Cookie",cookie);
  return new Response(response.body,{status:response.status,headers});
 });
}
