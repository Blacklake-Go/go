const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { PrismaClient } = require('@prisma/client');

const dbUrl = new URL(process.env.DATABASE_URL);
assert.equal(dbUrl.hostname, '127.0.0.1');
assert.equal(dbUrl.pathname, '/supdance_youtube_consent_fixture');
assert.match(process.env.REDIS_URL, /^redis:\/\/127\.0\.0\.1:\d+$/);
Object.assign(process.env, {
  SUPDANCE_SAAS_MODE: 'true',
  SUPDANCE_YOUTUBE_POLICY_VERSION: 'fixture-v1',
  SUPDANCE_PRIVACY_URL: 'https://go.example.test/privacy',
  SUPDANCE_TERMS_URL: 'https://go.example.test/terms',
  FRONTEND_URL: 'https://go.example.test',
  YOUTUBE_CLIENT_ID: 'fixture-youtube-client',
  YOUTUBE_CLIENT_SECRET: 'fixture-youtube-secret',
});

const dist = resolve(__dirname, '../dist');
const library = dist + '/libraries/nestjs-libraries/src';
const routes = dist + '/apps/backend/src';
const { IntegrationService } = require(library + '/database/prisma/integrations/integration.service');
const { YoutubeProvider } = require(library + '/integrations/social/youtube.provider');
const { ioRedis } = require(library + '/redis/redis.service');
const { consumeOAuthState, registerOAuthState } = require(library + '/integrations/oauth.connection.state');
const { IntegrationsController } = require(routes + '/api/routes/integrations.controller');
const { NoAuthIntegrationsController } = require(routes + '/api/routes/no.auth.integrations.controller');
const { EnterpriseController } = require(routes + '/api/routes/enterprise.controller');
const { PublicIntegrationsController } = require(routes + '/public-api/routes/v1/public.integrations.controller');

const db = new PrismaClient();
const org = { id: 'fixture-org', createdAt: new Date() };
const googleUrl = 'https://accounts.google.com/o/oauth2/v2/auth';
let oauthRequests = 0;
let exchanged = 0;
const provider = {
  identifier: 'youtube',
  name: 'YouTube',
  generateAuthUrl: async () => ({
    url: googleUrl, state: 'state-' + ++oauthRequests, codeVerifier: 'fixture-verifier',
  }),
  authenticate: async () => {
    exchanged++;
    throw new Error('This fixture does not exchange real codes');
  },
};
const manager = {
  getAllowedSocialsIntegrations: () => ['youtube'],
  getLinkableSocialsIntegrations: () => ['youtube'],
  getMigrationTarget: () => undefined,
  getSocialIntegration: () => provider,
  isProviderConfigured: () => true,
  isHiddenProvider: () => false,
};
const service = Object.create(IntegrationService.prototype);
service._integrationManager = manager;
service._hostedChannelConsent = { model: db };
service.getIntegrationById = async (orgId, id) => {
  assert.equal(orgId, org.id);
  assert.equal(id, 'public-refresh');
  return { internalId: 'channel-internal' };
};
const dashboard = Object.assign(Object.create(IntegrationsController.prototype), {
  _integrationService: service, _integrationManager: manager,
});
const publicApi = Object.assign(Object.create(PublicIntegrationsController.prototype), {
  _integrationService: service, _integrationManager: manager,
});
const enterprise = Object.assign(Object.create(EnterpriseController.prototype), {
  _integrationService: service, _integrationManager: manager,
  _organizationService: { getOrgByApiKey: async () => org },
  verifyEnterpriseToken: () => ({
    apiKey: 'fixture-organization-key', provider: 'youtube', redirectUrl: 'https://partner.example.test/done',
    refreshId: 'enterprise-channel', webhookUrl: 'https://partner.example.test/webhook',
  }),
});
let expectedRefresh = 'dash-channel';
const callback = Object.assign(Object.create(NoAuthIntegrationsController.prototype), {
  _integrationService: service, _integrationManager: manager,
  _organizationService: { getOrgById: async (id) => id === org.id ? org : undefined },
  _permissionsService: {
    check: async (id, _createdAt, _role, _actions, refresh) => {
      assert.equal(id, org.id);
      assert.equal(refresh, expectedRefresh);
      return { can: () => true };
    },
  },
});

const tokenOf = (url) => {
  assert.match(url, /^https:\/\/go\.example\.test\/integrations\/connect\/[a-f0-9]{64}$/);
  return url.split('/').at(-1);
};
const statusIs = (status) => (error) => error.getStatus() === status;

