import {makeDiscussionHandler} from "./discussion-handler.ts";
import {isDiscussionRoute} from "./discussion-contract.ts";
import {makeCommunityHandler} from "./community-handler.ts";
import {makeActionHandler} from "./action-handler.ts";
import {makeReadHandler} from "./read-handler.ts";
import type {RuntimeEnv} from "./runtime/context.ts";
import {parseCookieHeader,serializeCookieHeader} from "@supabase/ssr";
const prefix='/buildmap-app-qa';const headers={'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-BuildMap-Backend':'supabase-edge-app-qa','X-Robots-Tag':'noindex, nofollow'};
const fail=(status:number,error:string)=>new Response(JSON.stringify({error}),{status,headers});
export function makeAppEdgeHandler(env:RuntimeEnv){const read=makeReadHandler(env),action=makeActionHandler(env),community=makeCommunityHandler(env),discussion=makeDiscussionHandler(env),cookieBase=`sb-${new URL(env.url).hostname.split('.')[0]}-auth-token`;return async (incoming:Request)=>{
 const u=new URL(incoming.url),path=u.pathname.replace(/^\/functions\/v1(?=\/)/,'');if(!path.startsWith(prefix+'/')||incoming.headers.get('Origin')!==env.origin||incoming.headers.get('apikey')!==env.publicKey||incoming.headers.get('Sec-Fetch-Site')==='cross-site')return fail(403,'FORBIDDEN');
 const route=path.slice(prefix.length),isRead=route.startsWith('/api/__migration-read/')&&incoming.method==='GET',isAction=route.startsWith('/api/__migration-action/')&&incoming.method==='POST';const isCommunity=env.communityEnabled===true&&route.startsWith('/api/community/')&&['GET','POST'].includes(incoming.method);if(!isRead&&!isAction&&!isCommunity)return fail(404,'NOT_FOUND');
 const raw=incoming.headers.get('Cookie')??'';if(raw.length>32768)return fail(400,'INVALID_COOKIE');const allowed=(n:string)=>n===cookieBase||n.startsWith(cookieBase+'.')&&/^\d{1,3}$/.test(n.slice(cookieBase.length+1))||n===cookieBase+'-code-verifier'||n==='buildmap_figma_oauth_session'||n==='buildmap_github_oauth';const cookies=parseCookieHeader(raw).filter(c=>allowed(c.name));if(new Set(cookies.map(c=>c.name)).size!==cookies.length)return fail(400,'INVALID_COOKIE');
 const requestHeaders=new Headers({Origin:env.origin,Cookie:cookies.map(c=>serializeCookieHeader(c.name,c.value,{}).split(';')[0]).join('; ')});for(const key of ['Content-Type','Content-Length','Sec-Fetch-Site']){const value=incoming.headers.get(key);if(value)requestHeaders.set(key,value);}
 const request=new Request(new URL(route+u.search,env.origin),{method:incoming.method,headers:requestHeaders,body:isAction||isCommunity&&incoming.method==='POST'?incoming.body:undefined});const result=await (isDiscussionRoute(route)?discussion(request):isCommunity?community(request):isRead?read(request):action(request));const responseHeaders=new Headers(result.headers);responseHeaders.set('X-BuildMap-Backend','supabase-edge-app-qa');responseHeaders.set('Cache-Control','private, no-store');return new Response(result.body,{status:result.status,headers:responseHeaders});
};}
