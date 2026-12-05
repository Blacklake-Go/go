const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { resolve } = require('node:path');
const { PrismaClient } = require('@prisma/client');
const { google } = require('googleapis');

const dbUrl = new URL(process.env.DATABASE_URL);
assert.equal(dbUrl.hostname, '127.0.0.1');
assert.equal(dbUrl.pathname, '/supdance_youtube_disconnect_fixture');
process.env.ENCRYPTION_PROVIDER = 'local';
process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
process.env.SUPDANCE_SAAS_MODE = 'true';

const library = resolve(__dirname, '../dist/libraries/nestjs-libraries/src');
const { EncryptionService } = require(library + '/services/encryption.service');
const { IntegrationRepository } = require(library + '/database/prisma/integrations/integration.repository');
const { IntegrationService } = require(library + '/database/prisma/integrations/integration.service');
const { YoutubeProvider, YouTubeRefreshTokenUnusable } = require(library + '/integrations/social/youtube.provider');
const { RefreshIntegrationService } = require(library + '/integrations/refresh.integration.service');
const { PostsRepository } = require(library + '/database/prisma/posts/posts.repository');

const db = new PrismaClient();
const encryption = new EncryptionService();
const repository = new IntegrationRepository(
  { model: db }, { model: db }, null, null, null, null, encryption, { model: db }
);
const youtube = new YoutubeProvider();
const service = Object.create(IntegrationService.prototype);
service._integrationRepository = repository;
service._integrationManager = { getSocialIntegration: (name) => name === 'youtube' && youtube };
service._encryptionService = encryption;
service._refreshIntegrationService = new RefreshIntegrationService(service._integrationManager, service, {});

async function channel(id, organizationId, settings = {}) {
  return db.integration.create({
    data: {
      id, internalId: id, organizationId,
      providerIdentifier: 'youtube', rootInternalId: 'google-fixture',
      name: 'Provider name', profile: 'provider-profile', picture: 'https://example.invalid/avatar',
      token: await encryption.encrypt('access-fixture'),
      refreshToken: await encryption.encrypt('refresh-fixture'),
      scopes: '["scope-fixture"]',
      type: 'social',
      ...settings,
    },
  });
}

async function post(id, integrationId, settings = {}) {
  return db.post.create({
    data: {
      id, integrationId, organizationId: 'owner',
      group: 'shared-post-group', publishDate: new Date(),
      content: 'User-authored content',
      releaseId: 'provider-result', releaseURL: 'https://example.invalid/post',
      error: 'Provider response', ...settings,
    },
  });
}

