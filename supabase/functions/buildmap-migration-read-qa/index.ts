import {makeHandler} from "./handler.ts";
const url=Deno.env.get("SUPABASE_URL")??"";
const publishable=JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")??"{}").default;
if(!url||typeof publishable!=="string"||!publishable.startsWith("sb_publishable_"))throw new Error("Supabase publishable configuration unavailable");
Deno.serve(makeHandler({url,publicKey:publishable}));
