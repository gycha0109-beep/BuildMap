import type {Env} from "./connected-preview";
const origin="https://buildmap-connected-preview.gycha0109.workers.dev";
const prefix="/api/__migration-read";
const safe={"Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store","Vary":"Cookie","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow","Referrer-Policy":"same-origin","X-BuildMap-Preview":"connected-readonly"};
const error=(status:number,code:string)=>new Response(JSON.stringify({error:code}),{status,headers:safe});
export async function proxyRead(request:Request,env:Env,transport:typeof fetch=fetch){
 const url=new URL(request.url),route=url.pathname.slice(prefix.length);
 if(request.method!=="GET"||url.origin!==origin||request.headers.get("sec-fetch-site")==="cross-site"||(request.headers.has("origin")&&request.headers.get("origin")!==origin))return error(403,"FORBIDDEN");
 if(!/^\/(?:dashboard|projects|(?:project|decisions)\/[0-9a-f-]{36})$/i.test(route)||url.search)return error(404,"NOT_FOUND");
 const upstream=new URL(env.NEXT_PUBLIC_SUPABASE_URL),publicKey=env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
 if(upstream.origin!=="https://fuzwuotlbodlpkwcqygj.supabase.co"||!publicKey.startsWith("sb_publishable_"))return error(502,"READ_FAILED");
 const cookieName=`sb-${upstream.hostname.split('.')[0]}-auth-token`;
 const eligible=(name:string)=>name===cookieName||(name.startsWith(cookieName+".")&&/^\d{1,3}$/.test(name.slice(cookieName.length+1)));
 const raw=request.headers.get("cookie")??"";if(raw.length>32768)return error(401,"AUTH_REQUIRED");
 // Select only the exact existing project session cookie chunks; values are
 // passed through unchanged, never decoded and never logged by this proxy.
 const cookie=raw.split(';').map(x=>x.trim()).filter(x=>x.includes('=')&&eligible(x.slice(0,x.indexOf('=')))).join('; ');
 if(!cookie)return error(401,"AUTH_REQUIRED");
 const headers=new Headers({Origin:origin,apikey:publicKey,Cookie:cookie,Accept:"application/json"});
 let result:Response;
 try{result=await transport(new URL(`/functions/v1/buildmap-migration-read-qa${route}`,upstream),{method:"GET",headers,redirect:"manual",cache:"no-store"});}catch{return error(502,"READ_FAILED");}
 if(![200,401,403,404,502].includes(result.status)||!result.headers.get("Content-Type")?.toLowerCase().includes("application/json")||result.headers.get("X-BuildMap-Backend")!=="supabase-edge-read-qa")return error(502,"READ_FAILED");
 const responseHeaders=new Headers({...safe,"X-BuildMap-Backend":"supabase-edge-read-qa"});
 const plan=result.headers.get("X-BuildMap-Read-Plan");if(plan&&["joined","embedded","standard"].includes(plan))responseHeaders.set("X-BuildMap-Read-Plan",plan);
 const cfHeaders=result.headers as Headers&{getAll?:(name:string)=>string[]};
 const setCookies=cfHeaders.getAll?cfHeaders.getAll("Set-Cookie"):result.headers.getSetCookie();
 for(const value of setCookies){const part=value.split(';',1)[0],name=part.slice(0,part.indexOf('='));if(eligible(name)&&/;\s*HttpOnly(?:;|$)/i.test(value)&&/;\s*Secure(?:;|$)/i.test(value)&&/;\s*SameSite=Lax(?:;|$)/i.test(value)&&/;\s*Path=\/(?:;|$)/i.test(value)&&! /;\s*Domain=/i.test(value))responseHeaders.append("Set-Cookie",value);}
 return new Response(result.body,{status:result.status,headers:responseHeaders});
}
