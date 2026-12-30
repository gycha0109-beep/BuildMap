import { standardClient } from "./lib/cloudflare/standard-client";
import { createConnectedPreview } from "./lib/cloudflare/connected-preview";
export default createConnectedPreview(standardClient,async (request,env,context)=>{
  const {default:handler}=await import("vinext/server/fetch-handler");
  return handler.fetch(request,env,context);
});
