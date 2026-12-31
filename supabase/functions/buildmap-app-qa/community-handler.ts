
import {runWithContext,configOk,type RuntimeEnv} from "./runtime/context.ts";
const prefix="/api/community";
const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow","Vary":"Cookie"};
import {readCall,mutation,readBody,InputError,MEDIA_BODY_LIMIT,mediaResponse,type Call} from "./community-contract.ts";
export function makeCommunityHandler(env:RuntimeEnv){
 if(!configOk(env))throw Error("invalid community configuration");
 return async(request:Request)=>{
  const finish=(status:number,data:unknown,cookies:string[]=[])=>
    new Response(JSON.stringify(data),{status,headers:(()=>{const h=new Headers(headers);for(const c of cookies)h.append("Set-Cookie",c);return h})()});
  if(!env.communityEnabled)return finish(404,{error:"NOT_FOUND"});
  const u=new URL(request.url);
  if(u.origin!==env.origin||!["GET","POST"].includes(request.method)||request.headers.get("Sec-Fetch-Site")==="cross-site"||request.headers.has("Origin")&&request.headers.get("Origin")!==env.origin||request.method==="POST"&&request.headers.get("Origin")!==env.origin)return finish(403,{error:"FORBIDDEN"});
  if(!u.pathname.startsWith(prefix+"/")||u.search.length>2048)return finish(404,{error:"NOT_FOUND"});
  let call:Call;try{
   const route=u.pathname.slice(prefix.length+1);
   if(request.method==="POST"){if(u.search)throw new InputError("INVALID_INPUT");call=mutation(route,await readBody(request,env.communityMediaEnabled&&["publish-update","edit-update"].includes(route)?MEDIA_BODY_LIMIT:16384),env.communityMediaEnabled)}else{call=readCall(route,u.searchParams,env.communityMediaEnabled)}
  }catch(e){return finish(e instanceof InputError&&e.message==="NOT_FOUND"?404:400,{error:e instanceof InputError?e.message:"INVALID_INPUT"})}
  return runWithContext(request,env,async ctx=>{
   const done=(s:number,d:unknown)=>finish(s,d,ctx.headers.getSetCookie());
   try{
    if(["community_notifications","community_saved","community_saved_ids"].includes(call.rpc)){const auth=await ctx.client.auth.getUser();if(auth.error||!auth.data.user)return done(401,{error:"AUTH_REQUIRED"});}if(call.mutation){if(!env.writeEnabled&&!env.fixtureLoopback)return done(503,{error:"COMMUNITY_WRITE_PENDING"});const auth=await ctx.client.auth.getUser();if(auth.error||!auth.data.user)return done(401,{error:"AUTH_REQUIRED"});}
    const result=await ctx.client.rpc(call.rpc,call.args);
    if(result.error){const c=result.error.code;if(c==="P0001"&&["community_follow_limit","community_update_rate_limit","community_comment_rate_limit","community_write_rate_limit","community_report_rate_limit","community_social_rate_limit","community_save_rate_limit","community_saved_limit"].includes(result.error.message))return done(429,{error:"RATE_LIMIT"});return done(c==="42501"?403:c==="P0002"?404:c==="23505"?409:c==="22023"||c==="23514"?400:c==="P0001"?400:502,{error:c==="42501"?"FORBIDDEN":c==="P0002"?"NOT_FOUND":c==="23505"?"CONFLICT":c==="22023"||c==="23514"||c==="P0001"?"INVALID_INPUT":"COMMUNITY_FAILED"})}
    if(result.data==null)return done(404,{error:"NOT_FOUND"});
    if(call.rpc==="community_update_image_read"){const h=new Headers(headers);for(const c of ctx.headers.getSetCookie())h.append("Set-Cookie",c);return mediaResponse(result.data,h)??done(404,{error:"NOT_FOUND"});}
    if(call.rpc==="community_get_me")return done(200,{...result.data,mediaEnabled:env.communityMediaEnabled===true});
    return done(200,result.data);
   }catch{return done(502,{error:"COMMUNITY_FAILED"})}
  });
 };
}

