import { parseCookieHeader, serializeCookieHeader } from "@supabase/ssr";
type CookieOptions = Parameters<typeof serializeCookieHeader>[2];
export class NextRequest extends Request {
 readonly nextUrl: URL;
 readonly cookies: {get:(name:string)=>{name:string;value:string}|undefined};
 constructor(request:Request) {
  super(request);
  this.nextUrl=new URL(this.url);
  const entries=parseCookieHeader(request.headers.get("cookie")??"");
  this.cookies={get:(name)=>entries.find(c=>c.name===name)};
 }
}
export class NextResponse extends Response {
 readonly cookies={
  set:(name:string,value:string,options?:CookieOptions)=>{
   this.headers.append("Set-Cookie",serializeCookieHeader(name,value,{...options,secure:true,httpOnly:true,sameSite:"lax"}));
  },
  delete:(name:string)=>{
   // Existing Figma session cookie is created with a callback-specific path.
   const path=name==="buildmap_figma_oauth_session"?"/api/integrations/figma":"/";
   this.headers.append("Set-Cookie",serializeCookieHeader(name,"",{path,maxAge:0,expires:new Date(0),secure:true,httpOnly:true,sameSite:"lax"}));
  },
 };
 static override redirect(url:string|URL,status=307){return new NextResponse(null,{status,headers:{Location:String(url)}});}
 static override json(data:unknown,init?:ResponseInit){const headers=new Headers(init?.headers);headers.set("Content-Type","application/json");return new NextResponse(JSON.stringify(data),{...init,headers});}
}
