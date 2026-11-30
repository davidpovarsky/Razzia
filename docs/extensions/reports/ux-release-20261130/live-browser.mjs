import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const root='/mnt/development/projects/tadazz-ux-release-20261130';
const require=createRequire(path.join(root,'extensions/package.json'));
const {chromium,expect}=require('@playwright/test');
const credentials=JSON.parse(fs.readFileSync(0,'utf8'));
assert.equal(credentials.accountId,'920be654-7b30-434c-a840-0bf51cf94696');
assert.equal(credentials.email,'directory-review@tadazz.com');
const out=path.join(root,'.ux-integration/live-browser');fs.mkdirSync(out,{recursive:true});
const report={source:'50f6c8debefb269b0dd5aff6db6754849407835b',started:new Date().toISOString(),origin:'https://tadazz.com',checks:[],errors:[],forbiddenWrites:[],screenshots:[],success:false,realPurchases:false};
const hash=x=>createHash('sha256').update(x).digest('hex');
const pass=(name,detail={})=>report.checks.push({name,passed:true,...detail});
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
let context,page,token,fixtureId,before;
async function shot(name){await page.waitForTimeout(450);await page.screenshot({path:path.join(out,name+'.jpg'),type:'jpeg',quality:85});report.screenshots.push(name+'.jpg')}
try{
 context=await browser.newContext({viewport:{width:1440,height:1000},locale:'en-GB'});
 await context.addInitScript(()=>localStorage.setItem('i18nextLng','en'));
 await context.route('**/*',route=>{
  const r=route.request(),u=new URL(r.url());
  if(u.origin==='https://tadazz.com'&&!['GET','HEAD','OPTIONS'].includes(r.method())&&!['/api/accounts/login','/api/auth/session','/api/auth/logout'].includes(u.pathname)){
   report.forbiddenWrites.push({path:u.pathname,method:r.method()});return route.abort();
  }
  return route.continue();
 });
 page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',()=>report.errors.push('pageerror'));
 await page.goto('https://tadazz.com/?view=store&lng=en');
 await expect(page.locator('[data-catalogue-card]')).toHaveCount(19);
 await page.getByRole('searchbox',{name:'Search games'}).fill('Crown');
 await expect(page.locator('[data-catalogue-card]')).toHaveCount(1);
 await page.getByRole('searchbox',{name:'Search games'}).fill('');
 const card=page.locator('[data-catalogue-card="family-mixup"]');
 await card.locator('[data-preview-cover-action]').scrollIntoViewIfNeeded();await page.mouse.move(0,0);await page.waitForTimeout(400);await card.locator('[data-preview-cover-action]').hover();
 await expect(card.locator('[data-preview-mode="teaser"]')).toBeVisible();
 await expect(card.locator('[data-preview-ready="true"]')).toBeVisible({timeout:20000});
 await card.locator('[data-preview-cover-action]').click();await expect(page.locator('dialog:modal')).toBeVisible();
 await page.locator('dialog:modal').getByTestId('game-viewer-close').click();
 pass('Actual public gallery, search, hover and click preview');await shot('public-gallery');
 await page.setViewportSize({width:390,height:844});
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));pass('Actual public mobile gallery width');
 await page.setViewportSize({width:1440,height:1000});
 await page.goto('https://tadazz.com/?view=pricing&lng=en');
 await expect(page.locator('[data-billing-plan]')).toHaveCount(4);
 for(const [i,price]of ['£46','£64','£81','£127'].entries())await expect(page.locator('[data-billing-plan]').nth(i).locator('.pricing-amount bdi')).toHaveText(price);
 await expect(page.locator('[data-billing-plan] .pricing-currency-note')).toHaveCount(0);
 await expect(page.locator('[data-pricing-currency-disclosure]')).toHaveCount(1);
 await expect(page.locator('[data-pricing-currency-disclosure]')).toBeVisible();
 pass('Actual catalogue prices and one disclosure');await shot('public-pricing');
 await page.getByRole('link',{name:'Continue to account & licences',exact:true}).click();
 await expect(page).toHaveURL(/\/login\?/);
 await expect(page.getByRole('button',{name:'Continue with Google',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Continue with Apple',exact:true})).toHaveCount(0);
 await expect(page.getByLabel('Password',{exact:true})).toHaveAttribute('minlength','12');
 pass('Real purchase action requires login; Google and password access retained');await shot('public-login');
 await page.goto('https://tadazz.com/login?returnTo=%2Fstudio%2Fgames&lng=en');
 await page.getByLabel('Email address',{exact:true}).fill(credentials.email);
 await page.getByLabel('Password',{exact:true}).fill(credentials.password);
 await page.getByRole('button',{name:'Log in',exact:true}).click();
 await expect(page).toHaveURL(/\/studio\/games$/);
 await expect(page.getByRole('button',{name:'Sign out',exact:true})).toBeVisible();
 credentials.password='';token=await page.evaluate(()=>localStorage.getItem('token'));
 assert(token);
 async function read(url){const r=await context.request.get('https://tadazz.com'+url,{headers:{Authorization:'Bearer '+token}});assert.equal(r.status(),200);return r.json()}
 const account=await read('/api/accounts/me');assert.equal(account.id,credentials.accountId);assert.equal(account.verified,true);
 pass('Actual dedicated verified reviewer login');
 const listing=await read('/api/quizz');const fixture=listing.quizz.find(q=>q.subject==='Directory Review Quiz');
 assert(fixture,'Existing dedicated fixture must exist; do not create or edit customer data');fixtureId=fixture.id;
 before=await read('/api/quizz/'+encodeURIComponent(fixtureId));assert.equal(before.questions.length,5);
 await page.goto('https://tadazz.com/manager/quizz/'+encodeURIComponent(fixtureId));
 await page.getByTestId('editor-save-btn').waitFor();
 await page.getByTestId('editor-timeline').getByTestId('editor-question-card-0').click();
 const preview=page.getByTestId('question-preview-native-stage');
 await preview.getByTestId('tadazz-card-0').waitFor({timeout:20000});
 await expect(preview.locator('[data-v4-choice]')).toHaveCount(4);
 pass('Actual existing fixture editor and four-answer native preview',{fixtureId,questions:5});await shot('live-fixture-editor');
 await page.goto('https://tadazz.com/studio/games');
 const after=await read('/api/quizz/'+encodeURIComponent(fixtureId));assert.equal(hash(JSON.stringify(after)),hash(JSON.stringify(before)));
 pass('Existing original fixture bytes unchanged',{fixtureId,sha256:hash(JSON.stringify(after))});
 const logout=await context.request.post('https://tadazz.com/api/auth/logout',{headers:{Authorization:'Bearer '+token}});assert.equal(logout.status(),200);pass('Actual native logout');
 assert.deepEqual(report.forbiddenWrites,[]);assert.deepEqual(report.errors,[]);report.success=true;
}catch(error){report.failure=error instanceof assert.AssertionError?'assertion-failed':error.name;process.exitCode=1}
finally{credentials.password='';token=undefined;report.finished=new Date().toISOString();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');await context?.close();await browser.close();console.log(JSON.stringify(report))}
