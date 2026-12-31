import {runWithContext,configOk,type RuntimeEnv} from "./runtime/context.ts";
import {parseDiscussionRequest,discussionResultStatus,DiscussionError} from "./discussion-contract.ts";
const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow","Vary":"Cookie"};
export function makeDiscussionHandler(env:RuntimeEnv){
 if(!configOk(env))throw Error("Invalid discussion configuration");
 return async (request:Request)=>{
  const finish=(status:number,data:unknown,cookies:string[]=[])=>{const h=new Headers(headers);for(const c of cookies)h.append("Set-Cookie",c);return new Response(JSON.stringify(data),{status,headers:h})};
  if(!env.discussionEnabled)return finish(404,{error:"NOT_FOUND"});
  let call;try{call=await parseDiscussionRequest(request,env.origin)}catch(e){return finish(e instanceof DiscussionError?e.status:400,{error:e instanceof DiscussionError?e.code:"INVALID_INPUT"})}
  if(call.write&&!env.writeEnabled&&!env.fixtureLoopback)return finish(503,{error:"WRITE_PENDING"});
  return runWithContext(request,env,async ctx=>{const done=(s:number,v:unknown)=>finish(s,v,ctx.headers.getSetCookie());
   try{const auth=await ctx.client.auth.getUser();if(auth.error||!auth.data.user)return done(401,{error:"AUTH_REQUIRED"});
    const result=await ctx.client.rpc(call.rpc,call.args),status=discussionResultStatus(result.error);
    if(status!==200)return done(status,{error:status===403?"FORBIDDEN":status===404?"NOT_FOUND":status===409?"CONFLICT":status===429?"RATE_LIMIT":status===400?"INVALID_INPUT":"DISCUSSION_FAILED"});
    if(result.data==null)return done(404,{error:"NOT_FOUND"});
    return done(200,call.write?{...result.data,redirect:null,revalidate:[]}:result.data);
   }catch{return done(502,{error:"DISCUSSION_FAILED"})}
  });
 };
}
