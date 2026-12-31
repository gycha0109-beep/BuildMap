"""Actual mobile & desktop UI, same SQL RPC and synthetic local accounts only."""
from pathlib import Path
import sys,json,uuid,base64
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright,expect
ROOT=Path(sys.argv[1]);OUT=ROOT/'media-screens';OUT.mkdir(exist_ok=True)
BASE='http://127.0.0.1:55477'
PID='aa520000-0000-4000-8000-000000000031'
images=[]
for i,(bg,accent,label) in enumerate([('#eef1e6','#657b61','WALK MAP / ROUTE PREVIEW'),('#e9edf4','#56698a','ACCESSIBILITY / BUTTON TEST'),('#f0e8dd','#aa7955','PARK / SHELTER CARD'),('#eaeaf0','#635f85','MOBILE / FILTER REVIEW')],1):
 im=Image.new('RGB',(800,520),bg);d=ImageDraw.Draw(im);d.rounded_rectangle((64,80,736,455),radius=25,fill='#ffffff');d.text((92,100),label,fill='#202920',font_size=30)
 d.line([(120,370),(240,200),(380,320),(520,175),(670,300)],fill=accent,width=18);d.ellipse((505,160,535,190),fill=accent);d.text((94,400),'SYNTHETIC BUILD TEST',fill=accent,font_size=23)
 file=OUT/f'example-{i}.png';im.save(file);images.append(str(file))
