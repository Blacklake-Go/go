// Run with the isolated Redis and a compiled backend. All Stripe HTTP stays on loopback.
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { once } = require('node:events');
const Stripe = require('stripe');
const redis = new URL(process.env.SUPDANCE_TEST_REDIS_URL);
assert.equal(redis.hostname, '127.0.0.1');
assert.equal(process.env.REDIS_URL, redis.href);
Object.assign(process.env, {
  SUPDANCE_SAAS_MODE: 'true', SUPDANCE_CONFIG_ENVIRONMENT: 'test', SUPDANCE_CONFIG_SETUP: 'false',
  SUPDANCE_MANAGED_PROVIDERS: 'youtube', STRIPE_ACCOUNT_ID: 'acct_fixture', STRIPE_SECRET_KEY: 'sk_test_fixture',
  STRIPE_PUBLISHABLE_KEY: 'pk_test_fixture', FRONTEND_URL: 'https://localhost:25427',
  SUPDANCE_YOUTUBE_POLICY_VERSION: 'fixture-v1',
  SUPDANCE_TERMS_URL: 'https://localhost:25427/terms', SUPDANCE_PRIVACY_URL: 'https://localhost:25427/privacy',
});
const libs = path.resolve(process.env.SUPDANCE_TEST_BACKEND_BUILD, 'libraries');
const { StripeService } = require(path.join(libs, 'nestjs-libraries/src/services/stripe.service'));
const { checkStripeMerchant, inspectStripeCatalog } = require(path.join(libs, 'nestjs-libraries/src/services/payment/supdance-stripe-catalog'));
const { ioRedis } = require(path.join(libs, 'nestjs-libraries/src/redis/redis.service'));
const { setHostedChannelsReady } = require(path.join(libs, 'helpers/src/configuration/supdance-saas.configuration'));
const amounts = { STANDARD: [2900, 27800], TEAM: [3900, 37400], PRO: [4900, 47000], ULTIMATE: [9900, 95000] };
const expected = Object.entries(amounts).flatMap(([plan, amounts]) => amounts.map((amount, i) => {
  const key = plan.toLowerCase() + (i ? '_yearly' : '_monthly');
  return { id: 'price_' + key, active: true, livemode: false, lookup_key: key, currency: 'usd', type: 'recurring',
    product: { id: 'prod_' + plan, name: plan, active: true, livemode: false },
    recurring: { interval: i ? 'year' : 'month', interval_count: 1, usage_type: 'licensed' },
    unit_amount: amount, unit_amount_decimal: String(amount), billing_scheme: 'per_unit' };
}));
const calls = [];
let account = 'acct_fixture', prices = structuredClone(expected), subscriptions = [], hasMore = false;
let accountCapabilities = { charges_enabled: true, payouts_enabled: true };
let subscriptionPages;
let checkoutPages;
let expireStatus = 'expired';
let localSub = null;
const org = { id: 'fixture-price-catalog', paymentId: 'cus_fixture' };
const list = data => ({object:'list', has_more:false, data});
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const form = new URLSearchParams(Buffer.concat(chunks).toString());
  const route = req.method + ' ' + url.pathname;
  calls.push({route, form, query:url.searchParams});
  let result;
  switch (route) {
    case 'GET /v1/account': result = {id:account, ...accountCapabilities}; break;
    case 'GET /v1/prices':
      result = {...list(prices), has_more:hasMore};
      break;
    case 'GET /v1/subscriptions':
      result = subscriptionPages?.get(url.searchParams.get('starting_after')) || list(subscriptions);
      break;
    case 'GET /v1/subscriptions/sub_fixture': result = {id:'sub_fixture', latest_invoice:null}; break;
    case 'GET /v1/checkout/sessions':
      result = checkoutPages?.get(url.searchParams.get('starting_after')) || list([]);
      break;
    case 'GET /v1/promotion_codes': result = list([]); break;
    case 'POST /v1/checkout/sessions/cs_ours/expire':
      if (expireStatus === 'rejected') {
        res.writeHead(400, {'content-type':'application/json'});
        res.end(JSON.stringify({error:{type:'invalid_request_error',message:'The Checkout Session has completed'}}));
        return;
      }
      result = {id:'cs_ours',status:expireStatus};
      break;
    case 'POST /v1/checkout/sessions': result = { id:'cs_fixture', url:'https://example.invalid/checkout', client_secret:'fixture_reply' }; break;
    case 'POST /v1/billing_portal/sessions': result = {url:'https://example.invalid/portal'}; break;
    case 'POST /v1/customers/cus_fixture': result = {id:'cus_fixture'}; break;
    case 'POST /v1/invoices/create_preview': result = {amount_due:4000}; break;
    case 'POST /v1/subscriptions/sub_fixture': result = {id:'sub_fixture', cancel_at: 1760000000}; break;
    default: res.writeHead(400, {'content-type':'application/json'}); res.end(JSON.stringify({error:{message:'Unknown fixture request'}})); return;
  }
  res.writeHead(200, {'content-type':'application/json'});
  res.end(JSON.stringify(result));
});

