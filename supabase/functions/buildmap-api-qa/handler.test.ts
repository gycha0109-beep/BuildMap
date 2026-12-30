import assert from "node:assert/strict";
import {Buffer} from "node:buffer";
import {createHash} from "node:crypto";
import {makeApiHandler} from "./handler.ts";
import {createFigmaAuthorization} from "./generated/lib/figma/oauth.ts";
import type {Client} from "./runtime/context.ts";

Deno.test("all routes, OAuth PKCE, signed proof, ownership, capture, auth confirm, concurrency",async()=>{
 const env={url:"https://fixture.supabase.co",publicKey:"sb_publishable_fixture",origin:"https://fixture.example",providerRoutesEnabled:true,authConfirmationEnabled:true};
 const project="00000000-0000-4000-8000-000000000011",link="00000000-0000-4000-8000-000000000012",user="fixture-user";
 const fileKey="abcdefghijklmnopqrstuv",pointer="https://www.figma.com/design/"+fileKey+"/Fixture";
 const configured={FIGMA_CLIENT_ID:"fixture-client",FIGMA_CLIENT_SECRET:"fixture-secret",FIGMA_OAUTH_STATE_SECRET:"only-fixture-state-material-not-a-live-key",FIGMA_CREDENTIAL_ENCRYPTION_KEY:Buffer.alloc(32,71).toString("base64"),FIGMA_REDIRECT_URI:env.origin+"/api/integrations/figma/callback"};
 const previous=new Map(Object.keys(configured).map(k=>[k,Deno.env.get(k)]));
 const oldFetch=globalThis.fetch;
 const providerCalls:Array<string>=[];
 let saved:Record<string,unknown>|undefined;
 let otpCalls=0;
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
   if(url.pathname.endsWith("/meta"))return Response.json({file:{name:"Fixture file"}});
   if(url.pathname==="/v1/files/"+fileKey)return Response.json({name:"Fixture file",version:"fixture-version",lastModified:"2026-01-01T00:00:00.000Z",document:{children:[{id:"0:1",name:"Fixture page",type:"CANVAS"}]}});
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
     verifyOtp:async()=>{otpCalls++;confirmed=true;return{error:null};},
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
      if(table==="integration_bindings"&&isOwner&&saved)data={external_connection_id:saved.p_figma_user_id,external_resource_id:saved.p_resource_id,external_resource_type:saved.p_resource_type,binding_proof:badProof?"not-the-proof":saved.p_binding_proof};
      return{data,error:null};
     }};
     return chain;
    },
    rpc:(name:string,args:Record<string,unknown>)=>{
     assert.equal(isOwner,true);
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
  assert.equal(confirm.status,307);assert.equal(confirm.headers.get("Location"),env.origin+"/dashboard");assert.equal(otpCalls,1);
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
   const result=await run(request(route));assert.equal(result.status,307);assert.equal(new URL(result.headers.get("Location")!).origin,env.origin);
  }
  for(const suffix of ["github/activity","notion/resource"]){
   const result=await run(request("/api/projects/"+project+"/integrations/"+suffix+"?linkId="+link,""));assert.equal(result.status,401);
  }
  assert.equal(providerCalls.length,4);
 }finally{
  globalThis.fetch=oldFetch;
  for(const [k,v] of previous){if(v===undefined)Deno.env.delete(k);else Deno.env.set(k,v);}
 }
});
