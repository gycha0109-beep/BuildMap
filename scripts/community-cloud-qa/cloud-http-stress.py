from pathlib import Path
import json, time, uuid, re
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent; BASE='http://127.0.0.1:55476'; OUT=ROOT/'stress-browser';OUT.mkdir(exist_ok=True);people=json.loads((ROOT/'personas.json').read_text())['people'];a,b,c,d,e=[people[i-1] for i in [1,4,3,2,5]]
results=[];latencies=[];errors=[];outside=[]
def key():return str(uuid.uuid4())
def api(page,route,fields=None,expected=200):
 s=time.perf_counter();res=page.evaluate('''async ({route,fields})=>{const r=await fetch('/api/community/'+route,{method:fields===null?'GET':'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},...(fields===null?{}:{body:JSON.stringify(fields)})});return {status:r.status,data:await r.json()}}''',{'route':route,'fields':fields});latencies.append({'ms':round((time.perf_counter()-s)*1000,2),'status':res['status'],'route':route.split('?')[0]});assert res['status']==expected,(route,res,expected);return res['data']
def ready(p,selector='#community-root'):p.locator(selector+'[aria-busy="false"]').wait_for(timeout=30000)
def login(p,persona):
 p.goto(BASE+'/fast#login');ready(p,'#fast-shell');f=p.locator('form[action="/api/__migration-action/signInAction"]');f.locator('[name=email]').fill(persona['email']);f.locator('[name=password]').fill('synthetic-password');
 with p.expect_response(lambda r:'/api/__migration-action/signInAction' in r.url and r.request.method=='POST') as r:f.locator('button[data-action=signInAction]').click()
 assert r.value.status==200 and 'error=' not in r.value.json()['redirect'];p.wait_for_url(re.compile(r'#dashboard'));ready(p,'#fast-shell');p.goto(BASE+'/community#latest');ready(p);assert api(p,'context')['authenticated']
def visit(p,route):p.goto(BASE+'/community#'+route);ready(p)
def assertmark(p,name):
 assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1');p.screenshot(path=OUT/(name+'.png'),full_page=True)
