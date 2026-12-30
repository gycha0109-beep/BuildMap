import { createConnectedPreview } from "./lib/cloudflare/connected-preview";
import { componentClient } from "./lib/cloudflare/component-client";
export default createConnectedPreview(componentClient);
