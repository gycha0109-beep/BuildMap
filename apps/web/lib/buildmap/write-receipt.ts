import {randomUUID} from "node:crypto";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Older forms may omit the key. New forms send and retain a per-submission UUID.
export function writeRequestId(formData:FormData):string|null{
 const raw=formData.get("requestId");
 if(raw===null||raw==="")return randomUUID();
 if(typeof raw!=="string"||!uuid.test(raw))return null;
 return raw.toLowerCase();
}
