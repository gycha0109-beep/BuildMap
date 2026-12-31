// Loopback-only synthetic fixture. Real discussion-contract parse and actual PostgreSQL RPCs.
// This is neither a production authentication adapter nor a deployable Worker.
import http from "node:http";import path from "node:path";import fs from "node:fs";import {execFile} from "node:child_process";import {promisify} from "node:util";import assert from "node:assert/strict";
import {parseDiscussionRequest,discussionResultStatus,DiscussionError} from "../../supabase/functions/buildmap-app-qa/discussion-contract.ts";
const e=promisify(execFile),port=55476,origin="http://127.0.0.1:"+port,db="buildmap_discussion_qa";
const argv=process.argv.slice(2),pg=argv[0],assets=path.resolve(argv[1]);assert.ok(pg&&assets&&fs.existsSync(pg));assert.equal(process.env.BUILDMAP_SYNTHETIC_DISCUSSION,"1");
const names={owner:"QA 산책지도 개발자",contributor:"QA 접근성 디자이너",reader:"QA 모바일 테스터",outsider:"QA 관찰자"};
const actors=Object.fromEntries(Object.keys(names).map((n,i)=>[n,"aa520000-0000-4000-8000-00000000000"+(i+1)]));
const projectId="aa520000-0000-4000-8000-000000000031";
const builder=Object.fromEntries(Object.keys(names).map((n,i)=>[n,"aa520000-0000-4000-8000-00000000002"+(i+1)]));
const allowedRpc=new Set(["project_discussion_read","project_discussion_list","project_discussion_create","project_discussion_comment","project_discussion_status","project_discussion_invite","project_discussion_respond","project_discussion_revoke"]);
const sqlLiteral=v=>v===null?"NULL":typeof v==="boolean"?(v?"TRUE":"FALSE"):"'"+String(v).replaceAll("'","''")+"'";
async function dbQuery(actor,sql){
 assert.ok(Object.hasOwn(actors,actor));const claim=actors[actor];
 const q="begin; set local role authenticated; set local request.jwt.claim.sub="+sqlLiteral(claim)+"; "+sql+"; commit;";
 try{const {stdout}=await e(pg,["-X","-q","-A","-t","-h","127.0.0.1","-p","55489","-U","agent","-d",db,"-v","ON_ERROR_STOP=1","-v","VERBOSITY=verbose","-c",q],{maxBuffer:2_000_000});const s=stdout.trim();return {data:s?JSON.parse(s):null,error:null};}
 catch(err){const code=String(err.stderr||"").match(/ERROR:\s+([0-9A-Z]{5}):/i)?.[1];return {data:null,error:{code,message:String(err.stderr||"").match(/ERROR:\s+[0-9A-Z]{5}:\s*([^\n]+)/i)?.[1]||"local_database_error"}};}
}
async function rpc(actor,name,args={}){
 if(!allowedRpc.has(name)||Object.keys(args).some(k=>!/^p_[a-z_]+$/.test(k)))throw Error("fixture RPC allowlist");
 const call="select public."+name+"("+Object.entries(args).map(([k,v])=>k+"=>"+sqlLiteral(v)).join(",")+")";return dbQuery(actor,call);
}
const json=(res,status,value)=>{res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow"});res.end(JSON.stringify(value));};
const server=http.createServer(async(req,res)=>{
 const u=new URL(req.url,origin),p=u.pathname,role=(req.headers.cookie||"").match(/(?:^|;\s*)fixture_actor=(owner|contributor|reader|outsider)(?:;|$)/)?.[1];
 try{
 if(p.startsWith("/__fixture/actor/")){const n=p.split("/").at(-1);if(!Object.hasOwn(actors,n))return json(res,404,{});res.writeHead(303,{"Set-Cookie":"fixture_actor="+n+"; Path=/; HttpOnly; SameSite=Strict","Location":"/fast#dashboard","Cache-Control":"no-store"});return res.end();}
 if(p.startsWith("/api/")){
  if(!role)return json(res,401,{error:"AUTH_REQUIRED"});
  if(p.startsWith("/api/__migration-read/discussion/")||p.startsWith("/api/__migration-action/discussion")){
   let buf="";for await(const c of req){buf+=c;if(Buffer.byteLength(buf)>16384)return json(res,400,{error:"INVALID_INPUT"});}
   let call;try{call=await parseDiscussionRequest(new Request(u,{method:req.method,headers:req.headers,body:req.method==="POST"?buf:undefined}),origin)}catch(e){return json(res,e instanceof DiscussionError?e.status:400,{error:e.code||"INVALID_INPUT"})}
   const result=await rpc(role,call.rpc,call.args),status=discussionResultStatus(result.error);if(status!==200)return json(res,status,{error:status===403?"FORBIDDEN":status===404?"NOT_FOUND":status===409?"CONFLICT":status===400?"INVALID_INPUT":"DISCUSSION_FAILED"});if(result.data==null)return json(res,404,{error:"NOT_FOUND"});
   return json(res,200,call.write?{...result.data,redirect:null,revalidate:[]}:result.data);
  }
  if(p==="/api/__migration-read/dashboard"||p==="/api/__migration-read/projects"){
    const project=await dbQuery(role,"select coalesce(jsonb_agg(to_jsonb(p) order by p.updated_at desc),'[]'::jsonb) from public.projects p where p.archived_at is null and p.owner_builder_profile_id="+sqlLiteral(builder[role])+" and p.id in ('aa520000-0000-4000-8000-000000000031','aa520000-0000-4000-8000-000000000032')");
    const list=await rpc(role,"project_discussion_list");
    if(project.error||list.error)return json(res,502,{error:"FIXTURE_DB"});
    return json(res,200,{builderName:names[role],projects:project.data,discussionProjects:list.data,recentDecisions:[],reviewCount:0,approvedCount:0,accountRequests:[],archivedProjects:[]});
  }
  const m=p.match(/^\/api\/__migration-read\/(project|workspace|decisions)\/([0-9a-f-]+)$/);
  if(m){
   const proj=await dbQuery(role,"select coalesce((select to_jsonb(p) from public.projects p where p.id="+sqlLiteral(m[2])+" and p.owner_builder_profile_id="+sqlLiteral(builder[role])+" and p.archived_at is null),'null'::jsonb)");
   if(!proj.data)return json(res,404,{error:"NOT_FOUND"});
   const notes=await dbQuery(role,"select coalesce(jsonb_agg(to_jsonb(n)),'[]'::jsonb) from public.rough_notes n where n.project_id="+sqlLiteral(m[2]));
   const decisions=await dbQuery(role,"select coalesce(jsonb_agg(to_jsonb(d) order by d.approved_at),'[]'::jsonb) from public.change_cards d where d.project_id="+sqlLiteral(m[2]));
   return json(res,200,{builderName:names[role],project:proj.data,latestDecision:decisions.data?.at(-1)||null,timelineCards:decisions.data,decisions:decisions.data,captures:notes.data,majorTurningPoints:0,majorTurningPointCards:[],reviewCount:0,approvedCount:decisions.data?.length||0,hypotheses:[],problem:null});
  }
  return json(res,404,{error:"NOT_FOUND"});
 }
 const fileName=["/fast","/dashboard","/projects","/"].includes(p)?"fast.html":p.slice(1);if(!/^[-.a-zA-Z0-9_]+$/.test(fileName))return json(res,404,{});const f=path.join(assets,fileName);if(!fs.existsSync(f))return json(res,404,{});
 res.writeHead(200,{"Content-Type":fileName.endsWith(".js")?"text/javascript; charset=utf-8":fileName.endsWith(".css")?"text/css; charset=utf-8":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"});res.end(fs.readFileSync(f));
 }catch(err){console.error("fixture error",err.message);return json(res,502,{error:"FIXTURE_FAILED"});}
});
server.listen(port,"127.0.0.1",()=>console.log("Synthetic discussion fixture ready "+origin));
