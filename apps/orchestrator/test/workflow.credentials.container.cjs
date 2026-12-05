const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');

process.env.ENCRYPTION_PROVIDER = 'local';
process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
const root = '/app/apps/orchestrator/dist/';
const library = root + 'libraries/nestjs-libraries/src/';
const activities = root + 'apps/orchestrator/src/activities/';
const { EncryptionService, integrationEncryptedFields } = require(library + 'services/encryption.service');
const { PostActivity } = require(activities + 'post.activity');
const { IntegrationsActivity } = require(activities + 'integrations.activity');
const { PostsRepository } = require(library + 'database/prisma/posts/posts.repository');

const encryption = new EncryptionService();
const channel = {
  id: 'fixture-channel', internalId: 'fixture-owner', organizationId: 'fixture-org',
  providerIdentifier: 'youtube', token: 'fixture-access', refreshToken: 'fixture-refresh',
  tokenExpiration: new Date(Date.now() + 60000), inBetweenSteps: false, deletedAt: null,
};
const post = {
  id:'fixture-post', deletedAt:null, parentPostId:null, state:'QUEUE',
  settings:'{}', publishDate:new Date(), integration:channel,
  content:'fixture', image:'[]',
};
const uri = 'https://example.test/upload?session=fixture-private-session';
const inApp = {
  getIntegrationById: async () => channel,
  decryptTokens: async values => encryption.decryptFields(values,integrationEncryptedFields),
};
const storage = {
  getPostState: async () => ({ state: 'QUEUE' }),
  getPostById: async () => post,
  getPostsRecursively: async () => [post,{...post,id:'fixture-comment',parentPostId:post.id}],
  updateTags: async (_org,posts) => posts,
  updateMedia: async () => [],
};
const refresh = { refresh: async () => ({
  accessToken:'fixture-updated-access', refreshToken:'fixture-updated-refresh',
  id:'fixture-owner', name:'Fixture name', username:'',
}) };
const writerHandles = [];
const provider = {
  editor: 'normal',
  async postPending(_id, token) {
    writerHandles.push(['publish',token]);
    return [{id:post.id,postId:'receipt',status:'pending',pendingData:{uploadUri:uri,videoSize:10}}];
  },
  async checkPostStatus(token,data) {
    writerHandles.push(['status',token,data.uploadUri]);
    return {status:'ready',pendingData:{...data,uploadedBytes:5}};
  },
  async finalizePost(token,data) {
    writerHandles.push(['finalize',token,data.uploadUri]);
    return {status:'pending',pendingData:{...data,uploadedBytes:10}};
  },
  async comment(_owner,_post,_last,token) {
    writerHandles.push(['comment',token]);
    return [{status:'completed',postId:'fixture-comment-receipt'}];
  },
};
const manager = {getSocialIntegration:() => provider};
const temporal = {client:{getRawClient:()=>({workflow:{start:async()=>{}}})}};
const activity = new PostActivity(storage,{},manager,inApp,refresh,{},temporal,{},encryption);
const integrations = new IntegrationsActivity(inApp,refresh,encryption);

async function run() {
  const protectedPost = await activity.getPost(channel.organizationId,post.id);
  const listed = await activity.getPostsList(channel.organizationId,post.id);
  const protectedChannel = await activity.getIntegrationById(channel.organizationId,channel.id);
  const cronChannel = await integrations.getIntegrationsById(channel.id,channel.organizationId);
  for(const row of [protectedPost.integration, ...listed.map(x=>x.integration), protectedChannel, cronChannel]) {
    assert.match(row.token,/^enc:v1:/);
    assert.match(row.refreshToken,/^enc:v1:/);
    assert.equal(await encryption.decrypt(row.token),channel.token);
    assert.equal(await encryption.decrypt(row.refreshToken),channel.refreshToken);
  }
  assert.equal(channel.token,'fixture-access');
  assert.equal(channel.refreshToken,'fixture-refresh');

  const oldRefresh = await activity.refreshToken(channel);
  const newRefresh = await activity.refreshTokenWithCause(protectedChannel,'fixture');
  for (const value of [oldRefresh,newRefresh]) {
    assert.match(value.accessToken,/^enc:v1:/);
    assert.equal(await encryption.decrypt(value.accessToken),'fixture-updated-access');
    assert.equal(value.refreshToken,undefined);
  }

  const renewed = {...protectedChannel,token:newRefresh.accessToken};
  const [posted] = await activity.postSocialPending(renewed,[post]);
  assert.match(posted.pendingData.uploadUri,/^enc:v1:/);
  const status = await activity.checkPostStatus(renewed,posted.pendingData);
  assert.match(status.pendingData.uploadUri,/^enc:v1:/);
  assert.equal(status.pendingData.uploadedBytes,5);
  const finalized = await activity.finalizePost(renewed,status.pendingData);
  assert.match(finalized.pendingData.uploadUri,/^enc:v1:/);
  assert.equal(finalized.pendingData.uploadedBytes,10);
  await activity.postComment('fixture-post',undefined,renewed,[post]);
  await activity.checkPostStatus(channel,{uploadUri:uri,videoSize:10});
  assert.deepEqual(writerHandles,[
    ['publish','fixture-updated-access'],
    ['status','fixture-updated-access',uri],
    ['finalize','fixture-updated-access',uri],
    ['comment','fixture-updated-access'],
    ['status','fixture-access',uri],
  ]);

  process.env.TEMPORAL_CREDENTIALS_READ_ONLY='true';
  assert.equal((await activity.getIntegrationById(channel.organizationId,channel.id)).token,channel.token);
  const oldWriter = await activity.checkPostStatus(renewed,status.pendingData);
  assert.equal(oldWriter.pendingData.uploadUri,uri);
  assert.equal(encryption.canEncrypt(),true,'database encryption stays on in reader mode');

  const written = {};
  const errors = Object.create(PostsRepository.prototype);
  errors._post={model:{post:{update:async({data})=>{
    written.post=data;
    return {...post,organizationId:channel.organizationId};
  }}}};
  errors._errors={model:{errors:{create:async({data})=>{written.error=data;}}}};
  await errors.changeState(post.id,'ERROR',
    {message:'publish failure',details:{access_token:'fixture-failure-token'}},
    JSON.stringify([{...post,pendingData:{uploadUri:uri,videoSize:10}}])
  );
  assert.deepEqual(JSON.parse(written.post.error),{message:'publish failure',details:{}});
  const sanitized = JSON.parse(written.error.body)[0];
  assert.equal(sanitized.integration.token,undefined);
  assert.equal(sanitized.integration.refreshToken,undefined);
  assert.equal(sanitized.pendingData.uploadUri,undefined);
  assert.equal(sanitized.pendingData.videoSize,10);
  console.log('Actual compiled activities passed encrypted tokens, legacy payloads, YouTube resume, reader rollback and diagnostic redaction');
}

run().catch(error=>{console.error(error);process.exitCode=1;});
