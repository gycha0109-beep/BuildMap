"""Actual Chromium UI + loopback synthetic PSQL RPC fixture. No real user, no live service."""
from pathlib import Path
import json,os,re,sys
from playwright.sync_api import sync_playwright
ROOT=Path(sys.argv[1]).resolve();OUT=ROOT/'screens';OUT.mkdir(exist_ok=True)
BASE='http://127.0.0.1:55476';PID='aa520000-0000-4000-8000-000000000031'
CONTRIB='aa520000-0000-4000-8000-000000000022';READER='aa520000-0000-4000-8000-000000000023'
logs=[];js_errors=[];external=[]
def log(s):logs.append(s);print(s,flush=True)
def ready(p):p.locator('#fast-shell[aria-busy=false]').wait_for(timeout=15000)
def shot(p,name):
    ready(p);assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),name
    p.screenshot(path=OUT/(name+'.png'),full_page=True);(OUT/(name+'.txt')).write_text(p.locator('body').inner_text())
def navigate(p,hash):
    dest=BASE+'/fast#'+hash
    if p.url==dest:p.reload()
    else:p.goto(dest)
    ready(p)
def submit(p,action,form=None):
    f=form or p.locator('form[action="/api/__migration-action/'+action+'"]').first
    with p.expect_response(lambda r:'/api/__migration-action/'+action in r.url and r.request.method=='POST',timeout=12000) as q:
        f.locator('button[type=submit]').click()
    r=q.value;assert r.status==200,(action,r.status,r.text());assert not r.json().get('error'),r.text();ready(p);return r.json()
def form(p,a):return p.locator('form[action="/api/__migration-action/'+a+'"]')
def api(p,route,fields=None):
    return p.evaluate('''async ({route,fields,pid})=>{const r=await fetch(route,{method:fields===null?'GET':'POST',headers:fields===null?{}:{'Content-Type':'application/json'},...(fields===null?{}:{body:JSON.stringify({projectId:pid,fields})})});return {status:r.status,data:await r.json()}}''',dict(route=route,fields=fields,pid=PID))
