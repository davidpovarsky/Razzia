'use strict';
const { createRequire } = require('node:module');
const { chromium } = createRequire(process.cwd() + '/extensions/package.json')('@playwright/test');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');

const output = '/var/tmp/tadazz-social-public-20261129';
const root = path.join(output, 'web');
const screenshots = path.join(output, 'browser-screenshots');
const receiptPath = path.join(output, 'browser-receipt.json');
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const git = (...args) => execFileSync('git', args, { cwd: process.cwd(), encoding: 'utf8' }).trim();
const base = '9adeb40ff2c54653d41aa0aa0edae92891e48b98';
const approved = {
  socialAuth: '1fba0b8aa0d26e91d6739d1f59aaab2778e83be5',
  publicPlugin: '2a76252d47d93cb1980ea06ae2f4347309c28922',
  liveWholePoundPricing: '1ecd913f0dc33476ba84da92476bf38729ede77e',
};
const generatedManifest = 'extensions/src/core/show-library/application-preview-build.json';
const isRuntime = (name) =>
  /^(extensions\/src\/|packages\/socket\/src\/|packages\/web\/(?:src|public)\/)/.test(name) &&
  !/(?:\/tests\/|\/submission\/|\/fixtures\/|\.md$|\.nodecheck\.ts$|\.(?:test|spec)\.[cm]?[jt]sx?$)/.test(name);
