import { standardClient } from "./lib/cloudflare/standard-client";
import { createConnectedPreview } from "./lib/cloudflare/connected-preview";
export default createConnectedPreview(standardClient);
