// Start as a standalone fixture, then preload this file into the dedicated merchant API process.
const assert = require('node:assert/strict');
const http = require('node:http');
const Stripe = require('stripe');
const db = new URL(process.env.DATABASE_URL);
assert.equal(db.hostname, '127.0.0.1');
assert.equal(db.pathname, '/supdance_saas_merchant_fixture');
assert.equal(process.env.SUPDANCE_CONFIG_ENVIRONMENT, 'test');
const port = Number(process.env.SUPDANCE_TEST_STRIPE_PORT);
assert.ok(Number.isInteger(port) && port > 1024 && port <= 65535);

if (require.main !== module) {
  class LoopbackStripe extends Stripe {
    constructor(key, options) {
      assert.ok(key === 'sk_nothing' || /^sk_test_supdancefixture[A-Za-z0-9]+$/.test(key), 'Synthetic fixture keys only');
      super(key, { ...options, host:'127.0.0.1', protocol:'http', port, maxNetworkRetries:0 });
    }
  }
  require.cache[require.resolve('stripe')].exports = LoopbackStripe;
} else {
  const amounts = { STANDARD:[2900,27800], TEAM:[3900,37400], PRO:[4900,47000], ULTIMATE:[9900,95000] };
  const prices = Object.entries(amounts).flatMap(([name, pair]) => pair.map((cents, i) => {
    const key = name.toLowerCase() + (i ? '_yearly' : '_monthly');
    return { id:'price_' + key, lookup_key:key, active:true, livemode:false, currency:'usd', type:'recurring',
      product:{id:'prod_' + name,name,active:true,livemode:false}, billing_scheme:'per_unit', unit_amount:cents,
      unit_amount_decimal:String(cents), recurring:{interval:i ? 'year' : 'month',interval_count:1,usage_type:'licensed'} };
  }));
  let subscriptionStatus = null;
  http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = new URLSearchParams(Buffer.concat(chunks).toString());
    const path = new URL(req.url,'http://127.0.0.1').pathname;
    if (!/^Bearer sk_test_supdancefixture[A-Za-z0-9]+$/.test(req.headers.authorization || '')) { res.writeHead(401); res.end(); return; }
    let value;
    switch (req.method + ' ' + path) {
      case 'GET /v1/account': value = {id:'acct_supdancefixture'}; break;
      case 'GET /v1/invoices': {
        const customer = new URL(req.url,'http://127.0.0.1').searchParams.get('customer');
        const created = 1770000000;
        value = {data:customer === 'cus_supdancefixture' ? [{id:'in_returnfixture',number:'RETURN-PRORATION',
          total:450,currency:'usd',status:'paid',created,period_end:created,lines:{data:[]}}] : [],has_more:false}; break;
      }
      case 'GET /v1/prices': value = {data:prices,has_more:false}; break;
      case 'GET /v1/customers/cus_supdancefixture': value = {id:'cus_supdancefixture',object:'customer'}; break;
      case 'POST /v1/customers': value = {id:'cus_supdancefixture'}; break;
      case 'POST /fixture/subscription':
        subscriptionStatus = body.get('status');
        assert.ok(['active','trialing','past_due','canceled','offline','empty','duplicate','invalid-plan'].includes(subscriptionStatus));
        value = {ok:true}; break;
      case 'GET /v1/subscriptions': {
        const customer = new URL(req.url,'http://127.0.0.1').searchParams.get('customer');
        if (subscriptionStatus === 'offline') {res.writeHead(503);res.end();return;}
        const data = customer === 'cus_supdancefixture' && subscriptionStatus && subscriptionStatus !== 'empty' ? [{
          id:'sub_supdancefixture',customer,created:1770000000,status:['duplicate','invalid-plan'].includes(subscriptionStatus) ? 'active' : subscriptionStatus,cancel_at:null,
          metadata:{service:'gitroom',billing:'TEAM',period:'YEARLY',uniqueId:'fixture_entitlement'},
        }] : [];
        if (data.length && subscriptionStatus === 'duplicate') data.push({...data[0],id:'sub_fixtureduplicate'});
        if (data.length && subscriptionStatus === 'invalid-plan') data[0].metadata.billing = 'UNKNOWN';
        value = {data,has_more:false}; break;
      }
      case 'GET /v1/checkout/sessions': value = {data:[],has_more:false}; break;
      case 'POST /v1/checkout/sessions':
        value = {id:'cs_fixture',url:'https://example.invalid/' + body.get('line_items[0][price]')}; break;
      default: res.writeHead(400); res.end(); return;
    }
    res.writeHead(200, {'content-type':'application/json'});
    res.end(JSON.stringify(value));
  }).listen(port,'127.0.0.1',() => console.log('Synthetic merchant listening on loopback.'));
}
