// Prepared only; not deployed. Writes and external providers are OFF by default.
import {makeAppEdgeHandler} from "./edge-handler.ts";
const url=Deno.env.get('SUPABASE_URL')??'',publicKey=JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')??'{}').default,origin=Deno.env.get('BUILDMAP_APP_ORIGIN')??'';
if(!url||typeof publicKey!=='string'||!origin)throw Error('App runtime config missing');
Deno.serve(makeAppEdgeHandler({url,publicKey,origin,writeEnabled:Deno.env.get('BUILDMAP_EDGE_APP_WRITE_ENABLED')==='1',qaWriteTitle:Deno.env.get("BUILDMAP_EDGE_QA_WRITE_TITLE"),providerStageOnly:Deno.env.get("BUILDMAP_EDGE_PROVIDER_STAGE_ONLY")==="1",providerActionsEnabled:Deno.env.get('BUILDMAP_EDGE_APP_PROVIDER_ACTIONS')==='1',aiEnabled:Deno.env.get('BUILDMAP_EDGE_APP_AI_ENABLED')==='1'&&!!Deno.env.get('AI_GATEWAY_API_KEY')}));
