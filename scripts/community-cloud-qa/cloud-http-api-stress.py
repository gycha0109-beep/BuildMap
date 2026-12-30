from pathlib import Path
import json,time,uuid,urllib.request,urllib.error
ROOT=Path(__file__).resolve().parent;BASE='http://127.0.0.1:55476';OUT=ROOT/'stress-api';OUT.mkdir(exist_ok=True);people=json.loads((ROOT/'personas.json').read_text())['people'];a,b,c,d,e=[people[i-1] for i in [1,4,3,2,5]];lat=[];results=[];opener=urllib.request.build_opener(urllib.request.ProxyHandler({}));
def key():return str(uuid.uuid4())
class Actor:
 def __init__(self,p=None):
  self.cookie=''
  if p:
   body={'fields':{'email':p['email'],'password':'synthetic-password'}};r,data=self.raw('/api/__migration-action/signInAction',body);assert r.status==200 and 'error=' not in data['redirect'];self.cookie='; '.join(x.split(';',1)[0] for x in r.headers.get_all('Set-Cookie',[]));assert self.cookie and self.api('context')['authenticated']
 def raw(self,path,fields=None):
  assert path.startswith('/api/');headers={'Content-Type':'application/json','Accept':'application/json','Origin':BASE,'Sec-Fetch-Site':'same-origin'}
  if self.cookie:headers['Cookie']=self.cookie
  req=urllib.request.Request(BASE+path,data=None if fields is None else json.dumps(fields).encode(),headers=headers,method='GET' if fields is None else 'POST')
  try:r=opener.open(req,timeout=15)
  except urllib.error.HTTPError as er:r=er
  return r,json.load(r)
 def api(self,route,fields=None,expected=200):
  s=time.perf_counter();r,data=self.raw('/api/community/'+route,fields);lat.append({'ms':round((time.perf_counter()-s)*1000,2),'status':r.status,'route':route.split('?')[0]});assert r.status==expected,(route,r.status,data,expected);return data