invalid=OUT/'rejected.svg';invalid.write_text('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20"/></svg>')
errors=[];external=[];steps=[]
def log(x):steps.append(x);print(x,flush=True)
def ready(p):p.locator('#community-root[aria-busy=false]').wait_for(timeout=30000)
def shot(p,name):assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),name;p.screenshot(path=OUT/(name+'.png'),full_page=False)
def api(p,path,payload=None):
 return p.evaluate("""async ({path,payload})=>{const r=await fetch('/api/community/'+path,{method:payload===null?'GET':'POST',headers: payload===null?{}:{'Content-Type':'application/json'},...(payload===null?{}:{body:JSON.stringify(payload)})});return {status:r.status,data:(r.headers.get('content-type')||'').includes('json')?await r.json():null,mime:r.headers.get('content-type')}}""",dict(path=path,payload=payload))
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=str(ROOT/'chromium/usr/lib/chromium/chromium-headless-shell'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 def page(actor,w,h):
  c=browser.new_context(viewport={'width':w,'height':h},is_mobile=w<500,has_touch=w<500);p=c.new_page();p.set_default_timeout(25000);p.on('pageerror',lambda e:errors.append(str(e)));p.on('response',lambda r: print('IMAGE RESPONSE',r.status,r.url,flush=True) if '/api/community/media/' in r.url and r.status!=200 else None);c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(BASE) else (external.append(r.request.url),r.abort()));p.goto(BASE+('/__fixture/actor/'+actor if actor else '/community'));ready(p);return p
 owner=page('owner',1440,960);mobile=page('owner',390,844);viewer=page('viewer',390,844);guest=page(None,390,844)
 title='QA 사진 첨부 검수 · 산책경로 개선 전후와 모바일 테스트'
 try:
  mobile.locator('details.composer-detail summary').click();form=mobile.locator('.composer form');form.locator('textarea[name=body]').fill(title)
  inp=form.locator('input[type=file]');inp.set_input_files(str(invalid));mobile.wait_for_timeout(400);assert form.locator('.attachment-preview').count()==0
  inp.set_input_files(images[:2]);expect(form.locator(".attachment-preview")).to_have_count(2,timeout=15000)
  form.get_by_role('button',name='첨부 사진 1 제거').click();expect(form.locator(".attachment-preview")).to_have_count(1,timeout=15000)
  inp.set_input_files(images[:3]);expect(form.locator(".attachment-preview")).to_have_count(4,timeout=15000);assert inp.is_disabled();shot(mobile,'01-mobile-composer');log('Mobile four images, format rejection, thumbnail remove, maximum limit')
  with mobile.expect_response(lambda r:r.url.endswith('/publish-update') and r.request.method=='POST',timeout=30000) as rr:form.get_by_role('button',name='공개 기록 게시').click()
  resp=rr.value;assert resp.status==200,(resp.status,resp.text());uid=resp.json()['id'];ready(mobile);card=mobile.locator('[data-update-id="'+uid+'"]');card.scroll_into_view_if_needed();card.locator('.media-thumb').first.wait_for();assert card.locator('.media-thumb').count()==4;shot(mobile,'02-mobile-published');ids=api(mobile,'images/'+uid)['data'];assert len(ids)==4;log('Actual persisted four images and rendered post')
  owner.reload();ready(owner);card=owner.locator('[data-update-id="'+uid+'"]');card.scroll_into_view_if_needed();card.locator('.media-thumb').first.wait_for();shot(owner,'03-desktop-feed');card.get_by_role('button',name='첨부 사진 1 크게 보기').click();owner.locator('dialog img').wait_for();shot(owner,'04-desktop-enlarged');owner.get_by_role('button',name='닫기',exact=True).click()
  for p in [viewer,guest]:
   p.reload();ready(p);c=p.locator('[data-update-id="'+uid+'"]');c.scroll_into_view_if_needed();c.locator('.media-thumb').first.wait_for();assert c.locator('.media-thumb').count()==4
   expect(c.locator('.media-thumb img')).to_have_count(4,timeout=20000)
   for im in c.locator('.media-thumb img').all():im.scroll_into_view_if_needed();expect(im).to_be_visible()
   for im in c.locator('.media-thumb img').all():
    expect(im).to_have_js_property('complete',True,timeout=20000);assert im.evaluate('(x)=>x.naturalWidth>0'),'all four public images decode'
  assert api(guest,'media/'+ids[0]['id'])['status']==200;shot(viewer,'05-mobile-viewer');log('Other user and guest see public post attachments; desktop enlarge')
  # Preserve actual pre-delete public snapshot as read-only review evidence.
  snap={k:api(guest,k)['data'] for k in ['context','feed?mode=latest&limit=20','projects?q=&limit=4']};snap['images']=ids;snap['updateId']=uid
  snap['rawImages']=[{'meta':m,'data':base64.b64encode(guest.request.get(BASE+'/api/community/media/'+m['id']).body()).decode()} for m in ids]
  (OUT/'snapshot.json').write_text(json.dumps(snap,ensure_ascii=False))
  # Viewer can never edit owner's attachment set, including via direct HTTP.
  payload=dict(projectId=PID,updateId=uid,updateType='progress',body='unauthorized fixture rewrite',requestId=str(uuid.uuid4()),images=[])
  assert api(viewer,'edit-update',payload)['status']==403
  card=owner.locator('[data-update-id="'+uid+'"]');card.locator('summary').click();card.get_by_role('button',name='수정',exact=True).click();dialog=owner.locator('dialog');dialog.locator('.attachment-preview').first.wait_for();assert dialog.locator('.attachment-preview').count()==4;dialog.get_by_role('button',name='첨부 사진 1 제거').click();assert dialog.locator('.attachment-preview').count()==3
  with owner.expect_response(lambda r:r.url.endswith('/edit-update') and r.request.method=='POST',timeout=30000) as rr:dialog.get_by_role('button',name='수정 저장').click()
  assert rr.value.status==200,rr.value.text();ready(owner);assert len(api(owner,'images/'+uid)['data'])==3;assert api(guest,'media/'+ids[0]['id'])['status']==404
  log('Owner edit removes one file, old direct read denied; non-owner write denied')
  card=owner.locator('[data-update-id="'+uid+'"]');card.locator('summary').click();card.get_by_role('button',name='수정',exact=True).click();dialog=owner.locator('dialog');dialog.locator('.attachment-preview').first.wait_for();dialog.get_by_role('button',name='사진 모두 제거').click();assert dialog.locator('.attachment-preview').count()==0
  with owner.expect_response(lambda r:r.url.endswith('/edit-update') and r.request.method=='POST') as rr:dialog.get_by_role('button',name='수정 저장').click()
  assert rr.value.status==200;ready(owner);assert api(guest,'images/'+uid)['data']==[];assert api(guest,'media/'+ids[1]['id'])['status']==404
  log('All attachments removed; post retained and raw URLs no longer available')
  assert not errors,errors;assert not external,external
  (OUT/'result.json').write_text(json.dumps({'status':'PASS','steps':steps,'errors':errors,'external':external,'updateId':uid},ensure_ascii=False,indent=2))
 except:
  for p,n in [(owner,'error-desktop'),(mobile,'error-mobile'),(viewer,'error-viewer')]:
   try:p.screenshot(path=OUT/(n+'.png'));(OUT/(n+'.txt')).write_text(p.locator('body').inner_text())
   except:pass
  raise
 finally:browser.close()
