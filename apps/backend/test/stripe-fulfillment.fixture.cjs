// Invoked by the authenticated loopback merchant suite, after checkout and signer rotation.
const assert = require('node:assert/strict');
const path = require('node:path');
module.exports = async function fulfillment({ db, webhook, request, owner, member, otherAdmin, admin, key, apiKey, marker, workerLib }) {
  const target = new URL(process.env.DATABASE_URL);
  assert.deepEqual([target.hostname,target.port,target.pathname], ['127.0.0.1','25421','/supdance_saas_merchant_fixture']);
  const merchantEndpoint = 'http://127.0.0.1:' + Number(process.env.SUPDANCE_TEST_STRIPE_PORT);
  const scenario = async status => {
    const res = await fetch(merchantEndpoint + '/fixture/subscription', {method:'POST',
      headers:{authorization:'Bearer ' + apiKey}, body:new URLSearchParams({status})});
    assert.equal(res.status,200);
  };
  const orgId = 'fixture-org-a', otherOrg = 'fixture-org-b';
  const sub = organizationId => db.subscription.findUnique({ where:{organizationId} });
  assert.equal((await db.organization.findUniqueOrThrow({where:{id:orgId}})).paymentId,'cus_supdancefixture');
  assert.equal(await sub(orgId),null,'expected unsubscribed fixture at start');
  const otherBefore = await sub(otherOrg);
  const event = (suffix,type,created) => ({id:'evt_' + marker + '_' + suffix,type,created,
    data:{object:{id:type.startsWith('invoice.') ? 'in_fixture' : 'sub_supdancefixture',customer:'cus_supdancefixture'}}});
  const receipt = e => db.paymentWebhookReceipt.findUniqueOrThrow({where:{environment_merchantId_provider_eventId:{
    environment:'test',provider:'stripe',merchantId:'acct_supdancefixture',eventId:e.id}}});
  const now = Math.floor(Date.now()/1000);
  const grant = event('grant','invoice.paid',now);
  await scenario('offline');
  await webhook('/stripe',key,503,grant);
  const failed = await receipt(grant);
  assert.deepEqual([failed.status,failed.attempts,failed.failureCode],['failed',1,'reconciliation_failed']);
  assert.equal(await sub(orgId),null);
  await scenario('trialing');
  // Simulate the due time without sleeping and run the same scan used by the orchestrator.
  await db.paymentWebhookReceipt.update({where:{id:failed.id},data:{nextAttemptAt:new Date(0)}});
  const { StripeWebhookRetryService } = require(path.join(process.env.SUPDANCE_TEST_WORKER_BUILD,
    'apps/orchestrator/src/stripe-webhook-retry.service'));
  const { NestFactory } = require('@nestjs/core');
  const { DatabaseModule } = require(path.join(workerLib,'database/prisma/database.module'));
  const { Module } = require('@nestjs/common');
  const { getTemporalModule } = require(path.join(workerLib,'temporal/temporal.module'));
  const { VideoModule } = require(path.join(workerLib,'videos/video.module'));
  class FixtureModule {}
  Module({imports:[getTemporalModule(false), DatabaseModule, VideoModule],providers:[StripeWebhookRetryService]})(FixtureModule);
  const worker = await NestFactory.createApplicationContext(FixtureModule,{logger:false,abortOnError:false});
  const memberships = await db.userOrganization.findMany({where:{organizationId:orgId}});
  await db.userOrganization.update({where:{userId_organizationId:{userId:'fixture-a-admin',organizationId:orgId}},
    data:{role:'SUPERADMIN'}});
  try {
    const timeout = Date.now() + 45_000;
    while ((await receipt(grant)).status !== 'done' && Date.now() < timeout) {
      await new Promise(resolve=>setTimeout(resolve,250));
    }
    assert.equal((await receipt(grant)).status,'done','scheduled worker retry before timeout');
    assert.equal((await request('/billing/sync',member,{provider:'stripe'})).status,402);
    const otherSync = await request('/billing/sync',otherAdmin,{provider:'stripe'});
    assert.equal(otherSync.status,201);
    assert.deepEqual(await otherSync.json(),{active:false});
    const ownerSync = await request('/billing/sync',owner,{provider:'stripe'});
    assert.equal(ownerSync.status,201);
    assert.deepEqual(await ownerSync.json(),{active:true});
    const done = await receipt(grant);
    assert.deepEqual([done.status,done.attempts,done.organizationId,done.subscriptionId,done.failureCode],
      ['done',2,orgId,'sub_supdancefixture',null]);
    assert.deepEqual([(await sub(orgId)).subscriptionTier,(await sub(orgId)).period],['TEAM','YEARLY']);
    assert.equal((await db.organization.findUniqueOrThrow({where:{id:orgId}})).isTrailing,true);
    await Promise.all(['/stripe','/payment/stripe'].map(route=>webhook(route,key,201,grant)));
    assert.equal((await receipt(grant)).attempts,2);
    const action = {name:'fixture-' + marker,url:'https://1.1.1.1/fixture',integrations:[]};
    const write = await request('/webhooks',owner,action);
    assert.equal(write.status,201,'paid webhook creation');
    const {id} = await write.json();
    assert.equal((await db.webhooks.findUniqueOrThrow({where:{id}})).organizationId,orgId);
    await scenario('past_due');
    await webhook('/payment/stripe',key,201,event('fail','invoice.payment_failed',now+1));
    assert.equal(await sub(orgId),null);
    const denied = await request('/webhooks',owner,action);
    assert.equal(denied.status,402,'unpaid business write');
    await scenario('active');
    await webhook('/stripe',key,201,event('recover','invoice.payment_succeeded',now+2));
    const recovered = await sub(orgId);
    assert.equal(recovered.identifier,'fixture_entitlement');
    assert.equal(recovered.createdAt.getTime(),1770000000*1000);
    await webhook('/payment/stripe',key,201,event('late','customer.subscription.deleted',now-86400));
    assert.equal((await sub(orgId)).id,recovered.id,'stale notification uses current merchant snapshot');
    await Promise.all(['/stripe','/payment/stripe'].map(route => webhook(route,key,201,event('refund','charge.refunded',now+3))));
    assert.equal((await receipt(event('refund','charge.refunded',now+3))).attempts,1);
    assert.equal((await sub(orgId)).id,recovered.id,'refund alone preserves active merchant subscription');
    await scenario('canceled');
    for (const [suffix,protectedFields] of [['lifetime',{isLifetime:true}],['mobile',{provider:'revenuecat'}]]) {
      await db.subscription.update({where:{id:recovered.id},data:protectedFields});
      try {
        await webhook('/stripe',key,201,event(suffix,'customer.subscription.deleted',now+3));
        const protectedPlan = await sub(orgId);
        for (const [field,value] of Object.entries(protectedFields)) assert.equal(protectedPlan[field],value);
      } finally {
        await db.subscription.update({where:{id:recovered.id},data:{isLifetime:false,provider:'stripe'}});
      }
    }
    await webhook('/stripe',key,201,event('end','customer.subscription.deleted',now+3));
    assert.equal(await sub(orgId),null);
    assert.deepEqual(await sub(otherOrg),otherBefore);
    assert.equal(await db.webhooks.count({where:{organizationId:otherOrg,name:action.name}}),0);
    await db.webhooks.deleteMany({where:{id,organizationId:orgId,name:action.name}});
    const reviews = '/admin/payments/stripe/reviews';
    const scope = {environment:'test',merchantId:'acct_supdancefixture',organizationId:orgId};
    const dueNow = () => db.billingReview.updateMany({where:scope,data:{nextCheckAt:new Date(0)}});
    await scenario('active');
    const signedCount = await db.paymentWebhookReceipt.count();
    const changedAt = Date.now();
    await dueNow();
    const deadline = Date.now()+55_000;
    let difference;
    while (Date.now()<deadline) {
      const read = await request(reviews,admin);
      assert.equal(read.status,200,'platform operator can read discrepancies');
      const report = await read.json();
      difference = report.rows.find(r=>r.organizationId===orgId && r.status==='missing_entitlement' && Date.parse(r.checkedAt)>=changedAt);
      if (difference) break;
      await new Promise(resolve=>setTimeout(resolve,500));
    }
    assert.ok(difference,'scheduled scan detects entitlement with no webhook');
    assert.equal(difference.merchantPlan,'TEAM/YEARLY');
    assert.equal(await sub(orgId),null,'scan is read-only');
    assert.equal(await db.paymentWebhookReceipt.count(),signedCount);
    for (const variant of [{environment:'live',merchantId:scope.merchantId},{environment:'test',merchantId:'acct_otherfixture'}]) {
      const foreign = await db.billingReview.create({data:{...variant,organizationId:'fixture-scope-'+marker,
        customerId:'cus_otherfixture',status:'missing_entitlement'}});
      try {
        assert.ok(!(await (await request(reviews,admin)).json()).rows.some(r=>r.id===foreign.id));
        assert.equal((await request(reviews+'/'+foreign.id+'/sync',admin,{revision:0})).status,404);
        assert.equal(await db.billingReviewAction.count({where:{reviewId:foreign.id}}),0);
      } finally {await db.billingReview.delete({where:{id:foreign.id}});}
    }
    const route = reviews+'/'+difference.id+'/sync';
    const body = {revision:difference.revision};
    for (const denied of [owner,otherAdmin,member,admin+'; impersonate=fixture-b-member']) {
      assert.equal((await request(reviews,denied)).status,403);
      assert.equal((await request(route,denied,body)).status,403);
    }
    assert.equal((await request(route,admin,body,'https://other.invalid')).status,403);
    assert.equal((await request(route,admin,{...body,organizationId:otherOrg})).status,400);
    const repair = await Promise.all([request(route,admin,body),request(route,admin,body)]);
    assert.deepEqual(repair.map(r=>r.status).sort(),[201,409]);
    assert.equal((await sub(orgId)).subscriptionTier,'TEAM');
    const verified = await db.billingReview.findUniqueOrThrow({where:{id:difference.id}});
    assert.equal(verified.revision,difference.revision+2,'claim and observed result have separate revisions');
    assert.equal((await request(route,admin,{revision:verified.revision-1})).status,409);
    assert.equal(await db.paymentWebhookReceipt.count(),signedCount);
    const report = await (await request(reviews,admin)).json();
    assert.ok(!report.rows.some(r=>r.id===difference.id));
    const audit = report.actions.find(a=>a.review.organizationId===orgId && a.result==='verified');
    assert.equal(audit.actorId,'fixture-a-platform');
    await scenario('canceled');
    await dueNow();
    const { StripeBillingReviewService } = require(path.join(workerLib,'services/payment/stripe-billing-review.service'));
    const inspector = worker.get(StripeBillingReviewService);
    await inspector.scanDue();
    const extra = (await (await request(reviews,admin)).json()).rows.find(r=>r.id===difference.id);
    assert.equal(extra.status,'extra_entitlement');
    await scenario('offline');
    assert.equal((await request(route,admin,{revision:extra.revision})).status,409);
    assert.equal((await sub(orgId)).subscriptionTier,'TEAM');
    assert.equal((await db.billingReviewAction.findFirstOrThrow({where:{reviewId:extra.id},orderBy:{revision:'desc'}})).result,'unconfirmed');
    await scenario('canceled');
    await dueNow();
    await inspector.scanDue();
    const pending = await db.billingReview.findUniqueOrThrow({where:{id:extra.id}});
    assert.equal((await request(route,admin,{revision:pending.revision})).status,201);
    assert.equal(await sub(orgId),null);
    assert.deepEqual(await sub(otherOrg),otherBefore);
    for (const [remoteStatus, issue] of [['duplicate','multiple_active'],['invalid-plan','invalid_plan']]) {
      await scenario(remoteStatus);
      await dueNow();
      await inspector.scanDue();
      const diagnostic = (await (await request(reviews,admin)).json()).rows.find(r=>r.id===extra.id);
      assert.equal(diagnostic.status,issue);
      assert.equal(diagnostic.canRepair,false);
      assert.equal((await request(route,admin,{revision:diagnostic.revision})).status,409);
      assert.equal(await sub(orgId),null);
    }
    await scenario('empty');
    await dueNow();
    await inspector.scanDue();
    const retired = await db.billingReview.create({data:{environment:scope.environment,merchantId:scope.merchantId,
      organizationId:'fixture-retired-'+marker,customerId:'cus_retiredfixture',status:'extra_entitlement'}});
    try {
      await inspector.scanDue();
      assert.equal((await db.billingReview.findUniqueOrThrow({where:{id:retired.id}})).status,'archived');
      assert.ok(!(await (await request(reviews,admin)).json()).rows.some(r=>r.id===retired.id));
    } finally { await db.billingReview.delete({where:{id:retired.id}}); }
    await require('./stripe-review-pagination.fixture.cjs')({db,inspector,request,admin,marker});
    console.log('Missing webhook: scheduled detection, scoped admin listing, concurrent repair, unavailable merchant, verified audit and cancellation recovery passed.');
    console.log('Signed lifecycle: durable failure, worker retry, duplicate, trial grant, paid write, delinquency denial, recovery, late notification, termination and tenant B verified.');
  } finally {
    await worker.close();
    await scenario('empty');
    for (const row of memberships) {
      await db.userOrganization.update({where:{userId_organizationId:{userId:row.userId,organizationId:orgId}},
        data:{role:row.role,disabled:row.disabled}});
    }
  }
};
