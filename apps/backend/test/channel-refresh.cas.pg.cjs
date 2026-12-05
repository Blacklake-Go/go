const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const target = new URL(process.env.DATABASE_URL);
assert.equal(target.hostname, '127.0.0.1');
assert.match(target.pathname, /^\/postiz_idempotency_fixture(?:_[a-z0-9]+)?$/);
process.env.ENCRYPTION_PROVIDER = 'local';
process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');

const base = require('node:path').resolve(__dirname, '../dist/libraries/nestjs-libraries/src') + '/';
const { EncryptionService } = require(base + 'services/encryption.service');
const { IntegrationRepository } = require(base + 'database/prisma/integrations/integration.repository');
const { IntegrationService } = require(base + 'database/prisma/integrations/integration.service');
const { RefreshIntegrationService } = require(base + 'integrations/refresh.integration.service');
const db = new PrismaClient();
const orgA = 'fixture-refresh-org-a';
const orgB = 'fixture-refresh-org-b';
const older = new Date(Date.now() - 10 * 1000);
const future = new Date(Date.now() + 600 * 1000);
const encryption = new EncryptionService();
const repo = Object.create(IntegrationRepository.prototype);
repo._integration = { model: db };
repo._encryptionService = encryption;
const integrations = Object.create(IntegrationService.prototype);
integrations._integrationRepository = repo;
integrations._encryptionService = encryption;
const notices = [];
integrations.informAboutRefreshError = async (_org, channel) => notices.push(channel.id);

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function refreshVia(provider, operation, fields = {}) {
  const manager = { getSocialIntegration: () => ({
    identifier: provider,
    refreshToken: operation,
    ...fields,
  }) };
  return new RefreshIntegrationService(manager, integrations, {});
}

async function insert(id, opts = {}) {
  return db.integration.create({ data: {
    id,
    organizationId: orgA,
    providerIdentifier: 'youtube',
    internalId: id,
    rootInternalId: id,
    name: 'fixture',
    type: 'social',
    token: await encryption.encrypt('previous-access'),
    refreshToken: await encryption.encrypt('same-refresh'),
    tokenExpiration: older,
    ...opts,
  }});
}

async function replace(id, token = 'reauthorized-access', changes = {}) {
  return db.integration.update({ where: {id}, data: {
    token: await encryption.encrypt(token),
    refreshToken: await encryption.encrypt('same-refresh'),
    tokenExpiration: future,
    ...changes,
  }});
}

const load = id => repo.getIntegrationById(orgA,id);
const fresh = (token, id = 'fixture-google-login') =>
  ({accessToken:token,refreshToken:'same-refresh',expiresIn:900,id,name:'fixture',username:''});

