from pathlib import Path
import json,re,time
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent; BASE='http://127.0.0.1:55476';OUT=ROOT/'journey';OUT.mkdir(exist_ok=True)
people=json.loads((ROOT/'personas.json').read_text())['people']
steps=[];errors=[];outside=[]
def log(step):steps.append(step);print(step,flush=True)
def ready(p,sel=None):
 sel=sel or ('#community-root' if '/community' in p.url else '#fast-shell')
 p.locator(sel+'[aria-busy=false]').wait_for(timeout=15000)
def shot(p,name):
 ready(p);assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1');p.screenshot(path=OUT/(name+'.png'),full_page=False);(OUT/(name+'.txt')).write_text(p.locator('body').inner_text())
def goto(p,path):p.goto(BASE+path);ready(p)
def click(p,locator,endpoint):
 with p.expect_response(lambda r:endpoint in r.url and r.request.method=='POST',timeout=12000) as q:locator.click()
 r=q.value;assert r.status==200,(endpoint,r.status,r.text());d=r.json();assert d.get('ok',True) and 'error=' not in d.get('redirect',''),d; p.wait_for_timeout(200);ready(p);return d
def form(p,action):return p.locator('form[action="/api/__migration-action/'+action+'"]')
def submit(p,action,f=None):return click(p,(f or form(p,action)).locator('button[type=submit]').first,'/api/__migration-action/'+action)
def login(p,persona):
 goto(p,'/fast#login');f=form(p,'signInAction');f.locator('[name=email]').fill(persona['email']);f.locator('[name=password]').fill('synthetic-password');click(p,f.locator('button[data-action=signInAction]'),'/api/__migration-action/signInAction');p.wait_for_url(re.compile('#dashboard'));ready(p)
