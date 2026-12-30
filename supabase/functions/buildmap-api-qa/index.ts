import {makeApiHandler} from "./handler.ts";
const url=Deno.env.get("SUPABASE_URL")??"";
const publishable=JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")??"{}").default;
const origin=Deno.env.get("BUILDMAP_APP_ORIGIN")??"";
if(!url||typeof publishable!=="string"||!publishable.startsWith("sb_publishable_")||!origin)throw Error("Missing API configuration");
// Legacy provider credentials must not be used during migration. Enabling requires separate explicit cutover approval.
Deno.serve(makeApiHandler({url,publicKey:publishable,origin,providerRoutesEnabled:(Deno.env.get("BUILDMAP_PROVIDER_V2_MODE")??"legacy")==="legacy"?Deno.env.get("BUILDMAP_EDGE_LEGACY_PROVIDER_ROUTES")==="1":Deno.env.get("BUILDMAP_EDGE_PROVIDER_V2_ROUTES")==="1",authConfirmationEnabled:Deno.env.get("BUILDMAP_EDGE_APP_WRITE_ENABLED")==="1"}));