async function run() {
  assert.equal(await db.organization.count(), 0);
  await db.organization.createMany({ data: [{ id: 'owner', name: 'Owner' }, { id: 'other', name: 'Other' }] });
  await channel('yt-first', 'owner');
  await channel('yt-sibling', 'owner');
  await channel('yt-other-tenant', 'other');
  await channel('tt-same-group', 'owner', { providerIdentifier: 'tiktok' });
  await channel('yt-missing-root', 'owner', { rootInternalId: null });
  await post('first-post', 'yt-first');
  await post('claimed-post', 'yt-sibling', { dispatchClaimedBy: 'fixture-running-worker' });
  await post('other-post', 'tt-same-group');
  await db.errors.create({
    data: { id: 'provider-error', organizationId: 'owner', postId: 'first-post', platform: 'youtube', message: 'Provider detail' },
  });
  await db.exisingPlugData.create({ data: { integrationId: 'yt-first', methodName: 'fixture', value: 'provider-data' } });

  const requests = [];
  let failed = true;
  global.fetch = async (url, options) => {
    assert.equal(url, 'https://oauth2.googleapis.com/revoke');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(options.body.get('token'), 'refresh-fixture');
    requests.push(url);
    if (failed) return Response.json({ error: 'unavailable' }, { status: 503 });
    return Response.json({ error: 'invalid_token' }, { status: 400 });
  };
  const legacyDeletePost = async () => assert.fail('The hosted YouTube route must handle its own posts');
  const disconnect = (id, org = 'owner') => service.deleteChannel(org, id, legacyDeletePost);
  const denied = (status, message) => (error) => {
    assert.equal(error.getStatus(), status);
    assert.match(error.message, message);
    return true;
  };

  await assert.rejects(disconnect('yt-first'), denied(409, /another workspace/));
  await assert.rejects(disconnect('yt-missing-root'), denied(409, /cannot be identified/));
  await db.integration.update({ where: { id: 'yt-other-tenant' }, data: { rootInternalId: 'other-fixture' } });
  await assert.rejects(disconnect('yt-first'), denied(409, /being published/));
  assert.equal(requests.length, 0);
  await db.post.update({ where: { id: 'claimed-post' }, data: { dispatchClaimedBy: null } });

  await assert.rejects(disconnect('yt-first'), denied(502, /could not confirm/));
  assert.equal((await repository.getIntegrationById('owner', 'yt-first')).refreshToken, 'refresh-fixture');
  assert.equal((await db.post.findUniqueOrThrow({ where: { id: 'first-post' } })).deletedAt, null);
  failed = false;
  const results = await Promise.all([disconnect('yt-first'), disconnect('yt-sibling')]);
  assert.deepEqual(results, [{ id: 'yt-first' }, { id: 'yt-sibling' }]);
  assert.equal(requests.length, 2, 'The successful grant was revoked only once despite retries and siblings');

  const detached = await db.integration.findMany({ where: { id: { in: ['yt-first', 'yt-sibling'] } } });
  assert.ok(detached.every((row) => row.deletedAt && row.disabled && !row.token && row.refreshToken === null &&
    row.rootInternalId === null && row.picture === null && row.profile === null && row.scopes === null));
  for (const id of ['first-post', 'claimed-post']) {
    const row = await db.post.findUniqueOrThrow({ where: { id } });
    assert.ok(row.deletedAt);
    assert.equal(row.releaseId, null);
    assert.equal(row.releaseURL, null);
    assert.equal(row.error, null);
    assert.equal(row.content, 'User-authored content');
  }
  const sibling = await db.post.findUniqueOrThrow({ where: { id: 'other-post' } });
  assert.equal(sibling.deletedAt, null);
  assert.equal(sibling.releaseId, 'provider-result');
  assert.equal((await repository.getIntegrationById('other', 'yt-other-tenant')).refreshToken, 'refresh-fixture');
  assert.equal(await db.errors.count(), 0);
  assert.equal(await db.exisingPlugData.count(), 0);

  await channel('audit-revoked', 'owner', { disabled: true, refreshNeeded: true });
  await channel('audit-session', 'owner', { refreshToken: await encryption.encrypt('session-fixture') });
  await channel('audit-outage', 'owner', { refreshToken: await encryption.encrypt('outage-fixture') });
  await channel('audit-unknown', 'owner', { refreshToken: await encryption.encrypt('unknown-fixture') });
  await channel('audit-blank', 'owner', { refreshToken: null });
  const claim = { revision: 'revision-fixture', runId: 'worker-fixture' };
  await post('audit-running', 'audit-revoked', {
    dispatchRevision: claim.revision,
    dispatchClaimedBy: claim.runId,
    dispatchDueAt: new Date(),
    dispatchStartedAt: new Date(),
  });
  const expired = { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' };
  const responses = new Map([
    ['refresh-fixture', { status: 400, data: expired }],
    ['session-fixture', { status: 400, data: { ...expired, error_subtype: 'invalid_rapt' } }],
    ['outage-fixture', { status: 503, data: expired }],
    ['unknown-fixture', { status: 400, data: { error: 'invalid_grant' } }],
  ]);
  const originalRefresh = google.auth.OAuth2.prototype.refreshAccessToken;
  google.auth.OAuth2.prototype.refreshAccessToken = async function () {
    const response = responses.get(this.credentials.refresh_token);
    if (!response) assert.fail('Only synthetic refresh tokens may reach the Google fixture');
    throw Object.assign(new Error('Synthetic Google response'), { response });
  };
  try {
    await assert.rejects(youtube.refreshToken('refresh-fixture'), YouTubeRefreshTokenUnusable);
    for (const token of ['session-fixture', 'outage-fixture', 'unknown-fixture']) {
      await assert.rejects(youtube.refreshToken(token), (error) => !(error instanceof YouTubeRefreshTokenUnusable));
    }
    const result = await service.auditHostedYouTubeAuthorizations('audit-blank');
    assert.equal(result.failed, 3, 'Transient and ambiguous failures are counted without stopping the batch');
    const purged = await db.integration.findUniqueOrThrow({ where: { id: 'audit-revoked' } });
    assert.ok(purged.deletedAt);
    assert.deepEqual([purged.refreshToken, purged.token, purged.picture, purged.profile], [null, '', null, null]);
    const archived = await db.post.findUniqueOrThrow({ where: { id: 'audit-running' } });
    assert.ok(archived.deletedAt);
    assert.deepEqual([
      archived.dispatchRevision, archived.dispatchDueAt, archived.dispatchStartedAt,
      archived.dispatchClaimedBy, archived.releaseId, archived.releaseURL,
    ], [null, null, null, null, null, null]);
    const postsRepository = new PostsRepository({ model: db });
    await assert.rejects(postsRepository.updateResolvedRelease('audit-running', 'owner', 'late-result', 'late-url'), { code: 'P2025' });
    assert.equal(await postsRepository.changeState('audit-running', 'ERROR', 'late', {}, claim), null);
    for (const id of ['audit-session', 'audit-outage', 'audit-unknown']) {
      const retained = await db.integration.findUniqueOrThrow({ where: { id } });
      assert.equal(retained.deletedAt, null);
      assert.equal(retained.refreshNeeded, false);
      assert.ok(retained.refreshToken);
    }
  } finally {
    google.auth.OAuth2.prototype.refreshAccessToken = originalRefresh;
  }

  const stale = await repository.readRefreshSnapshot(await repository.getIntegrationById('owner', 'audit-session'));
  const reconnected = await db.integration.update({
    where: { id: 'audit-session' },
    data: { refreshToken: await encryption.encrypt('reauthorized-fixture') },
  });
  assert.equal(await repository.purgeInvalidHostedYouTubeAuthorization(stale), false);
  assert.equal(
    (await db.integration.findUniqueOrThrow({ where: { id: 'audit-session' } })).refreshToken,
    reconnected.refreshToken,
    'A stale response cannot remove a completed reconnect'
  );

  const shared = await channel('account-delete-shared', 'other', { rootInternalId: 'account-delete-grant' });
  await channel('account-delete-youtube', 'owner', { rootInternalId: shared.rootInternalId });
  await post('account-delete-post', 'account-delete-youtube', { deletedAt: new Date() });
  await db.errors.create({
    data: {
      organizationId: 'owner', postId: 'account-delete-post',
      platform: 'youtube', message: 'Provider response',
    },
  });
  const requestCount = requests.length;
  await repository.deleteIntegrationsForAccount('owner');
  await repository.deleteIntegrationsForAccount('owner');
  const closed = await db.integration.findUniqueOrThrow({ where: { id: 'account-delete-youtube' } });
  assert.ok(closed.deletedAt);
  assert.equal(closed.token, '');
  assert.equal(closed.refreshToken, null);
  assert.equal(closed.rootInternalId, null);
  const archived = await db.post.findUniqueOrThrow({ where: { id: 'account-delete-post' } });
  assert.equal(archived.releaseId, null);
  assert.equal(archived.releaseURL, null);
  assert.equal(archived.error, null);
  assert.equal(archived.content, 'User-authored content');
  assert.equal(await db.errors.count({ where: { postId: archived.id } }), 0);
  assert.deepEqual(await db.integration.findUniqueOrThrow({ where: { id: shared.id } }), shared);
  assert.equal(requests.length, requestCount);
  console.log('YouTube disconnect, revocation, reauthorization, and workspace closure verified.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  require(library + '/redis/redis.service').ioRedis.disconnect?.();
  await db.$disconnect();
});
