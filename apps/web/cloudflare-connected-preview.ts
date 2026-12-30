import { createConnectedPreview } from "./lib/cloudflare/connected-preview";
export default createConnectedPreview(async (request,env,context)=>{
  const {default:handler}=await import("vinext/server/fetch-handler");
  return handler.fetch(request,env,context);
});
