import {AsyncLocalStorage} from "node:async_hooks";
import {createServerClient,parseCookieHeader,serializeCookieHeader,type CookieOptions} from "@supabase/ssr";
export type RuntimeEnv={url:string;publicKey:string;origin:string;fixtureLoopback?:boolean;writeEnabled?:boolean;providerActionsEnabled?:boolean;providerStageOnly?:boolean;qaWriteTitle?:string;aiEnabled?:boolean;communityEnabled?:boolean;communityMediaEnabled?:boolean;discussionEnabled?:boolean};
type Client=ReturnType<typeof createServerClient>;
type Context={client:Client;headers:Headers;jar:Map<string,string>;revalidated:Set<string>;env:RuntimeEnv};
const storage=new AsyncLocalStorage<Context>();
function context(){const current=storage.getStore();if(!current)throw new Error("Missing request scope");return current;}
export function configOk(env:RuntimeEnv){try{const u=new URL(env.url),origin=new URL(env.origin);return env.publicKey.startsWith("sb_publishable_")&&(origin.protocol==="https:"||env.fixtureLoopback===true&&origin.protocol==="http:"&&origin.hostname==="127.0.0.1")&&origin.origin===env.origin&&(u.protocol==="https:"&&u.hostname.endsWith(".supabase.co")||env.fixtureLoopback===true&&u.protocol==="http:"&&u.hostname==="127.0.0.1");}catch{return false;}}
export async function runWithContext<T>(request:Request,env:RuntimeEnv,handler:(ctx:Context)=>Promise<T>):Promise<T>{
 if(!configOk(env))throw new Error("Invalid runtime configuration");
 const headers=new Headers(),jar=new Map(parseCookieHeader(request.headers.get("Cookie")??"").map(c=>[c.name,c.value]));
 const cookieOptions={path:"/",sameSite:"lax" as const,secure:true,httpOnly:true};
 const client=createServerClient(env.url,env.publicKey,{cookieOptions,cookies:{getAll:()=>Array.from(jar,([name,value])=>({name,value})),setAll:(items,cacheHeaders)=>{for(const c of items){jar.set(c.name,c.value);headers.append("Set-Cookie",serializeCookieHeader(c.name,c.value,{...c.options,...cookieOptions}));}for(const [name,value] of Object.entries(cacheHeaders??{}))headers.set(name,value);}}});
 const ctx:Context={client,headers,jar,revalidated:new Set(),env};
 return storage.run(ctx,()=>handler(ctx));
}
export async function createClient(){return context().client;}
export async function cookies(){const ctx=context();return {getAll:()=>Array.from(ctx.jar,([name,value])=>({name,value})),get:(name:string)=>ctx.jar.has(name)?{name,value:ctx.jar.get(name)!}:undefined,set:(name:string,value:string,options:CookieOptions={})=>{ctx.jar.set(name,value);ctx.headers.append("Set-Cookie",serializeCookieHeader(name,value,{...options,secure:true,httpOnly:true,sameSite:options.sameSite??"lax",path:options.path??"/"}));},delete:(name:string)=>{ctx.jar.delete(name);ctx.headers.append("Set-Cookie",serializeCookieHeader(name,"",{path:"/",maxAge:0,secure:true,httpOnly:true,sameSite:"lax"}));}};}
export class ActionRedirect extends Error{readonly path:string;constructor(path:string){super("NEXT_REDIRECT");this.path=path;}}
export function redirect(path:string):never{throw new ActionRedirect(path);}
export function revalidatePath(path:string){context().revalidated.add(path);}
export function currentContext(){return context();}