def api(p,path):return p.evaluate('''async p=>{const r=await fetch('/api/community/'+p);return {status:r.status,data:await r.json()}}''',path)
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=str(ROOT/'chromium/usr/lib/chromium/chromium-headless-shell'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 def page(w,h):
  c=browser.new_context(viewport={'width':w,'height':h},is_mobile=w<500,has_touch=w<500);p=c.new_page();p.on('pageerror',lambda e:errors.append(str(e)));c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(BASE+'/') else (outside.append(r.request.url.split(':')[0]),r.abort()));return p
 A=page(1440,960);B=page(390,844);G=page(390,844)
 try:
  goto(G,'/community#latest');shot(G,'00-guest');G.locator('.composer a').click();ready(G);shot(G,'01-login')
  log('가입 UI 확인. 격리 fixture는 실제 이메일 가입을 제공하지 않으므로 기존 합성 계정 로그인으로 여정 진행.')
  login(A,people[0]);shot(A,'02-dashboard');log('Day1: 기존 합성 계정 로그인 및 개인 대시보드 확인')
  goto(A,'/fast#projects');f=form(A,'createProjectAction');f.locator('[name=title]').fill('QA · Local Recipe Notebook');f.locator('[name=description]').fill('가상 개인 프로젝트: 오프라인 레시피 기록 및 장보기 목록');submit(A,'createProjectAction');purl=A.url;print('created',purl,flush=True);pid=re.search(r'[0-9a-f-]{36}',purl).group();shot(A,'03-new-project');log('Day1: 새 private 프로젝트 생성')
  f=form(A,'saveProblemDefinitionAction');f.locator('[name=currentText]').fill('요리 중에는 인터넷 연결이 없어도 레시피를 열어야 한다.');submit(A,'saveProblemDefinitionAction')
  f=form(A,'createHypothesisAction');f.locator('[name=statement]').fill('최근 사용한 레시피 20개를 로컬 캐시하면 첫 로딩 문제가 줄어든다.');submit(A,'createHypothesisAction')
  f=form(A,'createRoughNoteAction');f.locator('[name=body]').fill('Day 4: 네트워크 연결을 끊고 세 번 실행했다. 이전에는 화면이 비었지만 로컬 캐시를 도입하니 최근 레시피가 모두 표시되었다. 다음 단계는 캐시 만료 정책.');submit(A,'createRoughNoteAction');shot(A,'04-private-capture');log('Day4: 문제 정의, 가설, 실제 개발 기록을 저장')
  A.get_by_role('link',name='Review',exact=True).first.click();ready(A);shot(A,'05-review-before');assert A.get_by_role('button',name='AI 처리 다시 시도').count()==0;A.get_by_text('직접 Decision 초안 작성',exact=True).last.click();f=form(A,'createManualDecisionAction').last
  for name,value in {'suggestedTitle':'최근 레시피 20개 로컬 캐시','structuredSummary':'오프라인으로도 최근 레시피를 열도록 저장 방식을 변경한다.','evidence':'비행기 모드 3회 테스트','decision':'최근 20개 캐시','changeContent':'첫 조회는 로컬 우선','nextCheck':'캐시 만료 정책 테스트'}.items():f.locator('[name='+name+']').fill(value)
  submit(A,'createManualDecisionAction',f);submit(A,'finalizePendingDecisionAction',form(A,'finalizePendingDecisionAction').last);A.get_by_role('link',name='Decisions',exact=True).first.click();ready(A);shot(A,'06-decision');log('Day7: 직접 Decision 초안 작성·확정 및 이력 확인')
  goto(A,'/community#settings');pr=A.locator('.project-row').filter(has_text='QA · Local Recipe Notebook');pr.get_by_role('link',name='이 프로젝트의 공개 범위 설정 →').click();A.wait_for_url(re.compile('#decisions/'));ready(A);submit(A,'publishProjectAction');goto(A,'/community#settings');shot(A,'07-settings');p=A.locator('.project-row').filter(has_text='QA · Local Recipe Notebook');p.locator('[name=enabled]').check();p.locator('[name=title]').fill('QA · Local Recipe Notebook');p.locator('[name=summary]').fill('오프라인 레시피 노트 개발 과정만 공개합니다.');click(A,p.locator('button[type=submit]'),'/api/community/project-settings');log('Day8: 별도 동의로 프로젝트 공개·개인 원문 자동 공개 없음')
  goto(A,'/community#latest');A.locator('.composer-detail summary').click();f=A.locator('.composer form');f.locator('[name=projectId]').select_option(pid);f.locator('[name=updateType]').select_option('milestone');f.locator('[name=stage]').select_option('testing');f.locator('[name=eventAt]').fill('2026-12-28');f.locator('[name=body]').fill('QA · Local Recipe Notebook: 오프라인 캐시 구현 후 비행기 모드에서 레시피 조회 성공. 다음 단계는 캐시 만료 정책 검증.');A.locator('.sidebar a[href="#discover"]').click();A.locator('.layout[data-route=discover]').wait_for();A.locator('.sidebar a.nav-link[href="#latest"]').click();A.locator('.layout[data-route=latest]').wait_for();assert A.locator('.composer [name=body]').input_value().startswith('QA · Local Recipe Notebook:');f=A.locator('.composer form');click(A,f.locator('button[type=submit]'),'/api/community/publish-update');shot(A,'08-published');assert api(G,'project/'+pid)['status']==200;assert 'Day 4:' not in json.dumps(api(G,'updates/'+pid),ensure_ascii=False);log('Day8: 별도로 작성한 공개 개발 기록 게시, 비공개 원문 미노출 확인')
  login(B,people[3]);goto(B,'/community#discover');B.locator('[aria-label="검색"]').fill('Local Recipe Notebook');B.get_by_role('button',name='검색',exact=True).click();ready(B);B.get_by_role('link',name='QA · Local Recipe Notebook',exact=True).first.click();ready(B);B.locator('.layout[data-route=project]').wait_for();shot(B,'09-mobile-project');B.get_by_role('button',name='프로젝트 팔로우',exact=True).click();B.get_by_role('button',name='팔로잉',exact=True).wait_for();ready(B)
  card=B.locator('article.update').filter(has_text='오프라인 캐시 구현 후');click(B,card.locator('button.like-action'),'/api/community/like');card.locator('button.like-action[aria-pressed=true]').wait_for();card.locator('button.comment-action').click();card.locator('.comments [name=body]').fill('QA 동료: 캐시 만료 후 오프라인이면 기존 레시피를 계속 보여주는 방식도 검토해 보세요.');click(B,card.locator('.comments button[type=submit]'),'/api/community/comment');B.wait_for_function("document.querySelector('article.update button.comment-action')?.textContent==='댓글 1'");shot(B,'10-mobile-social');log('Day10: 동료 모바일 프로젝트 탐색·팔로우·좋아요·구체적인 댓글')
  B.get_by_role('button',name='협업 제안',exact=True).click();B.locator('dialog [name=body]').fill('QA 동료: 오프라인 캐시 만료 및 복구 테스트 체크리스트를 같이 만들고 싶습니다.');click(B,B.locator('dialog button[type=submit]'),'/api/community/collaborate');shot(B,'11-mobile-collaboration')
  goto(A,'/community#collaborations');c=A.locator('.collab-card').filter(has_text='오프라인 캐시 만료 및 복구');c.get_by_role('button',name='수락',exact=True).click();click(A,A.locator('dialog button[type=submit]'),'/api/community/respond-collaboration');shot(A,'12-accepted');log('Day14: 협업 제안 수락')
  A.locator('.sidebar a.nav-link[href="#me"]').click();A.locator('.layout[data-route=me]').wait_for();A.get_by_role('link',name='QA · Local Recipe Notebook',exact=True).first.wait_for();shot(A,'13-my-activity');A.get_by_role('link',name='QA · Local Recipe Notebook',exact=True).first.click();A.locator('.layout[data-route=project]').wait_for();shot(A,'13-return-own-project');goto(B,'/community#following');shot(B,'14-mobile-following');B.locator('.bottom-nav a[href="#me"]').click();B.locator('.layout[data-route=me]').wait_for();shot(B,'15-mobile-my-activity');log('Day15: 재방문, 내 활동 바로가기·자신의 공개 프로젝트 및 모바일 팔로잉 기록 확인')
 except Exception as e:
  log('FAILED '+repr(e));A.screenshot(path=OUT/'error-desktop.png');B.screenshot(path=OUT/'error-mobile.png');(OUT/'error-desktop.txt').write_text(A.locator('body').inner_text());(OUT/'error-mobile.txt').write_text(B.locator('body').inner_text())
 finally:
  (OUT/'result.json').write_text(json.dumps({'steps':steps,'errors':errors,'outside':outside},ensure_ascii=False,indent=2));browser.close()
if any(x.startswith('FAILED') for x in steps) or errors or outside:raise SystemExit(1)
