// Prepared only; not deployed. Writes and external providers are OFF by default.
import {makeAppEdgeHandler} from "./edge-handler.ts";
const url=Deno.env.get('SUPABASE_URL')??'',publicKey=JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')??'{}').default,origin=Deno.env.get('BUILDMAP_APP_ORIGIN')??'';
if(!url||typeof publicKey!=='string'||!origin)throw Error('App runtime config missing');
const fullRelease=Deno.env.get("BUILDMAP_EDGE_FULL_RELEASE")==="1";
Deno.serve(makeAppEdgeHandler({url,publicKey,origin,writeEnabled:Deno.env.get('BUILDMAP_EDGE_APP_WRITE_ENABLED')==='1',qaWriteTitle:fullRelease?undefined:Deno.env.get("BUILDMAP_EDGE_QA_WRITE_TITLE"),providerStageOnly:!fullRelease&&Deno.env.get("BUILDMAP_EDGE_PROVIDER_STAGE_ONLY")==="1",providerActionsEnabled:Deno.env.get('BUILDMAP_EDGE_APP_PROVIDER_ACTIONS')==='1',communityEnabled:Deno.env.get('BUILDMAP_COMMUNITY_ENABLED')==='1',communityMediaEnabled:Deno.env.get('BUILDMAP_COMMUNITY_MEDIA_ENABLED')==='1',discussionEnabled:Deno.env.get('BUILDMAP_DISCUSSION_ENABLED')==='1',aiEnabled:Deno.env.get('BUILDMAP_EDGE_APP_AI_ENABLED')==='1'&&!!Deno.env.get('AI_GATEWAY_API_KEY')}));
