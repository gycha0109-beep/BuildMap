from pathlib import Path
import json,time,uuid,re
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent; BASE='http://127.0.0.1:55476'; OUT=ROOT/'moderation-browser';OUT.mkdir(exist_ok=True); people=json.loads((ROOT/'personas.json').read_text())['people'];owner,reporter,moderator,commenter=[people[i-1] for i in [1,3,6,4]]
lat=[];errors=[];outside=[];results=[]
def key():return str(uuid.uuid4())
def api(p,route,fields=None,expected=200):
 s=time.perf_counter();r=p.evaluate('''async ({route,fields})=>{let r=await fetch('/api/community/'+route,{method:fields===null?'GET':'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},...(fields===null?{}:{body:JSON.stringify(fields)})});return{status:r.status,data:await r.json()}}''',{'route':route,'fields':fields});lat.append({'route':route.split('?')[0],'status':r['status'],'ms':round((time.perf_counter()-s)*1000,2)});assert r['status']==expected,(route,r,expected);return r['data']
def ready(p,selector='#community-root'):p.locator(selector+'[aria-busy="false"]').wait_for(timeout=30000)
def visit(p,hash):p.goto(BASE+'/community#'+hash);ready(p)
def login(p,person):
 p.goto(BASE+'/fast#login');ready(p,'#fast-shell');f=p.locator('form[action="/api/__migration-action/signInAction"]');f.locator('[name=email]').fill(person['email']);f.locator('[name=password]').fill('synthetic-password');
 with p.expect_response(lambda r:'/api/__migration-action/signInAction' in r.url and r.request.method=='POST') as rr:f.locator('button[data-action=signInAction]').click()
 assert rr.value.status==200;p.wait_for_url(re.compile(r'#dashboard'));ready(p,'#fast-shell');visit(p,'latest')
def screenshot(p,name):assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1');p.screenshot(path=OUT/(name+'.png'),full_page=True)
def confirm(p,card,label):
 card.get_by_role('button',name=label,exact=True).click();
 with p.expect_response(lambda r:r.url.endswith('/api/community/moderate-report') and r.request.method=='POST') as response:p.locator('dialog button[type=submit]').click()
 assert response.value.status==200,response.value.text();ready(p);return response.value.json()
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=str(ROOT/'chromium/usr/lib/chromium/chromium-headless-shell'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage']);
 def page(w,h):
  c=browser.new_context(viewport={'width':w,'height':h});p=c.new_page();p.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   if r.request.url.startswith(BASE+'/'):r.continue_()
   else:outside.append(r.request.url.split(':')[0]);r.abort()
  c.route('**/*',route);return p
 O,R,M,C,G=page(1440,960),page(1440,960),page(390,844),page(390,844),page(390,844)
 for p,person in zip([O,R,M,C],[owner,reporter,moderator,commenter]):login(p,person)
 visit(G,'latest');assert api(M,'context')['can_moderate'] and not api(R,'context')['can_moderate'] and not api(O,'context')['can_moderate'];api(G,'moderation?status=open',expected=403);api(R,'moderation?status=open',expected=403);api(R,'moderate-report',{'reportId':key(),'action':'hide'},403);visit(R,'moderation');assert R.get_by_text('접근할 수 없습니다.',exact=True).count()==1;screenshot(R,'01-ordinary-user-denied')
 pid=owner['projectId'];bid=owner['builderId'];uid=api(O,'updates/'+pid)[0]['id'];lit='QA 운영자 검수 <b>literal text</b>';cid=api(C,'comment',{'projectId':pid,'updateId':uid,'body':lit,'requestId':key()})['id'];types=[('update',uid,'QA 운영자 게시물 신고'),('project',pid,'QA 운영자 프로젝트 신고'),('profile',bid,'QA 운영자 프로필 신고'),('comment',cid,'QA 운영자 댓글 신고')]
 for kind,id,reason in types:api(R,'report',{'kind':kind,'id':id,'reason':reason});assert api(G,'project/'+pid)['project_id']==pid
 visit(M,'settings');M.get_by_role('link',name='운영 신고함 열기').click();M.get_by_role('heading',name='운영 신고함',exact=True).wait_for();ready(M);screenshot(M,'02-mobile-operator-inbox')
 rows=api(M,'moderation?status=open&limit=30');assert len(rows)>=4 and all('reporter_id' not in r for r in rows);assert 'QA-private-only-' not in json.dumps(rows)
 def state(kind,hidden):
  if kind=='update': assert any(x['id']==uid for x in api(G,'updates/'+pid)) != hidden
  elif kind=='project':api(G,'project/'+pid,expected=404 if hidden else 200)
  elif kind=='profile':api(G,'profile/'+bid,expected=404 if hidden else 200);api(G,'project/'+pid,expected=404 if hidden else 200)
  else: assert any(x['id']==cid for x in api(G,'comments/'+pid+'?updateId='+uid)) != hidden
 for kind,id,reason in types:
  M.get_by_role('button',name='전체',exact=True).click();ready(M);card=M.locator('.service-report').filter(has_text=reason);card.wait_for();r=next(x for x in api(M,'moderation?status=all&limit=30') if x['reason']==reason);api(O,'moderate-report',{'reportId':r['id'],'action':'hide'},403);
  if kind=='comment':assert card.get_by_text(lit,exact=True).count()==1 and card.locator('.report-comment b').count()==0
  confirm(M,card,'공개 내용 숨기기');state(kind,True);M.locator('.service-report').filter(has_text=reason).get_by_role('button',name='공개 내용 복구',exact=True).wait_for();ready(M);screenshot(M,'03-hidden-'+kind)
  if kind=='comment':api(O,'moderate-comment',{'commentId':cid,'hidden':False});state(kind,True)
  card=M.locator('.service-report').filter(has_text=reason);card.get_by_role('button',name='공개 내용 복구',exact=True).wait_for();confirm(M,card,'공개 내용 복구');state(kind,False);M.locator('.service-report').filter(has_text=reason).get_by_role('button',name='공개 내용 숨기기',exact=True).wait_for();ready(M);screenshot(M,'04-restored-'+kind);results.append(kind+' hide and restore actual browser/HTTP pass')
 # Dismiss leaves content visible.
 p2=commenter['projectId'];api(R,'report',{'kind':'project','id':p2,'reason':'QA 운영자 검토 종결 신고'});visit(M,'moderation');M.get_by_role('button',name='전체',exact=True).click();ready(M);card=M.locator('.service-report').filter(has_text='QA 운영자 검토 종결 신고');card.wait_for();confirm(M,card,'신고 종결');api(G,'project/'+p2);r=next(x for x in api(M,'moderation?status=all&limit=30') if x['reason']=='QA 운영자 검토 종결 신고');assert r['status']=='resolved' and r['last_action']=='dismiss' and not r['target_hidden'];screenshot(M,'05-report-dismiss');results.append('dismiss with no public hiding and no reporter identity')
 assert not errors,errors;assert not outside,outside;browser.close()
v=sorted(x['ms'] for x in lat);data={'pass':True,'syntheticOnly':True,'actors':4,'guest':True,'httpCalls':len(lat),'browserUiVerified':True,'p95Ms':v[min(len(v)-1,int(len(v)*.95))],'results':results,'browserErrors':errors,'externalRequests':outside,'latencies':lat};(OUT/'result.json').write_text(json.dumps(data,ensure_ascii=False,indent=2));print(json.dumps({k:v for k,v in data.items() if k!='latencies'},ensure_ascii=False))