def expand(p,label):p.get_by_text(label,exact=True).first.click()
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=str(ROOT/'chromium/usr/lib/chromium/chromium-headless-shell'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 def page(actor,w,h):
    c=browser.new_context(viewport={'width':w,'height':h},is_mobile=w<500,has_touch=w<500);p=c.new_page()
    p.set_default_timeout(10000);p.on('pageerror',lambda err:js_errors.append(str(err)));c.route('**/*',lambda rr:rr.continue_() if rr.request.url.startswith(BASE+'/') else (external.append(rr.request.url),rr.abort()))
    if actor:p.goto(BASE+'/__fixture/actor/'+actor);ready(p)
    return p
 owner=page('owner',1440,960);con=page('contributor',390,844);reader=page('reader',390,844);out=page('outsider',1280,900);guest=page(None,390,844)
 try:
    owner.locator('.simple-project-row').first.click();owner.get_by_role('heading',name='QA · 동네 산책 지도',exact=True).wait_for()
    owner.get_by_role('link',name='논의',exact=True).click();owner.get_by_role('heading',name='함께 논의',exact=True).wait_for();shot(owner,'01-owner-empty')
    route='/api/__migration-read/discussion/'+PID
    assert api(con,route)['status']==403;assert api(out,route)['status']==403
    log('Accepted public collaboration alone grants no private discussion access.')
    expand(owner,'함께하는 사람 · 1명')
    f=form(owner,'discussionInviteAction');f.locator('[name=builderId]').select_option(CONTRIB);f.locator('[name=role]').select_option('contributor');submit(owner,'discussionInviteAction',f)
    owner.get_by_text('QA 접근성 디자이너',exact=True).first.wait_for(state='attached'); panel=owner.locator('details').filter(has=owner.get_by_text('함께하는 사람 · 1명',exact=True)).first
    if panel.get_attribute('open') is None:expand(owner,'함께하는 사람 · 1명')
    f=form(owner,'discussionInviteAction');f.locator('[name=builderId]').select_option(READER);f.locator('[name=role]').select_option('reader');submit(owner,'discussionInviteAction',f)
    for who in [con,reader]:
       navigate(who,'dashboard');who.get_by_role('heading',name='함께하는 프로젝트').wait_for();who.locator('.discussion-discovery a').first.click();who.get_by_role('heading',name='프로젝트 논의에 초대받았습니다.').wait_for()
       pending=api(who,route);assert pending['data']['discussion']['role']=='pending' and len(pending['data']['discussion']['threads'])==0
       if who==con:shot(who,'02-mobile-pending')
       submit(who,'discussionRespondAction',form(who,'discussionRespondAction').filter(has_text='참여 수락'));who.get_by_role('heading',name='함께 논의').wait_for()
    log('Two different roles were invited and separately accepted, including mobile pending screen.')
    owner.reload();owner.get_by_role('heading',name='함께 논의').wait_for()
    expand(owner,'＋ 새 논의 열기');f=form(owner,'discussionCreateAction')
    f.locator('[name=title]').fill('지도 확대 버튼 접근성 검토');f.locator('[name=kind]').select_option('task');f.locator('[name=body]').fill('한 손으로 확대 버튼을 누를 수 있는지 확인하고 결과를 남깁니다.');f.locator('[name=assigneeId]').select_option(CONTRIB)
    expand(owner,'개인 기록 또는 결정 연결 · 나만 열람');f.locator('[name=decisionId]').select_option(index=1);f.locator('[name=noteId]').select_option(index=1)
    submit(owner,'discussionCreateAction',f);owner.get_by_text('지도 확대 버튼 접근성 검토',exact=True).first.wait_for();owner.locator('.discussion-thread summary').first.click()
    shot(owner,'03-owner-task')
    con.reload();con.get_by_text('지도 확대 버튼 접근성 검토',exact=True).first.wait_for();con.locator('.discussion-thread summary').first.click();payload=api(con,route)
    assert payload['data']['discussion']['threads'][0]['decision_id'] is None and payload['data']['discussion']['threads'][0]['note_id'] is None
    assert 'PRIVATE_ORIGINAL' not in json.dumps(payload['data'],ensure_ascii=False)
    assert 'PRIVATE_ORIGINAL' not in con.locator('body').inner_text();assert api(con,'/api/__migration-read/workspace/'+PID)['status']==404
    thread=payload['data']['discussion']['threads'][0]['id'];f=form(con,'discussionCommentAction').filter(has_text='댓글 등록');f.locator('[name=body]').fill('QA 접근성 디자이너: 큰 버튼보다 화면 아래 오른쪽 위치가 편합니다.');submit(con,'discussionCommentAction',f)
    con.get_by_text('QA 접근성 디자이너: 큰 버튼보다 화면 아래 오른쪽 위치가 편합니다.',exact=True).wait_for();shot(con,'04-mobile-contributor')
    owner.reload();owner.get_by_text('지도 확대 버튼 접근성 검토',exact=True).first.wait_for()
    if owner.locator('.discussion-thread').first.get_attribute('open') is None:owner.locator('.discussion-thread summary').first.click()
    expand(owner,'답글 달기');f=form(owner,'discussionCommentAction').filter(has_text='답글 등록').first;f.locator('[name=body]').fill('좋습니다. 다음 모바일 검수에 버튼 위치 비교를 추가하겠습니다.');submit(owner,'discussionCommentAction',f)
    owner.get_by_text('좋습니다. 다음 모바일 검수에 버튼 위치 비교를 추가하겠습니다.',exact=True).wait_for();shot(owner,'05-owner-reply')
    reader.reload();reader.get_by_text('지도 확대 버튼 접근성 검토',exact=True).first.wait_for();reader.locator('.discussion-thread summary').first.click()
    assert not form(reader,'discussionCreateAction').count() and not form(reader,'discussionCommentAction').count()
    assert api(reader,'/api/__migration-action/discussionCommentAction',{'threadId':thread,'body':'읽기 권한 확인','parentId':'','requestId':'aa520000-0000-4000-8000-000000000088'})['status']==403
    shot(reader,'06-mobile-reader')
    log('Actual topic, assignment and owner-only record reference; mobile contributor comment, nested owner reply, reader write denied.')
    con.reload();con.get_by_text('지도 확대 버튼 접근성 검토',exact=True).first.wait_for()
    if con.locator('.discussion-thread').first.get_attribute('open') is None:con.locator('.discussion-thread summary').first.click()
    expand(con,'담당자 및 상태 변경');f=form(con,'discussionStatusAction');f.locator('[name=status]').select_option('resolved');submit(con,'discussionStatusAction',f)
    con.get_by_text('해결된 논의입니다. 의견과 결정의 이력은 계속 남습니다.',exact=True).wait_for();shot(con,'07-mobile-resolved')
    assert api(out,route)['status']==403;guest.goto(BASE+'/fast#dashboard');assert api(guest,route)['status']==401
    owner.reload();owner.get_by_text('지도 확대 버튼 접근성 검토',exact=True).first.wait_for();assert len(api(owner,route)['data']['discussion']['threads'][0]['comments'])==2
    for who,kind,title,body in [(con,'question','오프라인에서 지도는 어떻게 보여줄까요?','최근 저장된 산책 경로를 오프라인일 때 어떻게 열지 정하고 싶습니다.'),(owner,'feedback','쉼터 검색 필터를 더 알아보기 쉽게','모바일 사용자가 쉼터 필터를 바로 찾을 수 있는지 의견을 부탁합니다.')]:
       who.reload();who.get_by_role('heading',name='함께 논의').wait_for()
       expand(who,'＋ 새 논의 열기');f=form(who,'discussionCreateAction')
       f.locator('[name=title]').fill(title);f.locator('[name=kind]').select_option(kind);f.locator('[name=body]').fill(body);submit(who,'discussionCreateAction',f)
       who.get_by_text(title,exact=True).first.wait_for()
    owner.reload();owner.get_by_role('heading',name='함께 논의').wait_for()
    snap={k:api(p,route)['data'] for k,p in [('owner',owner),('contributor',con),('reader',reader)]}
    assert {t['kind'] for t in snap['owner']['discussion']['threads']}=={'task','question','feedback'}
    (OUT/'discussion-snapshot.json').write_text(json.dumps(snap,ensure_ascii=False))
    shot(owner,'08-owner-three-topics')
    log('Three topic types actually written, saved review snapshot before member withdrawal.')
    panel=owner.locator('details').filter(has=owner.get_by_text('함께하는 사람 · 3명',exact=True)).first
    if panel.get_attribute('open') is None:expand(owner,'함께하는 사람 · 3명')
    rev=form(owner,'discussionRevokeAction').filter(has=owner.locator('[name=builderId][value="'+CONTRIB+'"]'))
    rev.locator('xpath=ancestor::details[1]/summary').click();rev.locator('input[type=checkbox]').check();submit(owner,'discussionRevokeAction',rev)
    assert api(con,route)['status']==403
    # Reader chooses to leave; previously written discussion history remains for owner.
    reader.reload();reader.get_by_text('논의에서 나가기',exact=True).wait_for();expand(reader,'논의에서 나가기')
    f=form(reader,'discussionRevokeAction');f.locator('input[type=checkbox]').check();submit(reader,'discussionRevokeAction',f)
    assert api(reader,route)['status']==403
    owner.reload();owner.get_by_text('지도 확대 버튼 접근성 검토',exact=True).first.wait_for();assert len(next(t for t in api(owner,route)['data']['discussion']['threads'] if t['id']==thread)['comments'])==2
    log('Contributor resolves thread; owner revokes, reader voluntarily leaves, outsider/guest blocked, resolved comments retained.')
    assert not js_errors,js_errors;assert not external,external
    (OUT/'result.json').write_text(json.dumps({'passed':True,'steps':logs,'jsErrors':js_errors,'external':external,'screenshots':len(list(OUT.glob('*.png')))},ensure_ascii=False,indent=2))
 except Exception as err:
    log('FAILED '+repr(err));(OUT/'result.json').write_text(json.dumps({'passed':False,'steps':logs,'jsErrors':js_errors,'external':external},ensure_ascii=False,indent=2))
    for p,n in [(owner,'owner'),(con,'contributor'),(reader,'reader')]:
       try:p.screenshot(path=OUT/('error-'+n+'.png'),full_page=True);(OUT/('error-'+n+'.txt')).write_text(p.locator('body').inner_text())
       except:pass
    raise
 finally:browser.close()
