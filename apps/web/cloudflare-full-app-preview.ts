import {fullAppProxy,type FullProxyEnv} from "./lib/cloudflare/full-app-proxy";
const fullAppPreview={fetch(request:Request,env:FullProxyEnv){return fullAppProxy(request,env);}};
export default fullAppPreview;