async function run() {
  assert.equal(await db.organization.count(), 0);
  await db.organization.createMany({data:[{id:orgA,name:orgA},{id:orgB,name:orgB}]});

  const successId = 'reauth-before-success';
  await insert(successId);
  const initial = await load(successId);
  const begun = deferred(), slow = deferred();
  const inFlight = refreshVia('youtube', async () => {
    begun.resolve();
    return slow.promise;
  }).refresh({...initial,tokenExpiration:initial.tokenExpiration.toISOString()});
  await begun.promise;
  const reauth = await replace(successId);
  slow.resolve(fresh('stale-provider-result'));
  assert.equal((await inFlight).accessToken,'reauthorized-access');
  const afterReauth = await db.integration.findUnique({where:{id:successId}});
  assert.equal(afterReauth.token,reauth.token, 'existing new ciphertext is reused without a rewrite');
  assert.equal(afterReauth.refreshNeeded,false);

  const failureId = 'reauth-before-failure';
  await insert(failureId,{token:'legacy-clear-access'});
  const failed = deferred(), beganFailure=deferred();
  const failureOld=await load(failureId);
  const retry=refreshVia('youtube',async()=>{
    beganFailure.resolve();
    return failed.promise;
  }).refresh(failureOld);
  await beganFailure.promise;
  await replace(failureId);
  failed.reject(new Error('synthetic expired authorization'));
  assert.equal((await retry).accessToken,'reauthorized-access');
  await integrations.disconnectChannel(orgA,failureOld,'stale disconnected signal');
  assert.equal((await load(failureId)).refreshNeeded,false);
  assert.deepEqual(notices,[]);

  const raceId='parallel-refresh';
  await insert(raceId);
  const race=await load(raceId);
  const one=deferred(), two=deferred(), firstStarted=deferred(), both=deferred();
  let started=0;
  const refresh=refreshVia('youtube',() => {
    started++;
    if (started===1) firstStarted.resolve();
    if (started===2) both.resolve();
    return started===1 ? one.promise : two.promise;
  });
  const a=refresh.refresh(race);
  await firstStarted.promise;
  const b=refresh.refresh(race);
  await both.promise;
  one.resolve(fresh('winner'));
  assert.equal((await a).accessToken,'winner');
  const committed=await db.integration.findUnique({where:{id:raceId}});
  two.resolve(fresh('loser'));
  assert.equal((await b).accessToken,'winner');
  assert.equal((await db.integration.findUnique({where:{id:raceId}})).token,committed.token);

  const moved='removed-or-migrated';
  for (const change of [{deletedAt:new Date()}, {providerIdentifier:'facebook'}, {rootInternalId:'new-other-root'}]) {
    await insert(moved);
    const current=await load(moved);
    const ready=deferred(), result=deferred();
    const pending=refreshVia('youtube',async()=>{
      ready.resolve();
      return result.promise;
    }).refresh(current);
    await ready.promise;
    const updated=await replace(moved,'another-correct-token',change);
    result.resolve(fresh('incorrect-for-lineage'));
    assert.equal(await pending,false);
    assert.equal((await db.integration.findUnique({where:{id:moved}})).token,updated.token);
    await db.integration.delete({where:{id:moved}});
  }

  const selecting='page-selection';
  await insert(selecting,{inBetweenSteps:true});
  const selection=await load(selecting);
  assert.equal((await refreshVia('youtube',async()=>fresh('page-choice-token')).refresh(selection)).accessToken,'page-choice-token');
  assert.equal((await load(selecting)).inBetweenSteps,true);

  const tiktok='tiktok-owner';
  await insert(tiktok,{providerIdentifier:'tiktok'});
  const oldTiktok=await load(tiktok);
  const mixed=await refreshVia('tiktok',async()=>fresh('foreign-token','other-owner')).refresh(oldTiktok);
  assert.equal(mixed,false);
  assert.equal((await load(tiktok)).token,'previous-access');
  assert.equal((await load(tiktok)).refreshNeeded,true);
  assert.deepEqual(notices,[tiktok]);

  const root='fixture-shared-login', peer='fixture-shared-peer', stalePeer='fixture-other-old-peer', wrong='fixture-other-provider';
  await insert(root,{providerIdentifier:'linkedin'});
  await insert(peer,{providerIdentifier:'linkedin',rootInternalId:root,organizationId:orgB});
  await insert(stalePeer,{providerIdentifier:'linkedin',rootInternalId:root,organizationId:orgB});
  await insert(wrong,{providerIdentifier:'facebook',rootInternalId:root,organizationId:orgB});
  const oldShared=await load(root);
  const sharedStarted=deferred(), sharedResult=deferred();
  const shared=refreshVia('linkedin',async()=>{
    sharedStarted.resolve();
    return sharedResult.promise;
  },{oneTimeToken:true}).refresh(oldShared);
  await sharedStarted.promise;
  await replace(peer,'peer-reauth');
  sharedResult.resolve(fresh('shared-renewal','fixture-shared-login'));
  assert.equal((await shared).accessToken,'shared-renewal');
  assert.equal((await repo.getIntegrationById(orgB,peer)).token,'peer-reauth');
  assert.equal((await repo.getIntegrationById(orgB,stalePeer)).token,'shared-renewal');
  assert.equal((await repo.getIntegrationById(orgB,wrong)).token,'previous-access');

  console.log('Encrypted CAS, mixed legacy tokens, same-root reauthorization, concurrent refresh, stale disconnect, migration, page selection, TikTok identity and shared peers verified');
}
run().catch(error=>{console.error(error);process.exitCode=1}).finally(async () => {
  require(base + 'redis/redis.service').ioRedis.disconnect?.();
  await db.$disconnect();
});
