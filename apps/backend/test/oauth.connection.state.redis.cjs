const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const fixtureRedis = process.env.SUPDANCE_TEST_REDIS_URL || 'redis://127.0.0.1:6379';
assert.match(fixtureRedis, /^redis:\/\/127\.0\.0\.1:\d+$/);
assert.equal(process.env.REDIS_URL, fixtureRedis);
assert.equal(process.env.JWT_SECRET, 'supdance-oauth-state-isolated-fixture');

const backend = require('node:path').resolve(__dirname, '../dist') + '/';
const library = backend + 'libraries/nestjs-libraries/src/';
const { ioRedis } = require(library + 'redis/redis.service');
const {
  registerOAuthState,
  consumeOAuthState,
  loadPageSelection,
} = require(library + 'integrations/oauth.connection.state');
const { IntegrationService } = require(library + 'database/prisma/integrations/integration.service');
const { AuthService } = require(backend + 'libraries/helpers/src/auth/auth.service');
const routes = backend + 'apps/backend/src/api/routes/';
const { IntegrationsController } = require(routes + 'integrations.controller');
const { NoAuthIntegrationsController } = require(routes + 'no.auth.integrations.controller');
const { EnterpriseController } = require(routes + 'enterprise.controller');
const { PublicIntegrationsController } = require(
  backend + 'apps/backend/src/public-api/routes/v1/public.integrations.controller'
);

const org = { id: 'test-org', apiKey: 'fixture-api-key' };
const calls = { auth: [], save: [], pages: [] };
let upcomingState;
let permitSelection = false;
const remote = identifier => ({
  identifier,
  isBetweenSteps: identifier === 'youtube',
  ...(identifier === 'test-custom' ? { customFields: true } : {}),
  ...(identifier === 'test-instance' ? {
    externalUrl: async () => ({ testInstance: true }),
  } : {}),
  async generateAuthUrl() {
    assert.ok(upcomingState);
    return {
      state: upcomingState,
      codeVerifier: 'fixture-verifier',
      url: 'https://example.test/connect',
    };
  },
  async authenticate(auth, details) {
    calls.auth.push({ identifier, auth, details });
    return {
      id: 'same-account',
      name: 'Fixture account',
      accessToken: 'fixture-access',
      refreshToken: 'fixture-refresh',
      username: '',
    };
  },
  async pages() {
    return [{ id: 'specific-page' }];
  },
});
const manager = {
  getAllowedSocialsIntegrations: () => ['youtube', 'tiktok', 'x', 'test-custom', 'test-instance'],
  getSocialIntegration: remote,
  isProviderConfigured: () => true,
  getMigrationTarget: name => name === 'x' ? 'tiktok' : undefined,
};
const orgs = {
  getOrgById: async id => id === org.id ? org : null,
  getOrgByApiKey: async key => key === org.apiKey ? org : null,
};
const integrations = {
  getIntegrationByInternalId: async () => ({id: 'identified'}),
  migrateIntegrationOnConnect: async () => {},
  getIntegrationById: async () => ({ internalId: 'same-account' }),
  createOrUpdateIntegration: async (...args) => {
    calls.save.push(args);
    return {
      id: 'fixture-integration',
      token: 'fixture-access',
      refreshToken: 'fixture-refresh',
      inBetweenSteps: args[12],
    };
  },
  saveProviderPage: async (orgId, id, data) => {
    calls.pages.push({ orgId, id, data });
    if (!permitSelection) {
      throw new Error('fixture selection rejected');
    }
    return { success: true };
  },
};
const callback = new NoAuthIntegrationsController(
  manager, integrations, { startRefreshWorkflow: async () => {} }, orgs, {}
);
const dashboard = new IntegrationsController(manager, integrations);
const publicApi = new PublicIntegrationsController(integrations, null, null, null, manager);
const enterprise = new EnterpriseController(manager, orgs);
const state = () => (upcomingState = randomUUID());
const send = (provider, value, refresh) =>
  callback.connectSocialMedia(provider, { state: value, code: 'fixture-code', timezone: '0', refresh });
const invalid = error => error?.getStatus() === 400;

