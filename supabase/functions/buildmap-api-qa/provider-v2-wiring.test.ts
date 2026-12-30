import assert from "node:assert/strict";
import {Buffer} from "node:buffer";
import {createHash,generateKeyPairSync} from "node:crypto";
import {makeApiHandler} from "./handler.ts";
import {createNotionAuthorization} from "./generated/lib/notion/oauth.ts";
import {createGitHubOAuthSession} from "./generated/lib/github/app.ts";
import {activateExistingProviderV2,tryConnectSharedProviderV2} from "./generated/lib/provider-cutover/integrations.ts";
import {tryReuseGitHubRepositoryV2} from "./generated/lib/provider-cutover/github.ts";
import type {Client} from "./runtime/context.ts";

Deno.test("Notion and GitHub staged authorization preserves old binding and reads only verified V2",async()=>{
 const env={url:"https://fixture.supabase.co",publicKey:"sb_publishable_fixture",origin:"https://fixture.example",providerRoutesEnabled:true};
 const project="00000000-0000-4000-8000-000000000011",notionLink="00000000-0000-4000-8000-000000000012",githubLink="00000000-0000-4000-8000-000000000013",user="fixture-user";
 const page="00000000-0000-4000-8000-000000000019",notionUrl="https://www.notion.so/"+page.replaceAll("-",""),githubUrl="https://github.com/example/fixture";
 const sharedLink="00000000-0000-4000-8000-000000000014",sharedPage="00000000-0000-4000-8000-000000000020",sharedUrl="https://www.notion.so/"+sharedPage.replaceAll("-","");
 let sharedProof:string|null=null,sharedWrongWorkspace=false;
 const reuseLink="00000000-0000-4000-8000-000000000015";let reuseCreated=false,reuseProof:string|null=null,wrongReuseRepo=false;
 const {privateKey}=generateKeyPairSync("rsa",{modulusLength:2048,privateKeyEncoding:{type:"pkcs8",format:"pem"},publicKeyEncoding:{type:"spki",format:"pem"}});
 const config={BUILDMAP_PROVIDER_V2_MODE:"staged",NOTION_V2_APP_CONFIRMED:"1",NOTION_CLIENT_ID:"old-client",NOTION_CLIENT_ID_V2:"new-client",NOTION_CLIENT_SECRET_V2:"fixture-new-secret",NOTION_OAUTH_STATE_SECRET_V2:"fixture-notion-secret-not-live-more-than-32",NOTION_CREDENTIAL_ENCRYPTION_KEY_V2:Buffer.alloc(32,51).toString("base64"),NOTION_CREDENTIAL_PROOF_KEY_V2:Buffer.alloc(32,52).toString("base64"),NOTION_REDIRECT_URI_V2:env.origin+"/api/integrations/notion/callback",GITHUB_V2_SAME_APP_CONFIRMED:"1",GITHUB_APP_ID:"900",GITHUB_APP_CLIENT_ID:"fixture-same-app",GITHUB_APP_CLIENT_SECRET_V2:"fixture-additive-client-secret",GITHUB_APP_PRIVATE_KEY_V2:privateKey,GITHUB_APP_SLUG:"fixture-app",GITHUB_APP_STATE_SECRET_V2:"fixture-github-state-secret-not-live-more-than-32",GITHUB_APP_CALLBACK_URL_V2:env.origin+"/api/integrations/github/callback"};
 const previous=new Map(Object.keys(config).map(k=>[k,Deno.env.get(k)]));
 const oldFetch=globalThis.fetch;
 let notionRow:Record<string,unknown>|undefined,githubProof:string|null=null,githubAppId:string|null=null;
 const notionContext={binding_id:"00000000-0000-4000-8000-000000000051",project_link_id:notionLink,builder_profile_id:"00000000-0000-4000-8000-000000000021",provider:"notion",legacy_subject:"old-bot",legacy_account:"workspace",resource_id:page,resource_type:"page",url:notionUrl,fingerprint:"a".repeat(64),workspace_id:"workspace",authorizer_user_id:"authorizer"};
 const githubContext={binding_id:"00000000-0000-4000-8000-000000000052",link_id:githubLink,project_id:project,owner:"fixture-builder",installation_id:"101",owner_id:"102",repository_id:"103",full_name:"example/fixture",url:githubUrl,fingerprint:"b".repeat(64)};
 const calls:string[]=[];
 let githubChallenge="",wrongWorkspace=false,wrongRepository=false;
 try{
  for(const [k,v] of Object.entries(config))Deno.env.set(k,v);
  globalThis.fetch=async(input,init)=>{
   const url=new URL(String(input));calls.push(url.origin+url.pathname);
   const req=init as {method?:string;headers?:HeadersInit;body?:unknown}|undefined;
   if(url.origin==="https://api.notion.com"){
    if(url.pathname==="/v1/oauth/token")return Response.json({access_token:"fixture-notion-access",refresh_token:"fixture-notion-refresh",bot_id:"new-bot",workspace_id:wrongWorkspace?"wrong":"workspace",owner:{type:"user",user:{id:"authorizer"}}});
    assert.equal(new Headers(req?.headers).get("Authorization"),"Bearer fixture-notion-access");
    if(url.pathname==="/v1/pages/"+sharedPage)return Response.json({id:sharedPage,object:"page",properties:{title:{type:"title",title:[{plain_text:"Shared notion"}]}}});
    if(url.pathname==="/v1/pages/"+page)return Response.json({id:page,object:"page",properties:{title:{type:"title",title:[{plain_text:"Fixture notion"}]}}});
    if(url.pathname==="/v1/blocks/"+page+"/children"||url.pathname==="/v1/blocks/"+sharedPage+"/children")return Response.json({results:[],has_more:false});
    throw Error("unexpected Notion call");
   }
   if(url.origin==="https://github.com"&&url.pathname==="/login/oauth/access_token"){
    assert.equal(createHash("sha256").update((req?.body as URLSearchParams).get("code_verifier")??"").digest("base64url"),githubChallenge);
    return Response.json({access_token:"fixture-github-user"});
   }
   assert.equal(url.origin,"https://api.github.com");
   if(url.pathname==="/user/installations")return Response.json({installations:[{id:101,app_id:900}]});
   if(url.pathname==="/user/installations/101/repositories")return Response.json({repositories:[{id:wrongRepository?777:103,full_name:"example/fixture",owner:{id:102,login:"example"}}]});
   if(url.pathname==="/app/installations/101/access_tokens"){assert.deepEqual(JSON.parse(String(req?.body)).repository_ids,[103]);return Response.json({token:"fixture-gh-installation"});}
   if(url.pathname==="/repos/example/fixture")return Response.json({id:wrongReuseRepo?999:103,full_name:"example/fixture",owner:{id:102,login:"example"}});
   if(url.pathname==="/installation/token"&&req?.method==="DELETE")return new Response(null,{status:204});
   if(url.pathname==="/repos/example/fixture/pulls"||url.pathname==="/repos/example/fixture/releases")return Response.json([]);
   throw Error("unexpected GitHub call");
  };
  const client=(_:Request)=>({
   auth:{getUser:async()=>({data:{user:{id:user,email:"fixture@example.invalid"}},error:null})},
   from:(table:string)=>{
    const filters=new Map<string,unknown>();
    const chain={select:()=>chain,eq:(k:string,v:unknown)=>{filters.set(k,v);return chain;},is:()=>chain,limit:()=>chain,maybeSingle:async()=>{
     const data=table==="user_profiles"?{id:"fixture-profile"}:table==="builder_profiles"?{id:"fixture-builder"}:table==="projects"?{id:project}:table==="project_links"?{id:filters.get("id"),url:filters.get("id")===notionLink?notionUrl:filters.get("id")===sharedLink?sharedUrl:githubUrl}:table==="integration_bindings"?{id:githubContext.binding_id,external_connection_id:"101",external_resource_id:"103",external_resource_label:"example/fixture",binding_proof:"legacy-proof",status:"active"}:null;
     return{data,error:null};
    }};return chain;
   },
   rpc:(name:string,args:Record<string,unknown>)=>{
    if(name==="get_provider_v2_shared_context"){
     const anchor=args.p_link===notionLink;
     return Promise.resolve({data:{kind:anchor?"anchor":"shared",link_id:args.p_link,url:anchor?notionUrl:sharedUrl,builder_profile_id:notionContext.builder_profile_id,project_id:project,generation_id:notionRow?.generation_id,anchor_link_id:notionLink,subject:"new-bot",workspace:sharedWrongWorkspace?"wrong":"workspace",authorizer:"authorizer",fingerprint:"f".repeat(64),connected:anchor||!!sharedProof,resource_id:anchor?page:sharedPage,resource_type:"page",proof:sharedProof},error:null});
    }
    if(name==="save_provider_v2_shared_resource"){assert.equal(args.p_link,sharedLink);assert.equal(args.p_resource_id,sharedPage);sharedProof=String(args.p_proof);return Promise.resolve({data:{ok:true},error:null});}
    if(name==="get_provider_v2_status")return Promise.resolve({data:notionRow?{status:notionRow.status,generation_id:notionRow.generation_id,expired:false}:{status:"none"},error:null});
    if(name==="get_provider_v2_continuity")return Promise.resolve({data:notionContext,error:null});
    if(name==="stage_provider_oauth_v2"){
     assert.equal(args.p_provider_subject,"new-bot");assert.equal(args.p_workspace_id,"workspace");assert.equal(args.p_authorizer_user_id,"authorizer");
     notionRow={...notionContext,ok:true,generation_id:args.p_generation_id,provider_subject:args.p_provider_subject,status:"staged",binding_proof:args.p_binding_proof,activation_proof:null,access_token_ciphertext:args.p_access_token_ciphertext,refresh_token_ciphertext:args.p_refresh_token_ciphertext,access_token_expires_at:null,encryption_key_version:2,credential_version:1,created_at:new Date().toISOString()};
     return Promise.resolve({data:{ok:true,generation_id:notionRow.generation_id,status:"staged"},error:null});
    }
    if(name==="get_provider_oauth_v2")return Promise.resolve({data:notionRow?.status===args.p_mode?notionRow:{ok:false},error:null});
    if(name==="activate_provider_oauth_v2"&&notionRow){notionRow.status="active";notionRow.activation_proof=args.p_activation_proof;return Promise.resolve({data:{ok:true,generation_id:notionRow.generation_id,status:"active"},error:null});}
    if(name==="get_github_v2_reuse_candidate")return Promise.resolve({data:{kind:"reuse",target_url:githubUrl,source_link_id:githubLink,fingerprint:githubContext.fingerprint},error:null});
    if(name==="create_github_v2_reused_binding"){assert.equal(args.p_source_link,githubLink);assert.equal(args.p_target_link,reuseLink);reuseCreated=true;return Promise.resolve({data:{ok:true},error:null});}
    if(name==="get_provider_v2_link_kind")return Promise.resolve({data:{kind:reuseCreated?"existing":"new"},error:null});
    if(name==="get_github_binding_v2")return Promise.resolve({data:args.p_project_link_id===reuseLink?{...githubContext,binding_id:"00000000-0000-4000-8000-000000000053",link_id:reuseLink,fingerprint:"c".repeat(64),app_id:reuseProof?"900":null,proof:reuseProof}:{...githubContext,app_id:githubAppId,proof:githubProof},error:null});

    if(name==="save_github_binding_v2"){if(args.p_project_link_id===reuseLink){assert.equal(args.p_expected_fingerprint,"c".repeat(64));reuseProof=String(args.p_proof);return Promise.resolve({data:{ok:true},error:null});}assert.equal(args.p_expected_fingerprint,githubContext.fingerprint);githubAppId=String(args.p_app_id);githubProof=String(args.p_proof);return Promise.resolve({data:{ok:true},error:null});}
    throw Error("unexpected or legacy RPC "+name);
   }
  }) as unknown as Client;
  const request=(route:string,cookie="sb-fixture-auth-token=owner")=>new Request(env.url+"/functions/v1/buildmap-api-qa"+route,{headers:{Origin:env.origin,apikey:env.publicKey,Cookie:cookie}});
  const run=makeApiHandler(env,{makeClient:client});
  const notionAuth=new URL(createNotionAuthorization({projectId:project,linkId:notionLink,userId:user}));
  const notionCb="/api/integrations/notion/callback?code=fixture&state="+encodeURIComponent(notionAuth.searchParams.get("state")!);
  wrongWorkspace=true;
  assert.match((await run(request(notionCb))).headers.get("Location")!,/notion-v2-stage-identity-continuity/);assert.equal(notionRow,undefined);wrongWorkspace=false;
  const staged=await run(request(notionCb));assert.match(staged.headers.get("Location")!,/notion-v2-staged/);
  const generationId=new URL(staged.headers.get("Location")!).searchParams.get("generationId")!;
  await activateExistingProviderV2(client(request(notionCb)),notionLink,"notion",generationId);assert.equal((notionRow as unknown as {status:string}).status,"active");
  const github=createGitHubOAuthSession({projectId:project,linkId:githubLink,userId:user,installationId:"101"});
  const githubAuth=new URL(github.authorizeUrl);githubChallenge=githubAuth.searchParams.get("code_challenge")!;
  const ghCb="/api/integrations/github/callback?code=fixture&state="+encodeURIComponent(githubAuth.searchParams.get("state")!);
  const githubCookies="sb-fixture-auth-token=owner; buildmap_github_oauth="+github.sealedCookie;
  wrongRepository=true;
  assert.match((await run(request(ghCb,githubCookies))).headers.get("Location")!,/github-provider-unavailable/);assert.equal(githubProof,null);wrongRepository=false;
  assert.match((await run(request(ghCb,githubCookies))).headers.get("Location")!,/github-v2-verified/);
  assert.equal(githubAppId,"900");
  Deno.env.set("BUILDMAP_PROVIDER_V2_MODE","active");
  const notionRead=await run(request("/api/projects/"+project+"/integrations/notion/resource?linkId="+notionLink));assert.equal(notionRead.status,200);assert.equal((await notionRead.json()).title,"Fixture notion");
  const ghRead=await run(request("/api/projects/"+project+"/integrations/github/activity?linkId="+githubLink));assert.equal(ghRead.status,200);
  for(const name of ["BUILDMAP_PROVIDER_V2_NATIVE_ENABLED","BUILDMAP_PROVIDER_V2_SHARED_ENABLED"]){previous.set(name,Deno.env.get(name));Deno.env.set(name,"1");}
  const sharedRead="/api/projects/"+project+"/integrations/notion/resource?linkId="+sharedLink;
  const exchanges=calls.filter(x=>x.endsWith("/v1/oauth/token")).length;
  assert.equal(await tryConnectSharedProviderV2(client(request(sharedRead)),project,sharedLink,"notion"),true);
  const sharedResult=await run(request(sharedRead));assert.equal(sharedResult.status,200);assert.equal((await sharedResult.json()).resourceId,sharedPage);
  assert.equal(calls.filter(x=>x.endsWith("/v1/oauth/token")).length,exchanges);
  sharedWrongWorkspace=true;assert.equal((await run(request(sharedRead))).status,409);sharedWrongWorkspace=false;
  const priorProof=githubProof;
  wrongReuseRepo=true;
  await assert.rejects(tryReuseGitHubRepositoryV2(client(request(ghCb)),reuseLink,githubUrl));assert.equal(reuseCreated,false);
  wrongReuseRepo=false;const externalLoginCount=calls.filter(x=>x.includes("/login/oauth/access_token")).length;
  assert.equal(await tryReuseGitHubRepositoryV2(client(request(ghCb)),reuseLink,githubUrl),true);
  assert.ok(reuseProof);assert.notEqual(reuseProof,priorProof);assert.equal(githubProof,priorProof);
  assert.equal(calls.filter(x=>x.includes("/login/oauth/access_token")).length,externalLoginCount);
  assert.equal(calls.some(x=>x.includes("/revoke")),false);
 }finally{globalThis.fetch=oldFetch;for(const[k,v] of previous){if(v===undefined)Deno.env.delete(k);else Deno.env.set(k,v);}}
});