async function run() {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const stripe = new Stripe('sk_test_fixture', { host:'127.0.0.1', port:server.address().port, protocol:'http', maxNetworkRetries:0 });
  let billingOwner = org;
  const service = new StripeService({
    getSubscription:async () => localSub,
    updateCancelAt: async (id, time) => assert.deepEqual([id, time], [org.id, 1760000000]),
  }, {getOrgById:async () => org, getHostedBillingOwner:async () => billingOwner},
    {getUserById:async () => ({email:'buyer@example.invalid'})});
  Object.defineProperty(service, 'stripe', {value:stripe});
  service.forOperation = async () => service;
  const inspect = () => service.inspectHostedPrices();
  const args = body => [undefined, org.id, 'fixture-buyer', body, false];
  const standard = {billing:'STANDARD', period:'MONTHLY'};
  const liveEnv = { ...process.env, SUPDANCE_CONFIG_ENVIRONMENT: 'live',
    STRIPE_SECRET_KEY: 'sk_live_fixture', STRIPE_PUBLISHABLE_KEY: 'pk_live_fixture' };
  for (const capability of ['charges_enabled', 'payouts_enabled']) {
    accountCapabilities[capability] = false;
    calls.length = 0;
    const unavailable = await inspectStripeCatalog(stripe, liveEnv);
    assert.equal(unavailable.status, 'merchant-disabled');
    assert.equal(unavailable.ready, false);
    assert.deepEqual(calls.map(call => call.route), ['GET /v1/account']);
    assert.equal((await checkStripeMerchant(stripe, liveEnv)).status, 'verified');
    accountCapabilities[capability] = true;
  }
  calls.length = 0;
  const all = await inspect();
  assert.equal(all.ready, true);
  const query = calls.find(c=>c.route==='GET /v1/prices').query;
  assert.deepEqual([...query].filter(([key])=>key.startsWith('lookup_keys')).map(([,key])=>key), expected.map(p=>p.lookup_key));
  assert.ok([...query.values()].includes('data.product'));
  assert.ok(calls.every(c=>c.route.startsWith('GET ')));
  assert.deepEqual(all.rows.map(row=>row.priceId), expected.map(p=>p.id));
  const packages = await service.getPackages();
  assert.deepEqual(packages.year.map(row=>row.price), [278,374,470,950]);
  const faults = [
    ['amount', p => { p.unit_amount_decimal = '2900.1'; }], ['amount', p => { p.unit_amount++; }],
    ['currency', p => { p.currency = 'eur'; }], ['environment', p => { p.livemode = true; }],
    ['interval', p => { p.recurring.interval_count = 2; }], ['interval', p => { p.recurring.usage_type = 'metered'; }],
    ['product', p => { p.product.name = 'OTHER'; }], ['product', p => { p.product.active = false; }],
    ['product', p => { p.product.id = 'prod_other'; }], ['missing', p => { p.lookup_key = 'retired'; }],
    ['amount', p => { p.transform_quantity = {divide_by:10,round:'up'}; }],
  ];
  for (const [code, change] of faults) {
    prices = structuredClone(expected);
    change(prices[0]);
    const bad = await inspect();
    assert.equal(bad.ready, false);
    assert.equal(bad.rows[0].status, code);
  }
  prices = [...structuredClone(expected), expected[0]];
  assert.equal((await inspect()).rows[0].status,'duplicate');
  hasMore = true;
  assert.equal((await inspect()).status,'ambiguous-catalog');
  hasMore = false;
  prices = structuredClone(expected);
  account = 'acct_other';
  assert.equal((await inspect()).status,'wrong-merchant');
  org.paymentId = null;
  setHostedChannelsReady(['youtube']);
  calls.length = 0;
  await assert.rejects(service.subscribe(...args(standard)), /prices are unavailable/);
  assert.deepEqual(calls.map(c=>c.route), ['GET /v1/account']);
  org.paymentId = 'cus_fixture';
  calls.length = 0;
  await assert.rejects(service.subscribe(...args(standard)), /merchant is unavailable/);
  await assert.rejects(service.portalLink(org.id), /merchant is unavailable/);
  await assert.rejects(service.getInvoices(org.id), /merchant is unavailable/);
  assert.deepEqual(calls.map(c=>c.route), Array(3).fill('GET /v1/account'));
  billingOwner = {id:'fixture-other-owner'};
  calls.length=0;
  await assert.rejects(service.getInvoices(org.id), /ownership changed/);
  await assert.rejects(service.subscribe(...args(standard)), /ownership changed/);
  await assert.rejects(service.setToCancel(org.id, true), /ownership changed/);
  await assert.rejects(service.finishTrial(org), /ownership changed/);
  assert.equal(calls.length,0);
  billingOwner=org;
  account = 'acct_fixture';
  process.env.SUPDANCE_CONFIG_ENVIRONMENT = 'live';
  calls.length = 0;
  assert.equal((await inspect()).status,'environment');
  assert.equal(calls.length,0);
  process.env.SUPDANCE_CONFIG_ENVIRONMENT = 'test';
  const team = {billing:'TEAM', period:'YEARLY'};
  const attribution = {datafast_visitor_id:'fixture-visitor',datafast_session_id:'fixture-session'};
  setHostedChannelsReady(['youtube']);
  await service.subscribe(...args(standard));
  await service.embedded(undefined, org.id, 'fixture-buyer',{...team,...attribution},true);
  assert.deepEqual(calls.filter(c=>c.route==='POST /v1/checkout/sessions').map(c=>c.form.get('line_items[0][price]')),
    ['price_standard_monthly','price_team_yearly']);
  assert.ok(calls.filter(c=>c.route==='POST /v1/checkout/sessions').every(c=>c.form.get('currency')==='usd'));
  for (const {form} of calls.filter(c=>c.route==='POST /v1/checkout/sessions')) {
    const embedded = form.get('ui_mode') === 'custom';
    const returned = new URL(form.get(embedded ? 'return_url' : 'success_url'));
    assert.equal(returned.pathname,'/launches');
    assert.equal(returned.searchParams.get('check'),form.get('subscription_data[metadata][uniqueId]'));
    assert.equal(returned.searchParams.has('trialStart'),embedded);
    assert.equal(form.get('metadata[supdance_go_workspace]'),org.id);
    if (embedded) {
      assert.equal(form.get('metadata[datafast_visitor_id]'),attribution.datafast_visitor_id);
      assert.equal(form.get('metadata[datafast_session_id]'),attribution.datafast_session_id);
    }
    if (!embedded) assert.equal(new URL(form.get('cancel_url')).search,'?cancel=true&plan=STANDARD&period=MONTHLY');
  }
  const ownedSession = {id:'cs_ours', customer:'cus_fixture', status:'open', mode:'subscription',
    metadata:{supdance_go_workspace:org.id}};
  const otherCheckout = {...ownedSession,id:'cs_external',metadata:{company:'another-product'},
    success_url:'https://other.example.invalid/thanks'};
  const invoiceCheckout = {...ownedSession,id:'cs_one_off',mode:'payment'};
  const legacyCheckout = {...ownedSession,id:'cs_legacy',metadata:{},
    success_url:process.env.FRONTEND_URL+'/launches?onboarding=true&check=existing-reference'};
  const queryWrites = () => calls.filter(({route}) => route.startsWith('POST /v1/checkout/sessions'))
    .map(({route}) => route);
  const checkout = [() => service.subscribe(...args(team)), () => service.embedded(...args(team))];
  for (const start of checkout) {
    checkoutPages = new Map([
      [null,{...list([invoiceCheckout,otherCheckout]),has_more:true}],
      [otherCheckout.id,list([ownedSession])],
    ]);
    calls.length = 0;
    await start();
    assert.deepEqual(queryWrites(),['POST /v1/checkout/sessions/cs_ours/expire','POST /v1/checkout/sessions']);
    for (const unsafe of [
      legacyCheckout,
      {...ownedSession,id:'cs_other_workspace',metadata:{supdance_go_workspace:'wrong-workspace'}},
      {...ownedSession,id:'cs_other_customer',customer:'cus_elsewhere'},
      {...ownedSession,id:'cs_already_complete',status:'complete'},
    ]) {
      checkoutPages = new Map([[null,list([ownedSession,unsafe])]]);
      calls.length = 0;
      await assert.rejects(start(), error=>error.getStatus()===409 &&
        (unsafe!==legacyCheckout || error.getResponse().code==='LEGACY_CHECKOUT_OPEN'));
      assert.deepEqual(queryWrites(),[],'The entire page is checked before any session is changed');
    }
    checkoutPages = new Map([[null,list([ownedSession])]]);
    for (const [status, message] of [
      ['complete', /expiration could not be confirmed/],
      ['rejected', /The Checkout Session has completed/],
    ]) {
      expireStatus = status;
      calls.length = 0;
      await assert.rejects(start(), message);
      assert.deepEqual(queryWrites(),['POST /v1/checkout/sessions/cs_ours/expire']);
    }
    expireStatus = 'expired';
  }
  checkoutPages = undefined;
  localSub = {subscriptionTier:'STANDARD', provider:'stripe', isLifetime:false, identifier:'tracked-fixture'};
  const managed = {
    id:'sub_fixture', customer:'cus_fixture', status:'active',
    metadata:{service:'gitroom', uniqueId:localSub.identifier},
    items:{data:[{id:'si_fixture', current_period_end:1760000000}], has_more:false},
  };
  const otherProduct = {
    ...managed, id:'sub_unrelated', metadata:{service:'other', uniqueId:localSub.identifier},
    items:{data:[{id:'si_unrelated', current_period_end:1780000000}], has_more:false},
  };
  subscriptionPages = new Map([
    [null, {...list([otherProduct]), has_more:true}],
    [otherProduct.id, list([managed])],
  ]);
  assert.equal((await service.prorate(org.id, team)).price,40);
  assert.equal(calls.find(c=>c.route==='POST /v1/invoices/create_preview').form.get('subscription_details[items][0][price]'),'price_team_yearly');
  assert.equal(calls.find(c=>c.route==='POST /v1/invoices/create_preview').form.get('subscription'),managed.id);
  await service.subscribe(...args(team));
  assert.equal(calls.find(c=>c.route==='POST /v1/subscriptions/sub_fixture').form.get('items[0][price]'),'price_team_yearly');
  assert.deepEqual(await service.getRenewalDate(org.id), {renewsAt:1760000000, trialing:false});
  calls.length = 0;
  assert.equal((await service.setToCancel(org.id, true)).cancel_at.getTime(),1760000000000);
  assert.equal(calls.find(c=>c.route==='POST /v1/subscriptions/sub_fixture').form.get('cancel_at_period_end'),'true');
  subscriptionPages.set(otherProduct.id, list([{...managed, status:'trialing'}]));
  calls.length = 0;
  await service.finishTrial(org);
  assert.equal(calls.find(c=>c.route==='POST /v1/subscriptions/sub_fixture').form.get('trial_end'),'now');

  for (const conflicting of [
    [],
    [{...managed, customer:'cus_other'}],
    [{...managed, metadata:{service:'gitroom', uniqueId:'other-checkout'}}],
    [managed, {...managed, id:'sub_second'}],
  ]) {
    subscriptionPages.set(otherProduct.id, list(conflicting));
    calls.length = 0;
    await assert.rejects(service.prorate(org.id, team), /preview is unavailable/);
    await assert.rejects(service.setToCancel(org.id, true), /No active subscription/);
    await assert.rejects(service.finishTrial(org), /Subscription is unavailable/);
    assert.equal((await service.subscribe(...args(team))).portal,'https://example.invalid/portal');
    assert.deepEqual(await service.getRenewalDate(org.id), {renewsAt:null, trialing:false});
    assert.deepEqual(calls.filter(request => request.route.startsWith('POST')).map(request => request.route), [
      'POST /v1/billing_portal/sessions',
    ]);
  }
  subscriptionPages = undefined;
  subscriptions = [managed];
  localSub = null;
  process.env.SUPDANCE_CONFIG_SETUP = 'true';
  prices = [];
  calls.length = 0;
  const old = await service.subscribe(...args(team));
  assert.equal(old.portal,'https://example.invalid/portal');
  assert.ok(!calls.some(c=>c.route.includes('/prices') || c.route.includes('/checkout')));
  Object.assign(process.env, {
    SUPDANCE_CONFIG_SETUP:'false', STRIPE_SIGNING_KEY:'whsec_fixture', JWT_SECRET:'x'.repeat(48),
    DATABASE_URL:'postgresql://fixture@127.0.0.1/unused', NEXT_PUBLIC_BACKEND_URL:'https://localhost:25427/api',
    SUPDANCE_SOURCE_URL:'https://example.invalid/fixture', SUPDANCE_SUPPORT_EMAIL:'support@example.invalid',
    EMAIL_PROVIDER:'resend', EMAIL_FROM_ADDRESS:'sender@example.invalid', EMAIL_FROM_NAME:'Fixture',
    RESEND_API_KEY:'fixture', ENCRYPTION_PROVIDER:'local', ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64'),
  });
  const { RootController } = require(path.resolve(libs, '../apps/backend/src/api/routes/root.controller'));
  setHostedChannelsReady(['youtube']);
  const closed = await new RootController(service).channelAvailability();
  assert.equal(closed.acceptingCustomers, false);
  prices = structuredClone(expected);
  const restarted = new StripeService();
  Object.defineProperty(restarted, 'stripe', {value:stripe});
  restarted.forOperation = async () => restarted;
  const open = await new RootController(restarted).channelAvailability();
  assert.deepEqual(open, {environment:'test',channels:['youtube'],acceptingCustomers:true});
  console.log('Verified catalog pricing, checkout, subscription ownership, plan changes, trial, cancellation and public sale gate against loopback Stripe HTTP.');
}
run().catch(err=>{ console.error(err.message); process.exitCode=1; }).finally(async()=>{
  ioRedis.disconnect();
  if (server.listening) await new Promise(resolve=>server.close(resolve));
});