async function run() {
  const yt = state();
  await dashboard.getIntegrationUrl('youtube', undefined, undefined, 'postiz://integrations', 'true', org);
  await assert.rejects(send('tiktok', yt), invalid);
  assert.equal(calls.auth.length, 0);
  const races = await Promise.allSettled(Array.from({length:12}, () => send('youtube', yt)));
  const completed = races.filter(result => result.status === 'fulfilled');
  assert.equal(completed.length, 1);
  assert.equal(calls.auth.length, 1);
  assert.equal(calls.save.length, 1);
  assert.equal(completed[0].value.token, undefined);
  assert.equal(completed[0].value.refreshToken, undefined);
  assert.equal(completed[0].value.returnURL, 'postiz://integrations');
  assert.equal(completed[0].value.onboarding, true);
  assert.deepEqual(completed[0].value.pages, [{id:'specific-page'}]);
  assert.ok(races.filter(result => result.status === 'rejected').every(result => invalid(result.reason)));
  await assert.rejects(callback.saveProviderPage('other-id', {state:yt}), invalid);
  assert.equal(calls.pages.length, 0);
  await assert.rejects(callback.saveProviderPage('fixture-integration', {state:yt}), /fixture selection rejected/);
  permitSelection = true;
  assert.deepEqual(await callback.saveProviderPage('fixture-integration', {state:yt}), {success:true});
  await assert.rejects(callback.saveProviderPage('fixture-integration', {state:yt}), invalid);
  assert.ok(calls.pages.every(call => call.orgId === org.id));

  const publicReconnect = state();
  await publicApi.getIntegrationUrl('x', 'internal-postiz-id', org);
  await assert.rejects(send('x', publicReconnect), invalid);
  await send('tiktok', publicReconnect, 'callback-redirect-hint');
  assert.equal(calls.auth.at(-1).auth.refresh, 'callback-redirect-hint');
  assert.equal(calls.save.at(-1)[13], 'same-account');

  const instance = state();
  await dashboard.getIntegrationUrl('test-instance', undefined, 'https://example.test', undefined, undefined, org);
  await send('test-instance', instance);
  assert.deepEqual(calls.auth.at(-1).details, {testInstance:true,instanceUrl:'https://example.test'});

  const custom = state();
  await dashboard.getIntegrationUrl('test-custom', undefined, undefined, undefined, undefined, org);
  await send('test-custom', custom);
  assert.equal(calls.auth.at(-1).auth.codeVerifier, 'none');
  await assert.rejects(send('test-custom', custom), invalid);

  const signed = state();
  const enterpriseUrl = await enterprise.redirectParams(AuthService.signJWT({
    provider: 'tiktok', apiKey: org.apiKey, redirectUrl: 'https://example.test/return',
  }));
  assert.equal(enterpriseUrl, 'https://example.test/connect');
  assert.equal((await send('tiktok', signed)).returnURL, 'https://example.test/return');

  const invite = state();
  const service = Object.create(IntegrationService.prototype);
  service._integrationManager = manager;
  await ioRedis.set('connectLink:fixture-invite', JSON.stringify({
    org: org.id, integration:'tiktok', redirectUrl:'https://example.test/done',
  }), 'EX', 60);
  await service.startConnectLink('fixture-invite');
  assert.equal((await send('tiktok', invite)).returnURL, 'https://example.test/done');

  const expiry = state();
  await registerOAuthState(ioRedis, 'tiktok', expiry, {organizationId:org.id, codeVerifier:'fixture'});
  await assert.rejects(
    registerOAuthState(ioRedis, 'tiktok', expiry, {organizationId:'other-org', codeVerifier:'fixture'}),
    /already exists/
  );
  await ioRedis.pexpire('oauthState:tiktok:' + expiry, 1);
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(await consumeOAuthState(ioRedis, 'tiktok', expiry), null);
  assert.equal(await loadPageSelection(ioRedis, expiry, 'fixture-integration'), null);
  console.log('Four state issuers, 12 concurrent callbacks, provider binding, two-step retry, consent metadata, reconnect & expiry verified');
}

run()
  .catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => ioRedis.quit());
