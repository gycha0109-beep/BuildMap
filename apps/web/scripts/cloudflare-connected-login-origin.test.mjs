import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.BUILDMAP_PLAYWRIGHT_MODULE||'playwright');
const origin=new URL(process.env.BUILDMAP_CONNECTED_TEST_ORIGIN||'http://127.0.0.1:47572');
assert.ok(['127.0.0.1','localhost','buildmap-connected-preview.gycha0109.workers.dev'].includes(origin.hostname));
const browser=await chromium.launch({headless:true});
try {
 const page=await browser.newPage();let observed;
 // The browser submits a synthetic form only. Replace the fixture body with
 // empty fields before the request reaches the server, so this regression test
 // never attempts Supabase authentication or sends an email/password.
 await page.route('**/__migration-login',async route=>{const h=await route.request().allHeaders();observed={method:route.request().method(),origin:h.origin??'absent'};await route.continue({postData:'email=&password='});});
 const landing=await page.goto(new URL('/login',origin).href);assert.equal(await landing.headerValue('referrer-policy'),'same-origin');
 await page.locator('input[type=email]').fill('fixture@example.invalid');await page.locator('input[type=password]').fill('not-real-fixture');
 const [response]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/__migration-login')),page.locator('button[type=submit]').click()]);
 assert.deepEqual(observed,{method:'POST',origin:origin.origin});assert.equal(response.status(),200);
 assert.ok(await page.getByText('로그인하지 못했습니다.',{exact:false}).count());
 const rejected=await fetch(new URL('/__migration-login',origin),{method:'POST',headers:{Origin:'https://invalid.example','Content-Type':'application/x-www-form-urlencoded'},body:'email=&password='});assert.equal(rejected.status,403);
 console.log('Connected preview: real same-origin Chromium form accepted; cross-origin POST denied; no authentication attempted.');
} finally { await browser.close(); }