const fixtureFiles = {
  '/api/billing/catalog': path.join(process.cwd(), '.hotfix-evidence/catalog.json'),
  '/api/billing/config': path.join(process.cwd(), '.hotfix-evidence/config.json'),
};
const fixtureBodies = Object.fromEntries(Object.entries(fixtureFiles).map(([route, file]) => [route, fs.readFileSync(file)]));
fixtureBodies['/api/auth/mode'] = Buffer.from(JSON.stringify({ accountsEnabled: true, socialProviders: ['google'] }));
const usedFixtures = [];
const unexpectedApis = [];
const declaredRefusals = [];
const blockedExternalRequests = [];
const servedAssets = new Map();
const missingAssets = [];
const errors = [];
const findings = [];
const mediaTypes = {
  '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css',
  '.html': 'text/html', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4',
};
let origin;
const server = http.createServer((req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    // The public-page fixture deliberately provides no anonymous native token
    // or account branding. Preserve the original refusal statuses explicitly.
    if (req.method === 'POST' && pathname === '/api/auth/session') {
      declaredRefusals.push({ method: req.method, pathname, status: 405, reason: 'Native session issuance is outside this compiled public-page fixture; no token is minted.' });
      res.writeHead(405).end();
      return;
    }
    if (req.method === 'GET' && pathname === '/branding/theme.json') {
      declaredRefusals.push({ method: req.method, pathname, status: 404, reason: 'Optional account branding is absent; source loader explicitly supports null branding.' });
      res.writeHead(404).end();
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      unexpectedApis.push({ method: req.method, pathname });
      res.writeHead(405).end();
      return;
    }
    if (fixtureBodies[pathname]) {
      usedFixtures.push(pathname);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(fixtureBodies[pathname]);
      return;
    }
    if (pathname.startsWith('/api/')) {
      unexpectedApis.push({ method: req.method, pathname });
      res.writeHead(404, { 'Content-Type': 'application/json' }).end('{"error":"outside-declared-fixtures"}');
      return;
    }
    let file = path.resolve(root, '.' + pathname);
    if (file !== root && !file.startsWith(root + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      if (pathname === '/' || pathname === '/login') file = path.join(root, 'index.html');
      else {
        missingAssets.push(pathname);
        res.writeHead(404).end();
        return;
      }
    }
    const bytes = fs.readFileSync(file);
    const relative = path.relative(root, file).split(path.sep).join('/');
    if (!servedAssets.has(relative)) servedAssets.set(relative, { path: relative, bytes: bytes.length, sha256: sha256(bytes) });
    res.writeHead(200, { 'Content-Type': mediaTypes[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : bytes);
  } catch (error) {
    errors.push('Static server: ' + String(error));
    res.writeHead(500).end();
  }
});
const started = new Date().toISOString();
let browser, buildReceipt, buildReceiptSha256, sourceScope, browserVersion;
async function record(page, view, width, details, pageErrors) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images).map((image) => image.complete ? Promise.resolve() : new Promise((resolve) => {
      image.addEventListener('load', resolve, { once: true });
      image.addEventListener('error', resolve, { once: true });
    })));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const layout = await page.evaluate(() => ({
    viewport: innerWidth, scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    brokenImages: Array.from(document.images).filter((image) => !image.complete || image.naturalWidth === 0).map((image) => image.getAttribute('src')),
  }));
  const file = path.join(screenshots, view + '-' + width + '.png');
  await page.screenshot({ path: file, fullPage: true });
  const finding = {
    view, viewport: { width, height: 900 },
    url: new URL(page.url()).pathname + new URL(page.url()).search,
    heading: await page.locator('h1').first().innerText(),
    ...details, layout, pageErrors: [...pageErrors],
    screenshot: { path: file, sha256: sha256(fs.readFileSync(file)) },
  };
  findings.push(finding);
  assert(layout.scrollWidth <= layout.viewport + 1, view + ' overflows at ' + width);
  assert.equal(layout.brokenImages.length, 0, view + ' has a broken image');
  assert.equal(pageErrors.length, 0, view + ' raised a page error');
}
(async () => {
  try {
    const receiptBytes = fs.readFileSync(path.join(output, 'build-receipt.json'));
    buildReceipt = JSON.parse(receiptBytes);
    buildReceiptSha256 = sha256(receiptBytes);
    assert.equal(buildReceipt.success, true, 'Combined build receipt must be successful before browser execution');
    assert(fs.existsSync(path.join(root, 'index.html')), 'Compiled candidate index is missing');
    const head = git('rev-parse', 'HEAD');
    const changed = git('diff', '--name-only', base, head).split('\n').filter(Boolean).filter(isRuntime);
    const allowed = new Map();
    for (const [lane, revision] of Object.entries(approved)) {
      for (const name of git('diff', '--name-only', base, revision).split('\n').filter(Boolean).filter(isRuntime)) {
        const candidates = allowed.get(name) || [];
        candidates.push({ lane, revision, blob: git('rev-parse', revision + ':' + name) });
        allowed.set(name, candidates);
      }
    }
    const files = changed.map((name) => {
      const blob = git('rev-parse', head + ':' + name);
      const match = (allowed.get(name) || []).find((candidate) => candidate.blob === blob);
      return { path: name, blob, approvedLane: match?.lane || null, generatedManifest: name === generatedManifest };
    });
    const dirtyRuntime = git('diff', '--name-only', 'HEAD').split('\n').filter(Boolean).filter(isRuntime);
    sourceScope = {
      head, base, approved,
      activeUxExcluded: { branch: 'codex/tadazz-ux-staging-20261129', workspace: 'C:\\Users\\DAVID\\Code\\Tadazz-UX-Review-20261129', observedHead: '711c64cb050bd65b099197c09358bef35bc0c869', note: 'Separate active uncommitted redesign; no files imported. Candidate runtime blobs are compared with approved auth, public integration and whole-pound pricing commits.' },
      files, dirtyRuntime,
      unexpectedRuntimeFiles: files.filter((file) => !file.approvedLane && !file.generatedManifest).map((file) => file.path),
    };
    assert.equal(sourceScope.unexpectedRuntimeFiles.length, 0, 'Candidate contains runtime source outside the approved lane blobs');
    assert(dirtyRuntime.every((name) => name === generatedManifest), 'Unexpected dirty runtime source');
    fs.mkdirSync(screenshots, { recursive: true });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    browserVersion = browser.version();
    for (const width of [1440, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'en-GB', serviceWorkers: 'block' });
      await context.route('**/*', (route) => {
        const requestUrl = new URL(route.request().url());
        if (requestUrl.origin === origin) return route.continue();
        blockedExternalRequests.push({ origin: requestUrl.origin, pathname: requestUrl.pathname });
        return route.abort();
      });
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(String(error)));
      page.setDefaultTimeout(15000);

      await page.goto(origin + '/?view=integrations&lng=en', { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { level: 1, name: 'Tadazz Gameshow integrations', exact: true }).waitFor();
      const article = page.locator('article[aria-labelledby="integrations-title"]');
      assert((await article.innerText()).includes('https://tadazz.com/mcp'));
      assert((await article.innerText()).includes('does not imply that a listing is published'));
      await record(page, 'integrations', width, { endpointNoticeVisible: true, listingStatusQualified: true }, pageErrors);
      await article.getByRole('link', { name: 'Get help with Tadazz', exact: true }).click();
      await page.getByRole('heading', { level: 1, name: 'Tadazz support', exact: true }).waitFor();
      const support = page.locator('article[aria-labelledby="support-title"]');
      assert.equal(await support.locator('a[href="mailto:hello@tadazz.com"]').count(), 1);
      await record(page, 'support', width, { reachedThroughIntegrationLink: true, supportEmailVisible: true }, pageErrors);
      await support.getByRole('link', { name: 'Privacy policy', exact: true }).click();
      await page.locator('#legal-privacy-title').waitFor();
      const privacy = page.locator('section[aria-labelledby="connected-services-privacy"]');
      await privacy.getByRole('heading', { name: 'Optional sign-in and AI integrations', exact: true }).waitFor();
      const privacyText = await privacy.innerText();
      assert(privacyText.includes('Google or Apple'));
      assert(privacyText.includes('ChatGPT or Claude'));
      await record(page, 'privacy', width, { reachedThroughSupportLink: true, socialAndAiNoticeVisible: true }, pageErrors);

      await page.goto(origin + '/login?returnTo=%2Fstudio&lng=en', { waitUntil: 'domcontentloaded' });
      const google = page.getByRole('button', { name: 'Continue with Google', exact: true });
      await google.waitFor();
      assert(await google.isEnabled());
      assert.equal(await page.locator('.account-social-apple').count(), 0);
      assert(await page.locator('input[type="email"]').isVisible());
      assert(await page.locator('input[type="password"]').isVisible());
      await record(page, 'login-google-fixture', width, { fixture: '/api/auth/mode', configuredProviders: ['google'], googleVisibleAndEnabled: true, emailSignInVisible: true, providerLoginExecuted: false }, pageErrors);

      await page.goto(origin + '/?view=pricing&lng=en', { waitUntil: 'domcontentloaded' });
      await page.locator('[data-billing-plan]').first().waitFor();
      assert.equal(await page.locator('[data-billing-plan]').count(), 4);
      const prices = (await page.locator('.pricing-amount').allTextContents()).map((text) => text.replace(/\s/g, ''));
      assert.deepEqual(prices, ['£46', '£64', '£81', '£127']);
      assert.equal(await page.locator('.pricing-currency-note').count(), 4);
      await record(page, 'pricing', width, { fixtures: ['/api/billing/catalog', '/api/billing/config'], cards: 4, wholePoundPrices: prices, currencyNoteCount: 4, checkoutExecuted: false }, pageErrors);
      await context.close();
    }
    assert.equal(unexpectedApis.length, 0, 'Unexpected API activity outside declared fixtures');
    assert.equal(missingAssets.length, 0, 'Missing compiled assets');
    assert.equal(errors.length, 0, 'Static fixture server errors');
  } catch (error) {
    errors.push(error?.stack || String(error));
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.listening ? server.close(resolve) : resolve());
    const receipt = {
      task: 'Compiled combined social/public candidate acceptance',
      success: errors.length === 0 && findings.length === 10,
      started, completed: new Date().toISOString(), node: process.version,
      browserRuntime: { version: browserVersion || null, cacheRoot: process.env.PLAYWRIGHT_BROWSERS_PATH || null, priorLaunchAttempt: 'browser-receipt.launch-attempt.json', priorBoundaryAttempt: 'browser-receipt.boundary-attempt.json' },
      script: { path: __filename, sha256: sha256(fs.readFileSync(__filename)) },
      buildReceipt: { source: buildReceipt?.source || null, sha256: buildReceiptSha256 || null, success: buildReceipt?.success ?? null },
      sourceScope,
      fixtureBoundary: {
        note: 'Only declared auth-mode and billing API responses are fixtures. The actual compiled web candidate is served locally. No provider authorization, real account login, checkout, directory publication or production interaction is exercised.',
        responses: Object.entries(fixtureBodies).map(([route, body]) => ({ route, sha256: sha256(body), source: fixtureFiles[route] || 'inline Google-only configured-provider response', body: JSON.parse(body) })),
        usedRoutes: [...new Set(usedFixtures)].sort(),
        externalNetworkAllowed: false, blockedExternalRequests, unexpectedApis, declaredRefusals,
      },
      findings, servedAssets: [...servedAssets.values()], missingAssets, errors,
    };
    fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + '\n');
    console.log(JSON.stringify({ success: receipt.success, receiptPath, receiptSha256: sha256(fs.readFileSync(receiptPath)), source: receipt.buildReceipt.source, views: findings.map(({ view, viewport }) => ({ view, width: viewport.width })), errors }));
    if (!receipt.success) process.exitCode = 1;
  }
})();
