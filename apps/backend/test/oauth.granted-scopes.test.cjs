const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const libraries = path.join(__dirname, '../../../libraries/nestjs-libraries/src');
class NotEnoughScopes {
  constructor(message = 'Missing test scopes') { this.message = message; }
}
class SocialAbstract {
  checkScopes(required, granted) {
    if (!required.every(scope => granted.includes(scope))) throw new NotEnoughScopes();
  }
}
const decorators = {
  '@gitroom/nestjs-libraries/services/hosted-channel-credentials': { readChannelCredentials: async () => process.env, channelCredentialEnvironment: () => process.env },
  '@gitroom/nestjs-libraries/chat/rules.description.decorator': { Rules: () => () => {} },
  '@gitroom/nestjs-libraries/integrations/dashboard.function.decorator': { DashboardFunction: () => () => {} },
  '@gitroom/nestjs-libraries/integrations/social.abstract': { SocialAbstract, NotEnoughScopes },
};

function load(file, overrides = {}, context = {}) {
  const source = fs.readFileSync(path.join(libraries, file), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, experimentalDecorators: true },
  }).outputText;
  const exports = {};
  vm.runInNewContext('(function (exports, require) {\n' + compiled + '\n})', {
    URLSearchParams, process, ...context,
  })(exports, name => overrides[name] ?? decorators[name] ?? (name.startsWith('@gitroom/') ? {} : require(name)));
  return exports;
}

function tiktok(responses) {
  const calls = [];
  const { TiktokProvider } = load('integrations/social/tiktok.provider.ts', {}, {
    fetch: async url => {
      calls.push(url);
      const data = responses.shift();
      assert.ok(data, 'unexpected provider request');
      return { ok: data.ok, json: async () => data.body };
    },
  });
  return { provider: new TiktokProvider(), calls };
}

const authRequest = { code: 'fixture-code', codeVerifier: 'fixture-verifier' };
const tiktokScopes = ['video.list','user.info.basic','video.publish','video.upload','user.info.profile','user.info.stats'];
const tiktokToken = {
  access_token: 'fixture-access',
  refresh_token: 'fixture-refresh',
  open_id: 'fixture-id',
  expires_in: 86400,
  scope: tiktokScopes.join(', '),
};

test('TikTok stores server-reported scopes with the same verified account', async () => {
  const { provider, calls } = tiktok([
    { ok: true, body: tiktokToken },
    { ok: true, body: { data: { user: { open_id: 'fixture-id', display_name: 'Fixture' } }, error: {code:'ok'} } },
  ]);
  const auth = await provider.authenticate(authRequest);
  assert.equal(auth.id, 'fixtureid');
  assert.deepEqual([...auth.scopes], tiktokScopes);
  assert.equal(calls.length, 2);
});

test('TikTok rejects a failed or partial authorization before the profile call', async () => {
  for (const response of [
    { ok: false, body: { error: 'invalid_grant' } },
    { ok: true, body: { ...tiktokToken, scope: 'user.info.basic' } },
  ]) {
    const { provider, calls } = tiktok([response]);
    await assert.rejects(provider.authenticate(authRequest), NotEnoughScopes);
    assert.equal(calls.length, 1);
  }
});

test('TikTok declines a mismatched account identity', async () => {
  const { provider } = tiktok([
    { ok: true, body: tiktokToken },
    { ok: true, body: { data: { user: { open_id: 'different-fixture' } }, error: {code:'ok'} } },
  ]);
  await assert.rejects(provider.authenticate(authRequest), NotEnoughScopes);
});

test('YouTube returns the exact scopes from Google token info', async () => {
  let scopes;
  const { YoutubeProvider } = load('integrations/social/youtube.provider.ts', {
    googleapis: { google: {
      auth: { OAuth2: class {
        async getToken() { return { tokens: { access_token: 'fixture', refresh_token: 'refresh', expiry_date: Date.now() + 3600000 } }; }
        setCredentials() {}
        async getTokenInfo() { return { scopes }; }
      } },
      oauth2: () => ({ userinfo: { get: async () => ({data:{id:'fixture-login',name:'Fixture'}}) } }),
    } },
  });
  const provider = new YoutubeProvider();
  scopes = [...provider.scopes, 'fixture-extra-permission'];
  const auth = await provider.authenticate(authRequest);
  assert.deepEqual(auth.scopes, scopes);
});

test('the provider grant and token are part of the same storage write', async () => {
  const { IntegrationRepository } = load('database/prisma/integrations/integration.repository.ts');
  const repo = Object.create(IntegrationRepository.prototype);
  repo._encryptionService = { encrypt: async value => value ? 'encrypted-' + value : value };
  repo.decryptTokens = async row => row;
  const writes = [];
  repo._integration = { model: { integration: {
    findUnique: async () => null,
    upsert: async opts => { writes.push(opts); return {id:'opaque-row'}; },
  } } };
  await repo.createOrUpdateIntegration(
    undefined, false, 'org', 'Fixture', undefined, 'social', 'provider-id', 'tiktok',
    'token', 'refresh', 600, undefined, false, undefined, undefined, undefined,
    undefined, tiktokScopes
  );
  assert.equal(writes.length, 1);
  for (const row of [writes[0].create, writes[0].update]) {
    assert.deepEqual(JSON.parse(row.scopes), tiktokScopes);
    assert.equal(row.token, 'encrypted-token');
  }
});

test('Dribbble requires reauthorization without transmitting a refresh credential', async () => {
  const { DribbbleProvider } = load('integrations/social/dribbble.provider.ts', {
    '@gitroom/nestjs-libraries/integrations/tool.decorator': { Tool: () => () => {} },
  });
  const provider = new DribbbleProvider();
  provider.fetch = () => assert.fail('must not contact a token endpoint');
  await assert.rejects(provider.refreshToken('fixture'), /Reconnect/);
});
