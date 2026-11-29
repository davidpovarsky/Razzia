'use strict';
const { createRequire } = require('node:module');
const { chromium } = createRequire(process.cwd() + '/extensions/package.json')('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const output = '/var/tmp/tadazz-social-public-20261129/oauth-fix';
const web = path.join(output, 'web');
const receiptPath = path.join(output, 'consent-browser-receipt.json');
const expectedSource = '927bc4db3af222a8330a0cb590c1dbfd00720ee3';
const expectedIndexSha256 = '571bf68ab759f048c5c56b72929e9893f3bc1a01ead26d5a54ca4bb52efff628';
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const account = { id: '11111111-2222-4333-8444-555555555555', email: 'compiled-consent-review@example.invalid', verified: true };
const now = Math.floor(Date.now() / 1000);
const claims = { sub: account.id, role: 'manager', iat: now, exp: now + 900, sid: '66666666-7777-4888-8999-aaaaaaaaaaaa' };
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const unsigned = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode(claims);
const nativeToken = unsigned + '.' + crypto.createHmac('sha256', crypto.randomBytes(32)).update(unsigned).digest('base64url');
const ticket = 'compiled-consent-path-' + crypto.randomBytes(32).toString('hex');
const clientId = 'compiled-issuer-regression-client';
const scopes = ['tadazz.catalog.read', 'tadazz.drafts.read'];
const requests = [], unexpected = [], pageErrors = [], externalBlocked = [], servedAssets = new Map(), errors = [];
let origin, browser, page, inspection, findings, screenshot, buildReceiptDigest, observedRepoHead, browserVersion, policyHeadRequests = 0, accountRequests = 0, sessionRequests = 0, approvalRequests = 0;
const mediaTypes = { '.html':'text/html', '.js':'application/javascript', '.mjs':'application/javascript', '.css':'text/css', '.json':'application/json', '.png':'image/png', '.svg':'image/svg+xml', '.webp':'image/webp', '.woff2':'font/woff2', '.woff':'font/woff', '.ico':'image/x-icon' };
const policy = { 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer', 'Content-Security-Policy':"frame-ancestors 'none'", 'X-Frame-Options':'DENY' };
const started = new Date().toISOString();
async function bodyJson(req) {
  const chunks = []; let length = 0;
  for await (const chunk of req) { length += chunk.length; if (length > 4096) throw new Error('Fixture body too large'); chunks.push(chunk); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
function json(res, status, value) { res.writeHead(status, { ...policy, 'Content-Type':'application/json' }).end(JSON.stringify(value)); }
const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    if (pathname === '/api/accounts/me' && req.method === 'GET') {
      accountRequests++;
      const authorized = req.headers.authorization === 'Bearer ' + nativeToken;
      requests.push({ method:req.method, pathname, authorized });
      if (!authorized) return json(res, 401, { error:'synthetic-session-required' });
      return json(res, 200, account);
    }
    if (pathname === '/api/auth/session' && req.method === 'POST') {
      sessionRequests++;
      const body = await bodyJson(req);
      const authorized = body.token === nativeToken;
      requests.push({ method:req.method, pathname, authorized });
      if (!authorized) return json(res, 401, { error:'synthetic-session-required' });
      return json(res, 200, { token:nativeToken, clientId:account.id, role:'manager', expiresAt:claims.exp });
    }
    if (pathname === '/oauth/inspect' && req.method === 'POST') {
      const body = await bodyJson(req);
      const bound = {
        method:req.method, pathname,
        authorizationMatchesSyntheticNativeSession:req.headers.authorization === 'Bearer ' + nativeToken,
        originMatchesLocalFixture:req.headers.origin === origin,
        ticketMatchesSyntheticRequest:body.ticket === ticket && Object.keys(body).length === 1,
        referrerAbsent:req.headers.referer === undefined,
      };
      requests.push(bound);
      if (!bound.authorizationMatchesSyntheticNativeSession || !bound.originMatchesLocalFixture || !bound.ticketMatchesSyntheticRequest || !bound.referrerAbsent) return json(res, 403, { error:'fixture-binding-failed' });
      inspection = { clientId, scopes, expiresAt:Date.now()+300000, proof:hash(ticket+nativeToken) };
      return json(res, 200, inspection);
    }
    if (pathname === '/oauth/approve') {
      approvalRequests++;
      unexpected.push({ method:req.method, pathname, reason:'Approval is outside the readiness regression' });
      return json(res, 405, { error:'approval-not-permitted-in-fixture' });
    }
    if (pathname === '/branding/theme.json' && req.method === 'GET') {
      requests.push({ method:req.method, pathname, status:404, reason:'Optional account branding absent' });
      return json(res, 404, { error:'optional-branding-absent' });
    }
    if (pathname.startsWith('/api/') || pathname.startsWith('/oauth/')) {
      unexpected.push({ method:req.method, pathname });
      return json(res, 404, { error:'outside-declared-fixture' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      unexpected.push({ method:req.method, pathname });
      return json(res, 405, { error:'method-not-allowed' });
    }
    let file = path.resolve(web, '.' + decodeURIComponent(pathname));
    if (file !== web && !file.startsWith(web + path.sep)) return json(res, 403, { error:'path' });
    if (pathname === '/studio/oauth-consent') {
      file = path.join(web, 'index.html');
      if (req.method === 'HEAD') policyHeadRequests++;
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      unexpected.push({ method:req.method, pathname, reason:'missing-compiled-asset' });
      return json(res, 404, { error:'missing' });
    }
    const bytes = fs.readFileSync(file);
    const name = path.relative(web,file).split(path.sep).join('/');
    if (!servedAssets.has(name)) servedAssets.set(name,{path:name,bytes:bytes.length,sha256:hash(bytes)});
    res.writeHead(200,{...policy,'Content-Type':mediaTypes[path.extname(file)]||'application/octet-stream'});
    res.end(req.method==='HEAD'?undefined:bytes);
  } catch (error) {
    errors.push('Fixture server: '+String(error));
    json(res,500,{error:'fixture-server'});
  }
});
(async () => {
  try {
    const receiptBytes = fs.readFileSync(path.join(output,'build-receipt.json'));
    buildReceiptDigest = hash(receiptBytes);
    const built = JSON.parse(receiptBytes);
    assert.equal(built.success,true,'Root site build must succeed first');
    assert.equal(built.source,expectedSource,'Build source pin differs from the correction commit');
    assert.equal(hash(fs.readFileSync(path.join(web,'index.html'))),expectedIndexSha256,'Unexpected compiled index');
    observedRepoHead = execFileSync('git',['rev-parse','HEAD'],{cwd:process.cwd(),encoding:'utf8'}).trim();
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    origin='http://127.0.0.1:'+server.address().port;
    browser=await chromium.launch({headless:true,args:['--no-sandbox']});
    browserVersion=browser.version();
    const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-GB',serviceWorkers:'block'});
    await context.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin===origin)return route.continue();
      externalBlocked.push({origin:url.origin,pathname:url.pathname});
      return route.abort();
    });
    await context.addInitScript(token=>localStorage.setItem('token',token),nativeToken);
    page=await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror',error=>pageErrors.push(String(error)));
    await page.goto(origin+'/studio/oauth-consent?oauth_request='+encodeURIComponent(ticket)+'&lng=en',{waitUntil:'domcontentloaded'});
    await page.getByRole('heading',{name:'Connect an application',exact:true}).waitFor();
    await page.getByTestId('oauth-client-id').waitFor();
    const allow=page.getByRole('button',{name:'Allow access',exact:true});
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(button=>button.textContent.trim()==='Allow access'&&!button.disabled));
    const visibleAccount=await page.getByTestId('oauth-native-account').innerText();
    const visibleClient=await page.getByTestId('oauth-client-id').innerText();
    const visibleScopes=await page.getByRole('region',{name:'Requested permissions',exact:true}).locator('li').allTextContents();
    assert(visibleAccount.includes(account.email)&&visibleAccount.includes(account.id));
    assert.equal(visibleClient,clientId);
    assert.deepEqual(visibleScopes,scopes);
    assert(await allow.isVisible()&&await allow.isEnabled());
    assert(policyHeadRequests>=1,'Consent surface did not verify the actual response policy');
    assert(accountRequests>=2,'Native account must be checked by Studio and consent proof');
    const inspectRequests=requests.filter(request=>request.pathname==='/oauth/inspect');
    assert(inspectRequests.length>=1,'Actual compiled page never reached /oauth/inspect');
    assert(inspectRequests.every(request=>request.authorizationMatchesSyntheticNativeSession&&request.originMatchesLocalFixture&&request.ticketMatchesSyntheticRequest&&request.referrerAbsent));
    assert.equal(approvalRequests,0,'No approval must occur in the readiness regression');
    await page.evaluate(()=>document.fonts.ready);
    const screenshotPath=path.join(output,'consent-ready.png');
    await page.screenshot({path:screenshotPath,fullPage:true});
    screenshot={path:screenshotPath,sha256:hash(fs.readFileSync(screenshotPath))};
    findings={
      actualCompiledIssuerInspectPath:'/oauth/inspect',inspectRequestCount:inspectRequests.length,
      accountVisible:true,account:visibleAccount,clientVisible:true,clientId:visibleClient,scopesVisible:true,scopes:visibleScopes,
      allowVisible:true,allowEnabled:true,approvalRequests,policyHeadRequests,accountRequests,sessionRequests,
      viewport:{width:1280,height:900},pageErrors:[...pageErrors],
      layout:await page.evaluate(()=>({viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth})),
    };
    assert.equal(pageErrors.length,0,'Consent page raised errors');
    assert.equal(unexpected.length,0,'Unexpected request outside declared fixtures');
    assert.equal(externalBlocked.length,0,'Unexpected external request');
  } catch(error) {
    errors.push(error?.stack||String(error));
    process.exitCode=1;
    if(page&&!screenshot){
      try{const file=path.join(output,'consent-failed.png');await page.screenshot({path:file,fullPage:true});screenshot={path:file,sha256:hash(fs.readFileSync(file))};}catch{}
    }
  } finally {
    if(browser)await browser.close();
    await new Promise(resolve=>server.listening?server.close(resolve):resolve());
    const receipt={
      task:'Compiled consent trusted issuer-path readiness regression',
      success:errors.length===0&&Boolean(findings?.allowEnabled)&&approvalRequests===0,
      source:expectedSource,observedRepoHead,started,completed:new Date().toISOString(),node:process.version,browserVersion,
      browserCache:process.env.PLAYWRIGHT_BROWSERS_PATH||null,
      script:{path:__filename,sha256:hash(fs.readFileSync(__filename))},
      artifact:{web,indexSha256:expectedIndexSha256,buildReceiptSha256:buildReceiptDigest||null},
      fixtureBoundary:{
        synthetic:true,account,clientId,scopes,
        nativeSession:'Synthetic manager JWT with an ephemeral fixture signing key; never a production credential or session.',
        nativeAccount:'/api/accounts/me',nativeSessionRefresh:'/api/auth/session',issuerInspection:'/oauth/inspect',
        pagePolicy:policy,optionalBranding:'404 null branding',approvalPermitted:false,productionAccess:false,externalNetworkAllowed:false,
        requestTicketSha256:hash(ticket),nativeTokenSha256:hash(nativeToken),
      },
      findings,requests,approvalRequests,unexpected,externalBlocked,pageErrors,screenshot,servedAssets:[...servedAssets.values()],errors,
    };
    fs.writeFileSync(receiptPath,JSON.stringify(receipt,null,2)+'\n');
    console.log(JSON.stringify({success:receipt.success,receiptPath,receiptSha256:hash(fs.readFileSync(receiptPath)),source:receipt.source,indexSha256:expectedIndexSha256,findings,errors}));
    if(!receipt.success)process.exitCode=1;
  }
})();