def send_click(p,route,locator):
 with p.expect_response(lambda r:r.url.endswith('/api/community/'+route) and r.request.method=='POST') as res:locator.click()
 assert res.value.status==200,(route,res.value.status,res.value.text());return res.value.json()
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=str(ROOT/'chromium/usr/lib/chromium/chromium-headless-shell'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 def page(width=1440,height=960):
  ctx=browser.new_context(viewport={'width':width,'height':height});p=ctx.new_page();p.on('pageerror',lambda err:errors.append(str(err)))
  def route(r):
   if r.request.url.startswith(BASE+'/'):r.continue_()
   else:outside.append(r.request.url.split(':')[0]);r.abort()
  ctx.route('**/*',route);return p
 A,B,C,D,E,G=[page(390,844) if x==1 else page() for x in range(6)]
 for p,persona in zip([A,B,C,D,E],[a,b,c,d,e]):login(p,persona)
 visit(G,'latest');assert not api(G,'context')['authenticated'];api(G,'like',{'updateId':str(uuid.uuid4()),'like':True},401)
 # 6 distinct posts and one dedupe, 7th denied by actual HTTP 429.
 first={'projectId':a['projectId'],'updateType':'progress','stage':'testing','body':'QA only: bounded repeated post test','requestId':key()};r=api(A,'publish-update',first);r2=api(A,'publish-update',{**first,'requestId':key()});assert r['id']==r2['id'];
 for i in range(2,7):api(A,'publish-update',{**first,'body':'QA only: distinct stress post '+str(i),'requestId':key()})
 api(A,'publish-update',{**first,'body':'QA only: seventh post','requestId':key()},429);results.append('post dedupe + 6/7 threshold HTTP pass')
 update=api(A,'updates/'+b['projectId'])[0];uid=update['id'];target=b['projectId'];literal='QA only: <b>literal tag</b> & https://example.invalid/no-request';fields={'projectId':target,'updateId':uid,'body':literal,'requestId':key()};cr=api(A,'comment',fields);cid=cr['id'];assert api(A,'comment',{**fields,'requestId':key()})['id']==cid
 for i in range(2,11):api(A,'comment',{**fields,'body':'QA only: bounded comment '+str(i),'requestId':key()})
 api(A,'comment',{**fields,'body':'QA only: eleventh comment','requestId':key()},429);results.append('comment duplicate + 10/11 threshold HTTP pass')
 # Report proof: actor C reports the comment; duplicate stays one. False reports must not hide normal content.
 api(C,'report',{'kind':'comment','id':cid,'reason':'QA: 검수 댓글 신고'});api(C,'report',{'kind':'comment','id':cid,'reason':'QA duplicate'});
 own=api(C,'updates/'+c['projectId'])[0];api(C,'report',{'kind':'update','id':own['id'],'reason':'QA self report'},400)
 feed=api(C,'feed?mode=latest&limit=30');targets=[x for x in feed if x['builder_id']!=c['builderId']][:10];assert len(targets)==10
 for x in targets[:9]:api(C,'report',{'kind':'update','id':x['id'],'reason':'QA bounded false report'});assert api(C,'project/'+x['project_id'])['project_id']==x['project_id']
 api(C,'report',{'kind':'update','id':targets[9]['id'],'reason':'QA over limit'},429);results.append('self/duplicate/false report guard + 10/11 HTTP pass')
 # Actual owner UI must show plain text, hide, restore and resolve.
 visit(B,'project/'+target);box=B.locator('.report-comment').filter(has_text=literal);box.wait_for(timeout=20000);assert box.locator('b').count()==0 and box.locator('a').count()==0;assertmark(B,'01-owner-report-literal');card=B.locator('.project-row').filter(has_text='QA: 검수 댓글 신고');card.get_by_role('button',name='댓글 숨기기',exact=True).click();send_click(B,'moderate-comment',B.locator('dialog button[type=submit]'));B.get_by_text('현재 숨겨져 있음',exact=True).wait_for();assert not any(x['id']==cid for x in api(G,'comments/'+target+'?updateId='+uid));assertmark(B,'02-owner-comment-hidden');card=B.locator('.project-row').filter(has_text='QA: 검수 댓글 신고');card.get_by_role('button',name='댓글 복구',exact=True).click();send_click(B,'moderate-comment',B.locator('dialog button[type=submit]'));B.get_by_text('현재 공개 상태',exact=True).wait_for();assert any(x['id']==cid for x in api(G,'comments/'+target+'?updateId='+uid));assertmark(B,'03-owner-comment-restored');card=B.locator('.project-row').filter(has_text='QA: 검수 댓글 신고');card.get_by_role('button',name='검토 완료',exact=True).click();send_click(B,'resolve-report',B.locator('dialog button[type=submit]'));assert any(x['comment_id']==cid and x['status']=='resolved' and 'reporter_id' not in x for x in api(B,'reports/'+target));assertmark(B,'04-owner-report-resolved');results.append('actual mobile owner UI raw text, hide, restore, resolve pass')
 # Follow/like toggles actually throttled, normal user unaffected.
 state=b['builderId'] in api(A,'context')['person_follows'];
 for i in range(50):state=not state;api(A,'follow',{'kind':'person','targetId':b['builderId'],'follow':state})
 api(A,'follow',{'kind':'person','targetId':b['builderId'],'follow':not state},429);results.append('follow 50/51 threshold HTTP pass')
 liked=next(x for x in api(D,'updates/'+target) if x['id']==uid)['liked_by_me']
 for i in range(50):liked=not liked;api(D,'like',{'updateId':uid,'like':liked})
 api(D,'like',{'updateId':uid,'like':not liked},429);results.append('like 50/51 threshold HTTP pass')
 # 10 different project requests, duplicate idempotency and cap.
 projects=[x for x in api(E,'projects?q=&limit=30') if x['builder_id']!=e['builderId']][:11];assert len(projects)==11
 for i,p in enumerate(projects[:10]):
  f={'projectId':p['project_id'],'body':'QA bounded collaboration request '+str(i),'requestId':key()};rr=api(E,'collaborate',f)
  if i==0:assert api(E,'collaborate',f)['id']==rr['id'];api(E,'collaborate',{**f,'requestId':key()},409)
 api(E,'collaborate',{'projectId':projects[10]['project_id'],'body':'QA 11th proposal','requestId':key()},429);results.append('collaboration replay + duplicate + 10/11 HTTP pass')
 # Block, cross-owner, private read, normal user unaffected.
 private=next(p for p in people if not p['publicProject']);api(A,'project/'+private['projectId'],expected=404);api(A,'project-settings',{'projectId':target,'enabled':True,'title':'QA forbidden','summary':'QA forbidden'},403);
 api(B,'block',{'builderId':a['builderId'],'block':True});api(A,'project/'+target,expected=404);api(A,'comment',{**fields,'body':'QA blocked comment','requestId':key()},403);api(A,'like',{'updateId':uid,'like':True},403);api(A,'follow',{'kind':'person','targetId':b['builderId'],'follow':True},403);api(A,'collaborate',{'projectId':target,'body':'QA blocked proposal','requestId':key()},403)
 assert api(C,'project/'+target)['project_id']==target;api(C,'comment',{'projectId':target,'updateId':uid,'body':'QA normal constructive feedback after stress','requestId':key()});results.append('block + private/cross-owner + normal user HTTP pass')
 assert not errors,errors;assert not outside,outside;browser.close()
vals=sorted(x['ms'] for x in latencies);summary={'pass':True,'syntheticOnly':True,'actors':5,'guest':True,'httpCalls':len(latencies),'p50Ms':vals[len(vals)//2],'p95Ms':vals[int(len(vals)*.95)],'maxMs':max(vals),'results':results,'unexpectedJS':errors,'externalRequests':outside,'latencies':latencies};(OUT/'cloud-http-stress-result.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2));print(json.dumps({k:v for k,v in summary.items() if k!='latencies'},ensure_ascii=False))
