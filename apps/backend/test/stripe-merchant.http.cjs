// Requires the seeded merchant fixture and an API preloaded with stripe-merchant.loopback.cjs.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const Stripe = require('stripe');
const path = require('node:path');
const dbUrl = new URL(process.env.DATABASE_URL);
const api = new URL(process.env.SUPDANCE_TEST_API);
const site = new URL(process.env.FRONTEND_URL);
assert.equal(dbUrl.hostname,'127.0.0.1');
assert.equal(dbUrl.pathname,'/supdance_saas_merchant_fixture');
assert.equal(api.hostname,'127.0.0.1');
assert.equal(site.hostname,'localhost');
assert.equal(process.env.SUPDANCE_CONFIG_ENVIRONMENT,'test');
const db = new PrismaClient();
let workerRedis;
const marker = randomBytes(16).toString('hex');
const values = { STRIPE_SECRET_KEY:'sk_test_supdancefixture' + marker, STRIPE_ACCOUNT_ID:'acct_supdancefixture',
  STRIPE_PUBLISHABLE_KEY:'pk_test_supdancefixture' + marker, STRIPE_SIGNING_KEY:'whsec_A' + marker };
const oldKey = values.STRIPE_SIGNING_KEY, newKey = 'whsec_B' + marker;
const secrets = [values.STRIPE_SECRET_KEY, oldKey, newKey];
const config = '/admin/payments/stripe/config';
const headers = {'content-type':'application/json'};
async function login(user) {
  const r = await fetch(new URL('/auth/login', api), {method:'POST',headers,
    body:JSON.stringify({provider:'LOCAL',email:user+'@example.invalid',password:process.env.SUPDANCE_FIXTURE_PASSWORD})});
  assert.ok(r.ok,'fixture login');
  return r.headers.getSetCookie().find(c=>c.startsWith('auth=')).split(';')[0];
}
async function run() {
  // The platform operator must still have a workspace after the customer cancels.
  const platformOrg = 'fixture-platform-workspace';
  await db.$transaction([
    db.organization.upsert({where:{id:platformOrg},create:{id:platformOrg,name:'Fixture platform operations'},update:{}}),
    db.userOrganization.upsert({where:{userId_organizationId:{userId:'fixture-a-platform',organizationId:platformOrg}},
      create:{userId:'fixture-a-platform',organizationId:platformOrg,role:'SUPERADMIN'},update:{}}),
  ]);
  const admin=(await login('fixture-a-platform'))+'; showorg='+platformOrg;
  const owner=await login('fixture-a-admin'), member=await login('fixture-b-member');
  const request=(route, cookie=admin, body, origin=site.origin)=>fetch(new URL(route, api),{
    method:body?'POST':'GET',headers:{...headers,cookie,origin},body:body && JSON.stringify(body)});
  const read=async route=>(await request(route)).json();
  const start=await read(config);
  let version=start.version;
  async function change(action,extra={},expected=201) {
    const r=await request(config+'/'+action,admin,{expectedVersion:version,...extra});
    assert.equal(r.status,expected,'revision '+action);
    const raw=await r.text();
    assert.ok(secrets.every(secret=>!raw.includes(secret)),'secret in revision response');
    if (expected===201) { assert.equal(JSON.parse(raw).version,++version); }
  }
  for (const other of [owner,member,admin+'; impersonate=fixture-b-member']) {
    assert.equal((await request(config,other)).status,403);
    assert.equal((await request(config+'/draft',other,{expectedVersion:version, values:{}})).status,403);
  }
  assert.equal((await request(config+'/draft',admin,{expectedVersion:version,values:{}},'https://other.invalid')).status,403);
  await change('draft',{values:{unknown:'x'}},400);
  await change('draft',{values:{...values,STRIPE_PUBLISHABLE_KEY:'pk_live_fixture'}});
  await change('validate',{},400);
  assert.equal((await read(config)).effective?.version,start.effective?.version);
  await change('draft',{values});
  const attempts=await Promise.all([0,1].map(()=>request(config+'/validate',admin,{expectedVersion:version})));
  assert.deepEqual(attempts.map(r=>r.status).sort(),[201,409]);
  version++;
  await change('activate');
  const first=version;
  const publicConfig=await read('/public/payment-config');
  assert.deepEqual(Object.keys(publicConfig).sort(),['environment','publishableKey']);
  assert.ok(publicConfig.environment==='test' && publicConfig.publishableKey===values.STRIPE_PUBLISHABLE_KEY);
  assert.equal((await read('/public/channel-availability')).acceptingCustomers,true);
  assert.equal((await read('/admin/payments/stripe/prices')).ready,true);

  const workerLib=path.join(process.env.SUPDANCE_TEST_WORKER_BUILD,'libraries/nestjs-libraries/src');
  workerRedis = require(path.join(workerLib, 'redis/redis.service')).ioRedis;
  const { EncryptionService }=require(path.join(workerLib,'services/encryption.service'));
  const { StripeMerchantConfigService }=require(path.join(workerLib,'services/payment/stripe-merchant-config.service'));
  const { StripeService }=require(path.join(workerLib,'services/stripe.service'));
  const merchant=new StripeMerchantConfigService(db,new EncryptionService());
  assert.equal((await merchant.current()).priceIds.length,8);
  const originalKey=process.env.ENCRYPTION_KEY;
  try {
    process.env.ENCRYPTION_KEY=Buffer.alloc(32,17).toString('base64');
    await assert.rejects(new StripeMerchantConfigService(db,new EncryptionService()).current(), /cannot be read/);
  } finally {process.env.ENCRYPTION_KEY=originalKey;}
  const originalReadOnly=process.env.ENCRYPTION_READ_ONLY;
  try {
    process.env.ENCRYPTION_READ_ONLY='true';
    await assert.rejects(merchant.change('draft','fixture-a-platform',{expectedVersion:version,values:{}}), /Encrypted writes are unavailable/);
  } finally {
    if (originalReadOnly === undefined) delete process.env.ENCRYPTION_READ_ONLY;
    else process.env.ENCRYPTION_READ_ONLY=originalReadOnly;
  }
  assert.equal((await read(config)).version,version);
  const runtime=new StripeService(null,null,null,null,null,merchant);
  const pinned=await runtime.forOperation();
  assert.equal(pinned.snapshot.version,first);
  assert.equal((await pinned.inspectHostedPrices()).ready,true);

  const checkout={billing:'TEAM',period:'YEARLY'};
  const paid=await request('/billing/subscribe',owner,checkout);
  assert.equal(paid.status,201,'checkout status');
  assert.equal((await paid.json()).url,'https://example.invalid/price_team_yearly');

  await change('draft',{values:{STRIPE_SIGNING_KEY:newKey}});
  await change('validate'); await change('activate');
  const current=await runtime.forOperation();
  assert.ok(current.snapshot.version===version && pinned.snapshot.version===first);
  const signed=(secret,overrides={},timestamp=Math.floor(Date.now()/1000))=>{
    const body=JSON.stringify({id:'evt_localfixture',object:'event',type:'fixture.noop',livemode:false,data:{object:{}},...overrides});
    return {body,signature:Stripe.webhooks.generateTestHeaderString({payload:body,secret,timestamp})};
  };
  async function webhook(route,key,status,overrides={},tamper=false) {
    const event=signed(key,overrides);
    const res=await fetch(new URL(route,api),{method:'POST',headers:{...headers,'stripe-signature':event.signature},body:event.body+(tamper?' ':'')});
    assert.equal(res.status,status,route+' signature status');
    assert.ok(secrets.every(secret=>!event.body.includes(secret)));
  }
  for (const route of ['/stripe','/payment/stripe']) {
    await webhook(route,oldKey,201); await webhook(route,newKey,201);
    await webhook(route,oldKey,400,{},true); await webhook(route,newKey,400,{livemode:true});
    await webhook(route,newKey,400,{account:'acct_other'});
  }
  const proxyEvent=signed(newKey);
  // The isolated HTTPS proxy uses a locally signed certificate.
  const https=require('node:https');
  const proxyStatus=await new Promise((resolve,reject)=>{
    const req=https.request(new URL('/api/stripe',site),{method:'POST',rejectUnauthorized:false,
      headers:{...headers,'stripe-signature':proxyEvent.signature}},res=>{res.resume();resolve(res.statusCode)});
    req.on('error',reject);req.end(proxyEvent.body);
  });
  assert.equal(proxyStatus,201,'proxy kept raw bytes');
  const now=Date.now;
  try {
    Date.now=()=>current.snapshot.previousSigner.until+1000;
    for (const [key,accepted] of [[oldKey,false],[newKey,true]]) {
      const e=signed(key);
      const verify=()=>current.validateWebhook(Buffer.from(e.body),{'stripe-signature':e.signature});
      if (accepted) assert.equal(verify().id,'evt_localfixture'); else assert.throws(verify,/Invalid payment/);
    }
  } finally { Date.now=now; }

  await require('./stripe-fulfillment.fixture.cjs')({ db, webhook, request, owner, member, admin, otherAdmin:await login('fixture-b-admin'), key:newKey,
    apiKey:values.STRIPE_SECRET_KEY, marker, workerLib });
  await change('disable');
  assert.equal((await read('/public/channel-availability')).acceptingCustomers,false);
  const paused=await request('/billing/subscribe',owner,checkout);
  assert.equal(paused.status,400,'paused new checkout');
  await webhook('/stripe',newKey,201);
  await change('draft',{values:{STRIPE_ACCOUNT_ID:'acct_other'}});
  await change('validate',{},409);
  await change('rollback',{sourceVersion:first,revokePreviousSigner:true});
  await webhook('/stripe',oldKey,201);
  await webhook('/stripe',newKey,400);
  const description=JSON.stringify(await read(config));
  assert.ok(secrets.every(k=>!description.includes(k)));
  const revisions=await db.channelConfigRevision.findMany({where:{environment:'test',channel:'payment:stripe'}});
  assert.ok(revisions.every(row=>secrets.every(k=>!JSON.stringify(row).includes(k))));
  assert.equal(await db.channelConfigRevision.count({where:{environment:'live',channel:'payment:stripe'}}),0);
  // Leave the isolated preview closed to new purchases.
  await change('disable');
  console.log('Merchant config: masked CAS revisions, eight prices, worker pinning, checkout, both webhook routes, HTTPS proxy, 24h signer expiry, stop and rollback verified.');
}
run().catch(err=>{console.error(err.message);process.exitCode=1;}).finally(async()=>{
  await db.$disconnect();
  workerRedis?.disconnect();
});
