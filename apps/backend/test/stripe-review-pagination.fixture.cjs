// Called with the merchant HTTP suite's guarded database and platform session.
const assert = require('node:assert/strict');
module.exports = async function pagination({db, inspector, request, admin, marker}) {
  const target = new URL(process.env.DATABASE_URL);
  assert.deepEqual([target.hostname,target.port,target.pathname], ['127.0.0.1','25421','/supdance_saas_merchant_fixture']);
  const ids = Array.from({length:27},(_,i)=>'fixture-review-'+marker+'-'+i);
  const scope = {environment:'test',merchantId:'acct_supdancefixture',organizationId:{in:ids}};
  await db.$transaction([
    db.organization.createMany({data:ids.map(id=>({id,name:'Review pagination fixture'}))}),
    db.subscription.createMany({data:ids.map(organizationId=>({organizationId,provider:'stripe',
      subscriptionTier:'TEAM',period:'YEARLY',totalChannels:10}))}),
  ]);
  try {
    await Promise.all([inspector.scanDue(),inspector.scanDue()]);
    await inspector.scanDue();
    const rows = await db.billingReview.findMany({where:scope});
    assert.equal(rows.length,ids.length);
    assert.ok(rows.every(row=>row.status==='missing_customer' && row.revision===2),'exactly one claim and result per new organization');
    const listed = new Set();
    let after, pages=0;
    do {
      const res=await request('/admin/payments/stripe/reviews'+(after?'?after='+encodeURIComponent(after):''),admin);
      assert.equal(res.status,200);
      const report=await res.json();
      for(const row of report.rows.filter(r=>ids.includes(r.organizationId))){
        assert.equal(row.canRepair,false);
        assert.ok(!listed.has(row.id),'duplicate across pages');
        listed.add(row.id);
      }
      after=report.next;
      assert.ok(++pages<10,'cursor must advance');
    } while(after);
    assert.deepEqual(listed,new Set(rows.map(row=>row.id)));
    assert.ok(pages>=2);
    console.log('27 isolated organizations: concurrent scans, next batch, non-repairable missing customer and keyset pagination verified.');
  } finally {
    await db.$transaction([db.billingReview.deleteMany({where:scope}),
      db.subscription.deleteMany({where:{organizationId:{in:ids}}}),db.organization.deleteMany({where:{id:{in:ids}}})]);
  }
};