async function run() {
  const youtube = new YoutubeProvider();
  const scopesFromUrl = async () =>
    new URL((await youtube.generateAuthUrl()).url).searchParams.get('scope').split(' ');
  const hostedScopes = [
    'userinfo.profile', 'youtube.readonly', 'youtube.upload', 'yt-analytics.readonly',
  ].map((name) => 'https://www.googleapis.com/auth/' + name);
  assert.deepEqual(await scopesFromUrl(), hostedScopes);
  assert.equal(youtube.checkScopes(youtube.scopes, hostedScopes), true);
  assert.throws(() => youtube.checkScopes(youtube.scopes, hostedScopes.slice(0, -1)));
  assert.equal(await db.hostedChannelConsent.count(), 0);
  const fromDashboard = await dashboard.getIntegrationUrl(
    'youtube', 'dash-channel', undefined, 'postiz://integrations', 'true', org
  );
  const dashToken = tokenOf(fromDashboard.url);
  const publicToken = tokenOf((await publicApi.getIntegrationUrl('youtube', 'public-refresh', org)).url);
  const enterpriseToken = tokenOf(await enterprise.redirectParams('fixture'));
  assert.equal(oauthRequests, 0);
  const { consent } = await callback.getConnectLink(dashToken);
  assert.equal(consent.privacyUrl, process.env.SUPDANCE_PRIVACY_URL);
  assert.equal(consent.termsUrl, process.env.SUPDANCE_TERMS_URL);
  assert.match(consent.version, /^[a-f0-9]{64}$/);

  await assert.rejects(callback.startConnectLink(dashToken), statusIs(400));
  await assert.rejects(callback.startConnectLink(dashToken, true), statusIs(400));
  process.env.SUPDANCE_PRIVACY_URL = 'https://go.example.test/privacy-updated';
  await assert.rejects(callback.startConnectLink(dashToken, consent.version), statusIs(400));
  process.env.SUPDANCE_PRIVACY_URL = consent.privacyUrl;
  assert.equal(oauthRequests, 0);
  assert.equal(await db.hostedChannelConsent.count(), 0);

  assert.equal((await callback.startConnectLink(dashToken, consent.version)).url, googleUrl);
  const state = await consumeOAuthState(ioRedis, 'youtube', 'state-1');
  assert.equal(state.refresh, 'dash-channel');
  assert.equal(state.onboarding, true);
  assert.equal(state.returnURL, 'postiz://integrations');
  assert.equal(state.organizationId, org.id);
  const row = await db.hostedChannelConsent.findUniqueOrThrow({ where: { id: state.hostedConsentId } });
  assert.equal(row.organizationId, org.id);
  assert.equal(row.provider, 'youtube');
  assert.equal(row.policyVersion, 'fixture-v1');
  assert.equal(row.privacyUrl, consent.privacyUrl);
  assert.equal(row.termsUrl, consent.termsUrl);
  assert.ok(row.acceptedAt instanceof Date);
  await service.assertHostedConnectionConsent('youtube', org.id, state.hostedConsentId);
  await assert.rejects(service.assertHostedConnectionConsent('youtube', 'another-org', state.hostedConsentId), statusIs(403));

  expectedRefresh = 'channel-internal';
  await callback.startConnectLink(publicToken, consent.version);
  const fromApi = await consumeOAuthState(ioRedis, 'youtube', 'state-2');
  assert.equal(fromApi.refresh, 'channel-internal');
  assert.ok(fromApi.hostedConsentId);
  expectedRefresh = 'enterprise-channel';
  await callback.startConnectLink(enterpriseToken, consent.version);
  const legacy = await consumeOAuthState(ioRedis, 'youtube', 'state-3');
  assert.equal(legacy.returnURL, 'https://partner.example.test/done');
  assert.equal(legacy.webhookUrl, 'https://partner.example.test/webhook');
  assert.ok(legacy.hostedConsentId);

  const fixture = { organizationId: org.id, codeVerifier: 'fixture-verifier' };
  await registerOAuthState(ioRedis, 'youtube', 'before-consent', fixture);
  await assert.rejects(callback.connectSocialMedia('youtube', {
    state: 'before-consent', code: 'synthetic-authorization-code',
  }), statusIs(403));
  await registerOAuthState(ioRedis, 'youtube', 'before-revision', { ...fixture, hostedConsentId: row.id });
  process.env.SUPDANCE_YOUTUBE_POLICY_VERSION = 'fixture-v2';
  await assert.rejects(callback.connectSocialMedia('youtube', {
    state: 'before-revision', code: 'synthetic-authorization-code',
  }), statusIs(403));
  assert.equal(exchanged, 0);

  delete process.env.SUPDANCE_YOUTUBE_POLICY_VERSION;
  await assert.rejects(callback.getConnectLink(publicToken), statusIs(503));
  process.env.SUPDANCE_SAAS_MODE = 'false';
  assert.deepEqual(new Set(await scopesFromUrl()), new Set([
    ...hostedScopes, ...['userinfo.email', 'youtube', 'youtube.force-ssl', 'youtubepartner']
      .map((name) => 'https://www.googleapis.com/auth/' + name),
  ]));
  const direct = await dashboard.getIntegrationUrl('youtube', '', '', '', '', org);
  assert.equal(direct.url, googleUrl);
  assert.equal(await db.hostedChannelConsent.count(), 3);
  console.log('Browser consent, API routing, recorded policies, stale states and self-hosted compatibility verified.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await db.$disconnect();
  ioRedis.disconnect();
});
