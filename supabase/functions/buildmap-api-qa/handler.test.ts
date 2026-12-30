import assert from "node:assert/strict";
import {Buffer} from "node:buffer";
import {createHash} from "node:crypto";
import {makeApiHandler} from "./handler.ts";
import {createFigmaAuthorization} from "./generated/lib/figma/oauth.ts";
import {activateExistingProviderV2,disconnectProviderV2,tryConnectSharedProviderV2} from "./generated/lib/provider-cutover/integrations.ts";
import type {Client} from "./runtime/context.ts";

Deno.test("all routes, OAuth PKCE, signed proof, ownership, capture, auth confirm, concurrency",async()=>{
 const env={url:"https://fixture.supabase.co",publicKey:"sb_publishable_fixture",origin:"https://fixture.example",providerRoutesEnabled:true,authConfirmationEnabled:true};
 const project="00000000-0000-4000-8000-000000000011",link="00000000-0000-4000-8000-000000000012",user="fixture-user";
 const fileKey="abcdefghijklmnopqrstuv",pointer="https://www.figma.com/design/"+fileKey+"/Fixture";
 const sharedLink="00000000-0000-4000-8000-000000000013",sharedKey="bcdefghijklmnopqrstuvw",sharedPointer="https://www.figma.com/design/"+sharedKey+"/Shared";
 let sharedProof:string|null=null,anchorDisabled=false,rateLimited=false;
 const configured={FIGMA_CLIENT_ID:"fixture-client",FIGMA_CLIENT_SECRET:"fixture-secret",FIGMA_OAUTH_STATE_SECRET:"only-fixture-state-material-not-a-live-key",FIGMA_CREDENTIAL_ENCRYPTION_KEY:Buffer.alloc(32,71).toString("base64"),FIGMA_REDIRECT_URI:env.origin+"/api/integrations/figma/callback"};
 const previous=new Map(Object.keys(configured).map(k=>[k,Deno.env.get(k)]));
 const oldFetch=globalThis.fetch;
 const providerCalls:Array<string>=[];
 let saved:Record<string,unknown>|undefined;
 let v2row:Record<string,unknown>|undefined;
 let native=false,nativeExists=false;
 const continuity={binding_id:"00000000-0000-4000-8000-000000000051",project_link_id:link,builder_profile_id:"00000000-0000-4000-8000-000000000021",provider:"figma",legacy_subject:"fixture-figma-user",legacy_account:"fixture-figma-user",resource_id:fileKey,resource_type:"file",url:pointer,fingerprint:"a".repeat(64),workspace_id:null,authorizer_user_id:null};
 let otpCalls=0;let pkceCalls=0;
 let badProof=false;
 let challenge="";
 try{
  for(const [k,v] of Object.entries(configured))Deno.env.set(k,v);
  globalThis.fetch=async(input,init)=>{
   const reqInit=init as {method?:string;body?:unknown;headers?:HeadersInit}|undefined; const url=new URL(String(input));providerCalls.push(url.pathname);
   assert.equal(url.origin,"https://api.figma.com");
   if(url.pathname==="/v1/oauth/token"){
    assert.equal(reqInit?.method,"POST");
    const body=reqInit?.body as URLSearchParams;
    assert.equal(body.get("code"),"fixture-code");
    assert.equal(createHash("sha256").update(body.get("code_verifier")??"").digest("base64url"),challenge);
    return Response.json({access_token:"fixture-access",refresh_token:"fixture-refresh",user_id_string:"fixture-figma-user",expires_in:3600});
   }
   assert.equal(new Headers(reqInit?.headers).get("Authorization"),"Bearer fixture-access");
   if(rateLimited&&url.pathname.endsWith("/meta"))return new Response(JSON.stringify({error:"fixture-throttled"}),{status:429,headers:{"Retry-After":"120","Content-Type":"application/json"}});
   if(url.pathname.endsWith("/meta"))return Response.json({file:{name:"Fixture file"}});
   if(url.pathname==="/v1/files/"+fileKey||url.pathname==="/v1/files/"+sharedKey)return Response.json({name:"Fixture file",version:"fixture-version",lastModified:"2026-01-01T00:00:00.000Z",document:{children:[{id:"0:1",name:"Fixture page",type:"CANVAS"}]}});
   throw Error("unexpected mock provider path");
  };
  const auth=createFigmaAuthorization({projectId:project,linkId:link,userId:user});
  const authorization=new URL(auth.url);challenge=authorization.searchParams.get("code_challenge")??"";
  const state=authorization.searchParams.get("state")??"";
  const request=(route:string,cookie="sb-fixture-auth-token=owner",extra:Record<string,string>={})=>new Request(env.url+"/functions/v1/buildmap-api-qa"+route,{headers:{Origin:env.origin,apikey:env.publicKey,Cookie:cookie,...extra}});
  const mockClient=(req:Request)=>{
   const cookie=req.headers.get("cookie")??"";
   const isOwner=cookie.includes("=owner");
   const isGuest=cookie.includes("=guest");
   let confirmed=false;
   const client={
    auth:{
     getUser:async()=>{await Promise.resolve();return{data:{user:isOwner||confirmed?{id:user,email:"fixture@example.invalid",user_metadata:{}}:isGuest?{id:"fixture-other",email:"other@example.invalid"}:null},error:null};},
     verifyOtp:async()=>{otpCalls++;confirmed=true;return{error:null};},exchangeCodeForSession:async(code:string)=>{pkceCalls++;confirmed=code==="fixture-pkce";return{error:confirmed?null:{message:"invalid code"}};},
     signOut:async()=>({error:null}),
    },
    from:(table:string)=>{
     const filters=new Map<string,unknown>();
     const chain={select:()=>chain,eq:(k:string,v:unknown)=>{filters.set(k,v);return chain;},is:()=>chain,limit:()=>chain,maybeSingle:async()=>{
      await Promise.resolve();
      let data:unknown=null;
      if(table==="user_profiles")data={id:"fixture-profile"};
      if(table==="builder_profiles")data={id:isOwner||confirmed?"fixture-builder":"fixture-other-builder"};
      if(table==="projects"&&filters.get("owner_builder_profile_id")==="fixture-builder")data={id:project};
      if(table==="project_links"&&isOwner&&filters.get("id")===link&&filters.get("project_id")===project)data={id:link,url:pointer};
      if(table==="project_links"&&isOwner&&filters.get("id")===sharedLink&&filters.get("project_id")===project)data={id:sharedLink,url:sharedPointer};
      if(table==="integration_bindings"&&isOwner&&saved)data={external_connection_id:saved.p_figma_user_id,external_resource_id:saved.p_resource_id,external_resource_type:saved.p_resource_type,binding_proof:badProof?"not-the-proof":saved.p_binding_proof};
      return{data,error:null};
     }};
     return chain;
    },
    rpc:(name:string,args:Record<string,unknown>)=>{
     assert.equal(isOwner,true);
     if(name==="claim_provider_v2_connect")return Promise.resolve({data:{ok:true,lease_id:"00000000-0000-4000-8000-000000000091"},error:null});
    if(name==="release_provider_v2_connect")return Promise.resolve({data:{ok:true},error:null});
    if(name==="get_provider_v2_shared_context"){
      if(v2row?.status!=="active")return Promise.resolve({data:{kind:"none"},error:null});
      const isAnchor=args.p_link===link;
      return Promise.resolve({data:{kind:isAnchor?"anchor":"shared",link_id:args.p_link,url:isAnchor?pointer:sharedPointer,builder_profile_id:continuity.builder_profile_id,project_id:project,generation_id:v2row.generation_id,anchor_link_id:link,subject:"fixture-figma-user",workspace:null,authorizer:null,fingerprint:"f".repeat(64),connected:isAnchor?!anchorDisabled:!!sharedProof,resource_id:isAnchor?fileKey:sharedKey,resource_type:"file",proof:sharedProof},error:null});
    }
    if(name==="save_provider_v2_shared_resource"){
      assert.equal(args.p_link,sharedLink);assert.equal(args.p_resource_id,sharedKey);assert.equal(args.p_generation,v2row?.generation_id);sharedProof=String(args.p_proof);return Promise.resolve({data:{ok:true},error:null});
    }
    if(name==="disconnect_provider_v2_resource"&&v2row){
      if(args.p_link===link)anchorDisabled=true;else sharedProof=null;
      if(anchorDisabled&&!sharedProof){v2row.status="disconnected";v2row.access_token_ciphertext=null;v2row.refresh_token_ciphertext=null;}
      return Promise.resolve({data:{ok:true},error:null});
    }
    if(name==="reconnect_provider_v2_anchor"){anchorDisabled=false;return Promise.resolve({data:{ok:true},error:null});}
    if(name==="get_provider_v2_link_kind")return Promise.resolve({data:{kind:nativeExists?"existing":"new"},error:null});
    if(name==="create_provider_v2_native_binding"){
      assert.equal(native,true);assert.equal(args.p_pointer_url,pointer);assert.equal(args.p_subject,"fixture-figma-user");
      nativeExists=true;return Promise.resolve({data:{ok:true,binding_id:continuity.binding_id},error:null});
    }
    if(name==="retire_provider_oauth_v2"&&v2row){v2row.status="disconnected";v2row.access_token_ciphertext=null;v2row.refresh_token_ciphertext=null;return Promise.resolve({data:{ok:true},error:null});}
    if(name==="get_provider_v2_status")return Promise.resolve({data:v2row&&v2row.status!=="disconnected"?{status:v2row.status,generation_id:v2row.generation_id,expired:false}:{status:"none"},error:null});
    if(name==="get_provider_v2_continuity")return Promise.resolve({data:continuity,error:null});
    if(name==="stage_provider_oauth_v2"){
      assert.equal(args.p_provider_subject,continuity.legacy_subject);assert.equal(args.p_expected_fingerprint,continuity.fingerprint);
      v2row={...continuity,ok:true,generation_id:args.p_generation_id,provider_subject:args.p_provider_subject,status:"staged",binding_proof:args.p_binding_proof,activation_proof:null,access_token_ciphertext:args.p_access_token_ciphertext,refresh_token_ciphertext:args.p_refresh_token_ciphertext,access_token_expires_at:args.p_access_token_expires_at,encryption_key_version:2,credential_version:1,created_at:new Date().toISOString()};
      assert.match(String(v2row.access_token_ciphertext),/^v2\./);
      return Promise.resolve({data:{ok:true,generation_id:v2row.generation_id,status:"staged"},error:null});
    }
    if(name==="get_provider_oauth_v2")return Promise.resolve({data:v2row?.status===args.p_mode?v2row:{ok:false},error:null});
    if(name==="activate_provider_oauth_v2"&&v2row){v2row.status="active";v2row.activation_proof=args.p_activation_proof;return Promise.resolve({data:{ok:true,generation_id:v2row.generation_id,status:"active"},error:null});}
    if(name==="save_figma_oauth_authorization"){
      saved={...args};assert.equal(args.p_project_link_id,link);assert.equal(args.p_created_by_builder_profile_id,"fixture-builder");
      assert.notEqual(args.p_access_token_ciphertext,"fixture-access");assert.notEqual(args.p_refresh_token_ciphertext,"fixture-refresh");
      return Promise.resolve({data:{ok:true},error:null});
     }
     if(name==="get_figma_oauth_credential"&&saved)return Promise.resolve({data:{ok:true,figma_user_id:saved.p_figma_user_id,access_token_ciphertext:saved.p_access_token_ciphertext,refresh_token_ciphertext:saved.p_refresh_token_ciphertext,access_token_expires_at:saved.p_access_token_expires_at,encryption_key_version:saved.p_encryption_key_version,credential_version:1,active_binding_count:1},error:null});
     throw Error("unexpected mock RPC "+name);
    }
   };
   return client as unknown as Client;
  };
  const run=makeApiHandler(env,{makeClient:mockClient});
  const pending=makeApiHandler({...env,providerRoutesEnabled:false},{makeClient:mockClient});
  assert.equal((await pending(request("/api/integrations/figma/callback"))).status,503);
  assert.equal((await run(request("/api/unknown"))).status,404);
  assert.equal((await run(request("/auth/confirm","", {Origin:"https://wrong.invalid"}))).status,403);
  const confirm=await run(request("/auth/confirm?token_hash=fixture-hash&type=signup",""));
  assert.equal(confirm.status,303);assert.equal(confirm.headers.get("Location"),env.origin+"/dashboard");assert.equal(otpCalls,1);
  const pkce=await run(request("/auth/confirm?code=fixture-pkce"));assert.equal(pkce.status,303);assert.equal(pkce.headers.get("Location"),env.origin+"/dashboard");assert.equal(pkceCalls,1);
  const ambiguous=await run(request("/auth/confirm?code=fixture-pkce&token_hash=fixture&type=email"));assert.equal(pkceCalls,1);assert.equal(otpCalls,1);assert.match(ambiguous.headers.get("Location")!,/confirmation-failed/);
  const callback="/api/integrations/figma/callback?code=fixture-code&state="+encodeURIComponent(state);
  const session="buildmap_figma_oauth_session="+auth.sessionCookie;
  const invalid=await run(request(callback,"sb-fixture-auth-token=owner"));
  assert.match(invalid.headers.get("Location")??"",/figma-oauth-state/);
  assert.equal(providerCalls.length,0);
  const wrongUser=await run(request(callback,"sb-fixture-auth-token=guest; "+session));
  assert.match(wrongUser.headers.get("Location")??"",/figma-oauth-user/);
  assert.equal(providerCalls.length,0);
  const good=await run(request(callback,"sb-fixture-auth-token=owner; "+session));
  assert.match(good.headers.get("Location")??"",/updated=figma-read-connected/);
  assert.match(good.headers.get("Set-Cookie")??"",/Path=\/api\/integrations\/figma/);
  assert.equal(providerCalls.length,3);assert.ok(saved);
  const read="/api/projects/"+project+"/integrations/figma/context?linkId="+link;
  const [owner,other,noCookie]=await Promise.all([run(request(read)),run(request(read,"sb-fixture-auth-token=guest")),run(request(read,""))]);
  assert.equal(owner.status,200);assert.equal(other.status,404);assert.equal(noCookie.status,401);
  const output=await owner.json();assert.equal(output.title,"Fixture file");assert.ok(output.captureToken);assert.equal(JSON.stringify(output).includes("fixture-access"),false);
  assert.equal(providerCalls.length,4);
  badProof=true;assert.equal((await run(request(read))).status,409);assert.equal(providerCalls.length,4);
  assert.equal((await run(request(read,"sb-fixture-auth-token=owner",{"Sec-Fetch-Site":"cross-site"}))).status,403);
  for(const route of ["/api/integrations/github/callback","/api/integrations/github/setup","/api/integrations/notion/callback"]){
   const result=await run(request(route));assert.equal(result.status,303);assert.equal(new URL(result.headers.get("Location")!).origin,env.origin);
  }
  for(const suffix of ["github/activity","notion/resource"]){
   const result=await run(request("/api/projects/"+project+"/integrations/"+suffix+"?linkId="+link,""));assert.equal(result.status,401);
  }
  assert.equal(providerCalls.length,4);
  // New separate app and key; legacy fixture data is immutable across the actual callback.
  const old=JSON.stringify(saved);
  const v2={BUILDMAP_FIGMA_PUBLIC_OAUTH_ENABLED:"1",BUILDMAP_PROVIDER_V2_MODE:"staged",FIGMA_V2_APP_CONFIRMED:"1",FIGMA_CLIENT_ID_V2:"fixture-new-client",FIGMA_CLIENT_SECRET_V2:"fixture-new-secret",FIGMA_OAUTH_STATE_SECRET_V2:"fixture-v2-state-secret-not-live",FIGMA_CREDENTIAL_ENCRYPTION_KEY_V2:Buffer.alloc(32,72).toString("base64"),FIGMA_CREDENTIAL_PROOF_KEY_V2:Buffer.alloc(32,73).toString("base64"),FIGMA_REDIRECT_URI_V2:env.origin+"/api/integrations/figma/callback"};
  for(const [k,v] of Object.entries(v2)){previous.set(k,Deno.env.get(k));Deno.env.set(k,v);}
  const v2auth=createFigmaAuthorization({projectId:project,linkId:link,userId:user});
  const v2url=new URL(v2auth.url);challenge=v2url.searchParams.get("code_challenge")??"";
  assert.equal(v2url.searchParams.get("client_id"),v2.FIGMA_CLIENT_ID_V2);
  const callbackV2="/api/integrations/figma/callback?code=fixture-code&state="+encodeURIComponent(v2url.searchParams.get("state")??"");
  Deno.env.delete("BUILDMAP_FIGMA_PUBLIC_OAUTH_ENABLED");
  const beforePending=providerCalls.length;
  const pendingCallback=await run(request(callbackV2,"sb-fixture-auth-token=owner; buildmap_figma_oauth_session="+v2auth.sessionCookie));
  assert.match(pendingCallback.headers.get("Location")??"",/figma-public-connection-pending/);
  assert.equal(providerCalls.length,beforePending);
  Deno.env.set("BUILDMAP_FIGMA_PUBLIC_OAUTH_ENABLED","1");
  const staged=await run(request(callbackV2,"sb-fixture-auth-token=owner; buildmap_figma_oauth_session="+v2auth.sessionCookie));
  assert.match(staged.headers.get("Location")??"",/figma-v2-staged/);
  assert.equal(v2row?.status,"staged");assert.equal(JSON.stringify(saved),old);
  assert.equal((await run(request(read))).status,409);
  const generationId=new URL(staged.headers.get("Location")!).searchParams.get("generationId")!;
  await activateExistingProviderV2(mockClient(request(read)),link,"figma",generationId);
  assert.equal(v2row?.status,"active");assert.equal(JSON.stringify(saved),old);
  Deno.env.set("BUILDMAP_PROVIDER_V2_MODE","active");
  const active=await run(request(read));assert.equal(active.status,200);
  const activeBody=await active.json();assert.equal(activeBody.title,"Fixture file");assert.match(activeBody.captureToken,/\.v2\./);
  assert.equal(JSON.stringify(saved),old);
  // Separate synthetic first-time scenario: native active mode, no previous generation.
  native=true;nativeExists=false;v2row=undefined;
  previous.set("BUILDMAP_PROVIDER_V2_NATIVE_ENABLED",Deno.env.get("BUILDMAP_PROVIDER_V2_NATIVE_ENABLED"));
  Deno.env.set("BUILDMAP_PROVIDER_V2_NATIVE_ENABLED","1");
  const authorizeNative=createFigmaAuthorization({projectId:project,linkId:link,userId:user});
  const nativeUrl=new URL(authorizeNative.url);challenge=nativeUrl.searchParams.get("code_challenge")!;
  const nativeCb="/api/integrations/figma/callback?code=fixture-code&state="+encodeURIComponent(nativeUrl.searchParams.get("state")!);
  const nativeStage=await run(request(nativeCb,"sb-fixture-auth-token=owner; buildmap_figma_oauth_session="+authorizeNative.sessionCookie));
  assert.match(nativeStage.headers.get("Location")??"",/figma-v2-staged/);assert.equal(nativeExists,true);
  const nativeGeneration=new URL(nativeStage.headers.get("Location")!).searchParams.get("generationId")!;
  await activateExistingProviderV2(mockClient(request(read)),link,"figma",nativeGeneration);
  assert.equal((await run(request(read))).status,200);
  previous.set("BUILDMAP_PROVIDER_V2_SHARED_ENABLED",Deno.env.get("BUILDMAP_PROVIDER_V2_SHARED_ENABLED"));
  Deno.env.set("BUILDMAP_PROVIDER_V2_SHARED_ENABLED","1");
  const sharedRead="/api/projects/"+project+"/integrations/figma/context?linkId="+sharedLink;
  const exchanges=providerCalls.filter(x=>x==="/v1/oauth/token").length;
  rateLimited=true;
  await assert.rejects(()=>tryConnectSharedProviderV2(mockClient(request(sharedRead)),project,sharedLink,"figma"),(e:unknown)=>!!e&&typeof e==="object"&&"status" in e&&e.status===429&&"retryAfterSeconds" in e&&e.retryAfterSeconds===120);
  assert.equal(sharedProof,null);assert.equal(JSON.stringify(saved),old);assert.equal(providerCalls.filter(x=>x==="/v1/oauth/token").length,exchanges);
  rateLimited=false;
  assert.equal(await tryConnectSharedProviderV2(mockClient(request(sharedRead)),project,sharedLink,"figma"),true);
  assert.equal(providerCalls.filter(x=>x==="/v1/oauth/token").length,exchanges);
  const sharedResponse=await run(request(sharedRead));assert.equal(sharedResponse.status,200);assert.equal((await sharedResponse.json()).fileKey,sharedKey);
  const proof=sharedProof;sharedProof="q".repeat(43);assert.equal((await run(request(sharedRead))).status,409);sharedProof=proof;
  await disconnectProviderV2(mockClient(request(read)),link,"figma");
  assert.equal((await run(request(read))).status,409);assert.equal((await run(request(sharedRead))).status,200);
  assert.equal(await tryConnectSharedProviderV2(mockClient(request(read)),project,link,"figma"),true);assert.equal((await run(request(read))).status,200);
  await disconnectProviderV2(mockClient(request(read)),link,"figma");
  await disconnectProviderV2(mockClient(request(sharedRead)),sharedLink,"figma");
  assert.equal((await run(request(sharedRead))).status,409);assert.equal(JSON.stringify(saved),old);
 }finally{
  globalThis.fetch=oldFetch;
  for(const [k,v] of previous){if(v===undefined)Deno.env.delete(k);else Deno.env.set(k,v);}
 }
});
Deno.test("social callback requires fresh consent and verified provider identity, retaining the same account profile",async()=>{
 const env={url:"https://fixture.supabase.co",publicKey:"sb_publishable_fixture",origin:"https://fixture.example",authConfirmationEnabled:true};
 let exchanges=0,metadataWrites=0,profileReads=0,signouts=0;let verifiedEmail=true,identity="github";
 const userId="00000000-0000-4000-8000-000000000099";
 const client={auth:{exchangeCodeForSession:async(code:string)=>{exchanges++;return {error:code==="fixture-code"?null:{message:"invalid"}}},getUser:async()=>({data:{user:{id:userId,email:"fixture@example.invalid",email_confirmed_at:verifiedEmail?"2026-12-30T00:00:00Z":null,identities:[{provider:identity}],user_metadata:{}}}}),updateUser:async()=>{metadataWrites++;return{error:null}},signOut:async()=>{signouts++;return{error:null}}},from:(table:string)=>{const chain={select:()=>chain,eq:(col:string,value:string)=>{if(table==="user_profiles"){assert.equal(col,"auth_user_id");assert.equal(value,userId)}return chain},maybeSingle:async()=>{profileReads++;return{data:{id:table==="user_profiles"?"fixture-profile":"fixture-builder"},error:null}}};return chain}} as unknown as Client;
 const handler=makeApiHandler(env,{makeClient:()=>client});const call=(suffix:string,cookie="")=>handler(new Request(env.url+"/functions/v1/buildmap-api-qa/auth/confirm"+suffix,{headers:{Origin:env.origin,apikey:env.publicKey,Cookie:cookie}}));
 const fresh=`buildmap_social_consent=github:${Date.now()}`;const expired=`buildmap_social_consent=github:${Date.now()-700000}`;
 const missing=await call("?social=1&code=fixture-code");assert.match(missing.headers.get("Location")??"",/social-cancelled/);assert.equal(exchanges,0);
 const stale=await call("?social=1&code=fixture-code",expired);assert.match(stale.headers.get("Location")??"",/social-cancelled/);assert.equal(exchanges,0);
 const denied=await call("?social=1&code=wrong",fresh);assert.match(denied.headers.get("Location")??"",/confirmation-failed/);
 const success=await call("?social=1&code=fixture-code&next=//foreign.invalid",fresh);assert.equal(success.status,303);assert.equal(success.headers.get("Location"),env.origin+"/dashboard");assert.equal(metadataWrites,1);assert.equal(profileReads,2);assert.ok(success.headers.getSetCookie().some(x=>x.startsWith("buildmap_social_consent=")&&x.includes("Max-Age=0")));
 verifiedEmail=false;const noEmail=await call("?social=1&code=fixture-code",fresh);assert.match(noEmail.headers.get("Location")??"",/social-email-required/);assert.equal(signouts,1);assert.equal(profileReads,2);
 verifiedEmail=true;identity="google";const wrongIdentity=await call("?social=1&code=fixture-code",fresh);assert.match(wrongIdentity.headers.get("Location")??"",/social-email-required/);assert.equal(signouts,2);
});
