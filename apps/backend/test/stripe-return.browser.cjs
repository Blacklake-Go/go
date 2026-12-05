// Real app routes plus a previously packaged static release. Run only with the isolated loopback merchant API.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { once } = require('node:events');
const { chromium } = require('playwright');
const { PrismaClient } = require('@prisma/client');

const dbUrl = new URL(process.env.DATABASE_URL);
const api = new URL(process.env.SUPDANCE_TEST_API);
const site = new URL(process.env.FRONTEND_URL);
assert.deepEqual([dbUrl.hostname,dbUrl.port,dbUrl.pathname],['127.0.0.1','25421','/supdance_saas_merchant_fixture']);
assert.equal(api.origin,'http://127.0.0.1:25428'); assert.equal(site.origin,'https://localhost:25427');
assert.equal(process.env.SUPDANCE_CONFIG_ENVIRONMENT,'test');
const db = new PrismaClient();
const releaseDir = path.resolve(process.env.SUPDANCE_TEST_STATIC_RELEASE);
const org = 'fixture-org-a';
const config = '/admin/payments/stripe/config';
const project = path.resolve(__dirname,'../../../docs/supdance-go/evidence');

async function login(id) {
  const res = await fetch(new URL('/auth/login',api),{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({provider:'LOCAL',email:id+'@example.invalid',password:process.env.SUPDANCE_FIXTURE_PASSWORD})});
  assert.ok(res.ok,'fixture login');
  return res.headers.getSetCookie().find(s=>s.startsWith('auth=')).split(';')[0];
}
async function run() {
  const admin = (await login('fixture-a-platform'))+'; showorg=fixture-platform-workspace';
  const ownerCookie = await login('fixture-a-admin');
  const owner = ownerCookie+'; showorg='+org;
  const request = (route,cookie,body) => fetch(new URL(route,api),{method:body?'POST':'GET',
    headers:{cookie,origin:site.origin,'content-type':'application/json'},body:body && JSON.stringify(body)});
  const sub = () => db.subscription.findUnique({where:{organizationId:org}});
  assert.equal(await sub(),null,'start with an unpaid test organization');
  assert.equal((await db.organization.findUniqueOrThrow({where:{id:org}})).paymentId,'cus_supdancefixture');
  const memberships = await db.userOrganization.findMany({where:{organizationId:org}});
  const before = await (await request(config,admin)).json();
  assert.equal(before.environment,'test');
  assert.equal(before.effective.action,'disable','start with the closed merchant fixture');
  const source = before.history.find(row=>['activate','rollback'].includes(row.action));
  assert.ok(source,'run stripe-merchant.http.cjs first');
  async function merchant(action) {
    const state = await (await request(config,admin)).json();
    const response = await request(config+'/'+action,admin,{expectedVersion:state.version,
      ...(action==='rollback' ? {sourceVersion:source.version} : {})});
    assert.equal(response.status,201,'merchant '+action);
  }
  async function scenario(status) {
    const res = await fetch('http://127.0.0.1:'+Number(process.env.SUPDANCE_TEST_STRIPE_PORT)+'/fixture/subscription',{
      method:'POST',headers:{authorization:'Bearer sk_test_supdancefixturebrowser'},body:new URLSearchParams({status})});
    assert.equal(res.status,200);
  }
  const manifest = JSON.parse(await fs.readFile(path.join(releaseDir,'release.json')));
  assert.equal(manifest.release,path.basename(releaseDir));
  let publicRequests = 0;
  let outage = false;
  const server = http.createServer(async (req,res) => {
    try {
      const {pathname} = new URL(req.url,'http://127.0.0.1');
      if (pathname==='/api/public/channel-availability') {
        publicRequests++;
        assert.equal(req.headers.cookie,undefined);
        if (outage) {res.writeHead(503);res.end();return;}
        const upstream=await fetch(new URL('/public/channel-availability',api));
        res.writeHead(upstream.status,{'content-type':'application/json','cache-control':'no-store'});res.end(await upstream.text());return;
      }
      const name=pathname==='/pricing'?'pricing.html':pathname==='/home'?'home.html':
        pathname.replace('/go-public/'+manifest.release+'/','/').slice(1);
      const file=path.resolve(releaseDir,name);
      assert.ok(file.startsWith(releaseDir+path.sep));
      const contents=await fs.readFile(file);
      const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
      res.writeHead(200,{'content-type':types[path.extname(file)] || 'application/octet-stream'});res.end(contents);
    } catch {res.writeHead(404);res.end();}
  });
  const browser = await chromium.launch({channel:'chrome',headless:true});
  try {
    await db.userOrganization.update({where:{userId_organizationId:{userId:'fixture-a-admin',organizationId:org}},data:{role:'SUPERADMIN',disabled:false}});
    await scenario('empty');
    server.listen(0,'127.0.0.1'); await once(server,'listening');
    const local='http://127.0.0.1:'+server.address().port;
    const ctx=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:844}});
    await ctx.route(/^https?:\/\/(?!localhost[:/]|127\.0\.0\.1[:/])/,r=>r.abort());
    const page=await ctx.newPage();
    page.setDefaultTimeout(35_000);
    // A cold development build compiles the full calendar before the browser can hydrate.
    page.setDefaultNavigationTimeout(360_000);
    const buy=page.getByRole('link',{name:'选择 Team',exact:true});
    const paused=page.getByRole('status').filter({hasText:'付款通道暂未开放'});
    await page.goto(local+'/pricing?period=YEARLY');
    await paused.waitFor();
    assert.equal(await buy.count(),0);
    await merchant('rollback');
    await buy.waitFor();
    const href=await buy.getAttribute('href');
    assert.equal(href,'/billing?plan=TEAM&period=YEARLY');
    assert.equal(await page.getByRole('button',{name:/按年付费/}).first().getAttribute('aria-pressed'),'true');
    await page.getByRole('button',{name:'按月付费'}).first().click();
    assert.equal(await buy.getAttribute('href'),'/billing?plan=TEAM&period=MONTHLY');
    await page.getByRole('button',{name:/按年付费/}).first().click();
    await page.locator('article').filter({has:page.getByRole('heading',{name:'Team',exact:true})}).screenshot({path:path.join(project,'static-team-yearly-mobile.png')});
    outage=true;
    const deniedProjection=page.waitForResponse(r=>r.url().endsWith('/api/public/channel-availability') && r.status()===503);
    await page.reload(); await deniedProjection;
    await page.getByRole('status').filter({hasText:'暂时无法核实开售状态'}).waitFor();
    assert.equal(await buy.count(),0);
    outage=false; await page.reload(); await buy.waitFor();
    await merchant('disable'); await paused.waitFor();
    assert.equal(await buy.count(),0);
    assert.equal((await request('/billing/subscribe',owner,{billing:'TEAM',period:'YEARLY'})).status,400);
    assert.ok(publicRequests>=5);
    console.log('Static release opened, closed and recovered using the same HTML.');
    // Check the real HTTPS proxy through Chromium, which trusts only this local test certificate in this context.
    await page.goto(new URL(href,site).href,{waitUntil:'domcontentloaded'});
    await page.waitForURL(u=>u.pathname.startsWith('/auth'));
    console.log('Guest reached login.');
    assert.equal(new URL(page.url()).searchParams.get('returnUrl'),new URL(href,site).href);
    await ctx.addCookies([{name:'auth',value:ownerCookie.slice(5),url:site.origin,httpOnly:true,secure:true},
      {name:'showorg',value:org,url:site.origin,secure:true}]);
    const writes=[];
    page.on('request',r=>{if(r.method()==='POST' && /\/api\/billing\/(subscribe|embedded|sync)(?:\?|$)/.test(r.url())) writes.push(r.url());});
    const ref='fixture_entitlement';
    const url=new URL('/launches?check='+ref+'&trialStart=true',site).href;
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.getByRole('heading',{name:'订阅确认'}).waitFor({timeout:120_000});
    await page.getByText('暂未收到订阅确认。若已付款，请勿重复支付。').waitFor({timeout:38_000});
    assert.equal(await sub(),null);
    console.log('Payment return reached its pending deadline.');
    const statusText=page.getByRole('status').filter({hasText:'暂未收到订阅确认'});
    assert.ok(await statusText.evaluate(el=>{
      const lum=css=>{
        const [r,g,b]=css.match(/[\d.]+/g).slice(0,3).map(x=>Number(x)/255)
          .map(x=>x<=0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4);
        return 0.2126*r+0.7152*g+0.0722*b;
      };
      const fg=lum(getComputedStyle(el).color);
      const bg=lum(getComputedStyle(document.body).backgroundColor);
      const r=el.getBoundingClientRect();
      return r.top>=0 && r.bottom<=innerHeight && (Math.max(fg,bg)+0.05)/(Math.min(fg,bg)+0.05)>=4.5;
    }),'waiting guidance must be readable in the mobile viewport');
    await page.screenshot({path:path.join(project,'checkout-return-pending-mobile.png')});
    await page.getByRole('link',{name:'查看账单记录'}).click();
    await page.getByRole('heading',{name:'账单记录'}).waitFor({timeout:120_000});
    await page.getByText('$4.50',{exact:true}).first().waitFor();
    console.log('Stopped merchant returned the small invoice.');
    await page.goto(new URL('/billing?cancel=true&plan=TEAM&period=YEARLY',site).href,{waitUntil:'domcontentloaded'});
    await page.getByRole('heading',{name:'已退出结账'}).waitFor();
    assert.equal(await page.getByRole('link',{name:'查看订阅方案'}).getAttribute('href'),'/pricing?period=YEARLY');
    await page.route('**/api/billing/check/*',route=>route.abort('internetdisconnected'));
    await page.goto(url,{waitUntil:'domcontentloaded'}); await page.getByRole('status').filter({hasText:'暂时无法查询'}).waitFor();
    await page.unroute('**/api/billing/check/*');
    await scenario('canceled');
    await page.getByRole('button',{name:'重新查询'}).click();
    await page.getByRole('status').filter({hasText:'这次结账未激活订阅'}).waitFor();
    await scenario('active'); await page.reload({waitUntil:'domcontentloaded'});
    await page.getByRole('status').filter({hasText:'正在查询本工作区'}).waitFor();
    assert.equal(await sub(),null,'return and refresh never grant entitlement');
    assert.equal((await request('/billing/sync',owner,{provider:'stripe'})).status,201,'separate authorized sync delivers entitlement');
    const other=(await login('fixture-b-admin'))+'; showorg=fixture-org-b';
    for(const [cookie,status] of [[owner,2],[other,0]]) {
      const result=await request('/billing/check/'+ref,cookie);
      assert.equal(result.status,200);assert.match(result.headers.get('cache-control'),/private.*no-store/);
      assert.equal((await result.json()).status,status);
    }
    await page.waitForFunction(()=>sessionStorage.getItem('billing-confirmed/fixture-org-a/fixture_entitlement')==='1',{},{timeout:35_000});
    await page.reload({waitUntil:'domcontentloaded'}); await page.getByRole('button',{name:'Open menu',exact:true}).waitFor();
    assert.deepEqual(writes,[],'return, cancel and history never create checkout or run sync');
    await ctx.close();
    console.log('Packaged static HTML, yearly hydration, live pause, API outage, guest intent, pending deadline, invoice, cancel, disconnected retry, confirmed return and cross-tenant check verified.');
  } finally {
    try {
      await scenario('canceled');
      if (await sub()) assert.equal((await request('/billing/sync',owner,{provider:'stripe'})).status,201);
      await scenario('empty');
      const state=await (await request(config,admin)).json();
      if(state.effective.action!=='disable') await merchant('disable');
      for(const row of memberships) await db.userOrganization.update({where:{id:row.id},data:{disabled:row.disabled,role:row.role}});
    } finally {server.closeAllConnections();server.close();await browser.close();}
  }
}
run().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>db.$disconnect());