A,B,C,D,E,G=[Actor(p) for p in (a,b,c,d,e,None)];assert not G.api('context')['authenticated'];G.api('like',{'updateId':key(),'like':True},401)
first={'projectId':a['projectId'],'updateType':'progress','stage':'testing','body':'QA only: bounded repeated post test','requestId':key()};r=A.api('publish-update',first);assert A.api('publish-update',{**first,'requestId':key()})['id']==r['id']
for i in range(2,7):A.api('publish-update',{**first,'body':'QA only: distinct stress post '+str(i),'requestId':key()})
A.api('publish-update',{**first,'body':'QA only: seventh post','requestId':key()},429);results.append('post dedupe + 6/7 HTTP cap')
target=b['projectId'];uid=A.api('updates/'+target)[0]['id'];literal='QA only: <b>literal tag</b> & https://example.invalid/no-request';fields={'projectId':target,'updateId':uid,'body':literal,'requestId':key()};cid=A.api('comment',fields)['id'];assert A.api('comment',{**fields,'requestId':key()})['id']==cid
for i in range(2,11):A.api('comment',{**fields,'body':'QA only: bounded comment '+str(i),'requestId':key()})
A.api('comment',{**fields,'body':'QA only: eleventh comment','requestId':key()},429);results.append('comment duplicate + 10/11 HTTP cap')
C.api('report',{'kind':'comment','id':cid,'reason':'QA moderation report'});C.api('report',{'kind':'comment','id':cid,'reason':'QA duplicate report'});own=C.api('updates/'+c['projectId'])[0];C.api('report',{'kind':'update','id':own['id'],'reason':'QA self report'},400)
targets=[x for x in C.api('feed?mode=latest&limit=30') if x['builder_id']!=c['builderId']][:10];assert len(targets)==10
for x in targets[:9]:C.api('report',{'kind':'update','id':x['id'],'reason':'QA bounded false report'});assert C.api('project/'+x['project_id'])['project_id']==x['project_id']
C.api('report',{'kind':'update','id':targets[9]['id'],'reason':'QA over limit'},429);results.append('self/duplicate/false report guard + 10/11 HTTP cap')
rep=next(x for x in B.api('reports/'+target) if x['comment_id']==cid);assert rep['comment_body']==literal and not rep['comment_hidden'] and 'reporter_id' not in rep
B.api('moderate-comment',{'commentId':cid,'hidden':True});assert not any(x['id']==cid for x in G.api('comments/'+target+'?updateId='+uid));assert next(x for x in B.api('reports/'+target) if x['id']==rep['id'])['comment_hidden'];B.api('moderate-comment',{'commentId':cid,'hidden':False});assert any(x['id']==cid and x['body']==literal for x in G.api('comments/'+target+'?updateId='+uid));B.api('resolve-report',{'reportId':rep['id']});assert next(x for x in B.api('reports/'+target) if x['id']==rep['id'])['status']=='resolved';results.append('real HTTP moderator report content/raw text, hide, restore, resolve')
state=b['builderId'] in A.api('context')['person_follows'];
for _ in range(50):state=not state;A.api('follow',{'kind':'person','targetId':b['builderId'],'follow':state})
A.api('follow',{'kind':'person','targetId':b['builderId'],'follow':not state},429);results.append('follow toggle 50/51 HTTP cap')
liked=next(x for x in D.api('updates/'+target) if x['id']==uid)['liked_by_me']
for _ in range(50):liked=not liked;D.api('like',{'updateId':uid,'like':liked})
D.api('like',{'updateId':uid,'like':not liked},429);results.append('like toggle 50/51 HTTP cap')
projects=[x for x in E.api('projects?q=&limit=30') if x['builder_id']!=e['builderId']][:11];assert len(projects)==11
for i,p in enumerate(projects[:10]):
 f={'projectId':p['project_id'],'body':'QA bounded proposal '+str(i),'requestId':key()};rr=E.api('collaborate',f)
 if i==0:assert E.api('collaborate',f)['id']==rr['id'];E.api('collaborate',{**f,'requestId':key()},409)
E.api('collaborate',{'projectId':projects[10]['project_id'],'body':'QA eleventh proposal','requestId':key()},429);results.append('collaboration replay/duplicate + 10/11 HTTP cap')
private=next(p for p in people if not p['publicProject']);A.api('project/'+private['projectId'],expected=404);A.api('project-settings',{'projectId':target,'enabled':True,'title':'QA forbidden','summary':'QA forbidden'},403);B.api('block',{'builderId':a['builderId'],'block':True});A.api('project/'+target,expected=404);A.api('comment',{**fields,'body':'QA blocked comment','requestId':key()},403);A.api('like',{'updateId':uid,'like':True},403);A.api('follow',{'kind':'person','targetId':b['builderId'],'follow':True},403);A.api('collaborate',{'projectId':target,'body':'QA blocked proposal','requestId':key()},403);assert C.api('project/'+target)['project_id']==target;C.api('comment',{'projectId':target,'updateId':uid,'body':'QA constructive feedback after stress','requestId':key()});results.append('block + private/cross-owner + unaffected normal actor HTTP pass')
vals=sorted(x['ms'] for x in lat);s={'pass':True,'syntheticOnly':True,'actors':5,'guest':True,'httpCalls':len(lat),'p50Ms':vals[len(vals)//2],'p95Ms':vals[min(len(vals)-1,int(len(vals)*.95))],'maxMs':max(vals),'results':results,'latencies':lat,'browserUiVerified':False,'note':'Actual Deno HTTP API and restored PostgREST/PostgreSQL clone; no browser claims.'};(OUT/'result.json').write_text(json.dumps(s,ensure_ascii=False,indent=2));print(json.dumps({k:v for k,v in s.items() if k!='latencies'},ensure_ascii=False))
