import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  assertSupdanceSaasConfiguration,
  canMaintainHostedYouTubeAuthorizations,
  requiresSubscriptionLimits,
  getSupdanceManagedProviders,
  getSupdanceSaasConfigurationIssues,
  hasSupdanceManagedProviders,
  isSupdanceManagedProvider,
  isSupdanceOperatorSetup,
  isSupdanceSaasEnabled,
} from '../../libraries/helpers/src/configuration/supdance-saas.configuration.ts';

// Synthetic values only. These tests do not contact Stripe, social APIs or DBs.
const configured = () => ({
  SUPDANCE_SAAS_MODE: 'true',
  STRIPE_PUBLISHABLE_KEY: 'pk_test_synthetic',
  STRIPE_SECRET_KEY: 'sk_test_synthetic',
  STRIPE_SIGNING_KEY: 'whsec_synthetic',
  JWT_SECRET: 'synthetic-jwt-secret-32-characters-or-more',
  DATABASE_URL: 'postgresql://synthetic:synthetic@localhost:5432/test',
  REDIS_URL: 'redis://localhost:6379',
  FRONTEND_URL: 'https://go.example.com',
  NEXT_PUBLIC_BACKEND_URL: 'https://go.example.com/api',
  SUPDANCE_TERMS_URL: 'https://go.example.com/terms',
  SUPDANCE_PRIVACY_URL: 'https://go.example.com/privacy',
  SUPDANCE_YOUTUBE_POLICY_VERSION: 'fixture-v1',
  SUPDANCE_SOURCE_URL: 'https://github.com/example/project/tree/test-commit',
  SUPDANCE_SUPPORT_EMAIL: 'support@example.com',
  EMAIL_PROVIDER: 'resend',
  EMAIL_FROM_ADDRESS: 'login@example.com',
  EMAIL_FROM_NAME: 'Fixture mail',
  RESEND_API_KEY: 'synthetic',
  ENCRYPTION_PROVIDER: 'local',
  ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
});

test('upstream self-hosted behavior remains opt-in and unchanged', () => {
  assert.deepEqual(getSupdanceSaasConfigurationIssues({}), []);
  assert.equal(isSupdanceSaasEnabled({}), false);
  assert.equal(isSupdanceManagedProvider('bluesky', {}), true);
  assert.doesNotThrow(() =>
    assertSupdanceSaasConfiguration({ SUPDANCE_SAAS_MODE: 'false' })
  );
});

test('YouTube maintenance waits for policies during operator setup', () => {
  const operator = { ...configured(), SUPDANCE_CONFIG_SETUP: 'true', DISABLE_REGISTRATION: 'true' };
  const withoutPolicy = { ...operator, SUPDANCE_PRIVACY_URL: '' };
  assert.equal(canMaintainHostedYouTubeAuthorizations(operator), true);
  assert.equal(canMaintainHostedYouTubeAuthorizations(withoutPolicy), false);
  assert.equal(canMaintainHostedYouTubeAuthorizations({ ...withoutPolicy, SUPDANCE_CONFIG_SETUP: 'false' }), true);
  assert.equal(canMaintainHostedYouTubeAuthorizations({ ...operator, SUPDANCE_SAAS_MODE: 'false' }), false);
});

test('YouTube is offered only with a configured hosted policy revision and safe policy links', () => {
  const ready = {
    ...configured(),
    SUPDANCE_MANAGED_PROVIDERS: 'youtube',
    YOUTUBE_CLIENT_ID: 'fixture-google-client',
    YOUTUBE_CLIENT_SECRET: 'fixture-google-secret',
  };
  assert.equal(isSupdanceManagedProvider('youtube', ready), true);
  for (const change of [
    { SUPDANCE_YOUTUBE_POLICY_VERSION: '' },
    { SUPDANCE_YOUTUBE_POLICY_VERSION: 'version with spaces' },
    { SUPDANCE_PRIVACY_URL: 'http://go.example.com/privacy' },
    { SUPDANCE_TERMS_URL: 'https://user:secret@go.example.com/terms' },
  ]) {
    assert.equal(isSupdanceManagedProvider('youtube', { ...ready, ...change }), false);
  }
});

test('a misspelled mode fails instead of silently disabling protections', () => {
  for (const value of ['TRUE', '1', ' true ', 'saas']) {
    assert.throws(() =>
      assertSupdanceSaasConfiguration({ SUPDANCE_SAAS_MODE: value })
    );
  }
});

test('hosted mode cannot start when any billing credential is absent', () => {
  for (const key of [
    'STRIPE_PUBLISHABLE_KEY',
    'STRIPE_SECRET_KEY',
    'STRIPE_SIGNING_KEY',
  ]) {
    const env = configured();
    delete env[key];
    assert.throws(() => assertSupdanceSaasConfiguration(env), new RegExp(key));
  }
  assert.doesNotThrow(() => assertSupdanceSaasConfiguration(configured()));
});

test('Stripe keys must agree on test/live mode; restricted keys are accepted', () => {
  assert.throws(
    () =>
      assertSupdanceSaasConfiguration({
        ...configured(),
        STRIPE_SECRET_KEY: 'sk_live_synthetic',
      }),
    /same mode/
  );
  assert.doesNotThrow(() =>
    assertSupdanceSaasConfiguration({
      ...configured(),
      STRIPE_SECRET_KEY: 'rk_test_synthetic',
    })
  );
});

test('hosted mode requires encrypted writes with a real 32-byte local key', () => {
  for (const changes of [
    { ENCRYPTION_PROVIDER: undefined },
    { ENCRYPTION_KEY: Buffer.alloc(31).toString('base64') },
    { ENCRYPTION_KEY: `${configured().ENCRYPTION_KEY}\n` },
    { ENCRYPTION_READ_ONLY: 'true' },
  ]) {
    assert.throws(() =>
      assertSupdanceSaasConfiguration({ ...configured(), ...changes })
    );
  }
});

test('hosted mode requires a complete transactional mail configuration', () => {
  for (const key of [
    'EMAIL_PROVIDER',
    'EMAIL_FROM_ADDRESS',
    'EMAIL_FROM_NAME',
    'RESEND_API_KEY',
  ]) {
    const env = configured();
    delete env[key];
    assert.throws(() => assertSupdanceSaasConfiguration(env), new RegExp(key));
  }
  const smtp = {
    ...configured(),
    EMAIL_PROVIDER: 'nodemailer',
    EMAIL_HOST: 'smtp.example.com',
    EMAIL_PORT: '587',
    EMAIL_SECURE: 'false',
    EMAIL_USER: 'synthetic',
    EMAIL_PASS: 'synthetic',
  };
  assert.doesNotThrow(() => assertSupdanceSaasConfiguration(smtp));
  assert.throws(() => assertSupdanceSaasConfiguration({ ...smtp, EMAIL_PORT: '0' }), /EMAIL_PORT/);
  assert.throws(
    () => assertSupdanceSaasConfiguration({
      ...configured(), EMAIL_PROVIDER: 'ses', SES_REGION: 'us-east-1',
      SES_ACCESS_KEY: 'synthetic',
    }),
    /SES access credentials/
  );
});

test('KMS supports instance roles but rejects partial explicit credentials', () => {
  const kms = {
    ...configured(),
    ENCRYPTION_PROVIDER: 'aws-kms',
    ENCRYPTION_KMS_REGION: 'us-east-1',
    ENCRYPTION_KMS_DATA_KEY: 'synthetic-encrypted-blob',
  };
  assert.doesNotThrow(() => assertSupdanceSaasConfiguration(kms));
  assert.throws(() =>
    assertSupdanceSaasConfiguration({
      ...kms,
      ENCRYPTION_KMS_ACCESS_KEY: 'synthetic',
    })
  );
});

test('public app and legal URLs reject unsafe schemes and embedded credentials', () => {
  for (const key of [
    'FRONTEND_URL',
    'NEXT_PUBLIC_BACKEND_URL',
    'SUPDANCE_TERMS_URL',
    'SUPDANCE_PRIVACY_URL',
    'SUPDANCE_SOURCE_URL',
  ]) {
    for (const url of [
      'http://go.example.com',
      'javascript:alert(1)',
      'https://user:password@go.example.com',
      'https://go.example.com?secret=value',
    ]) {
      assert.throws(() =>
        assertSupdanceSaasConfiguration({ ...configured(), [key]: url })
      );
    }
  }
  assert.throws(() =>
    assertSupdanceSaasConfiguration({ ...configured(), NOT_SECURED: 'false' })
  );
});

test('empty allowlist exposes no managed channels, even with credentials', () => {
  const env = {
    ...configured(),
    X_API_KEY: 'synthetic',
    X_API_SECRET: 'synthetic',
  };
  assert.doesNotThrow(() => assertSupdanceSaasConfiguration(env));
  assert.equal(isSupdanceManagedProvider('x', env), false);
});

test('X follows the same credential precedence in the catalog and OAuth adapter', () => {
  const env = {
    ...configured(),
    SUPDANCE_MANAGED_PROVIDERS: 'x',
    X_API_KEY: 'synthetic',
    X_API_SECRET: 'synthetic',
  };
  assert.equal(isSupdanceManagedProvider('x', env), true);
  const oauth2 = {
    ...configured(),
    SUPDANCE_MANAGED_PROVIDERS: 'x',
    X_OAUTH2_CLIENT_ID: 'synthetic',
    X_OAUTH2_CLIENT_SECRET: 'synthetic',
  };
  assert.equal(isSupdanceManagedProvider('x', oauth2), true);
  assert.equal(isSupdanceManagedProvider('x', { ...env, X_OAUTH2_CLIENT_ID: 'partial' }), false);
});

test('hosted mode requires an operator-owned support address', () => {
  for (const value of [
    undefined,
    '',
    'support',
    'support@example',
    ' a@example.com',
  ]) {
    assert.throws(
      () =>
        assertSupdanceSaasConfiguration({
          ...configured(),
          SUPDANCE_SUPPORT_EMAIL: value,
        }),
      /SUPDANCE_SUPPORT_EMAIL/
    );
  }
});

test('only explicitly approved and completely configured providers are enabled', () => {
  const env = {
    ...configured(),
    SUPDANCE_MANAGED_PROVIDERS: 'youtube, linkedin, youtube',
    YOUTUBE_CLIENT_ID: 'synthetic',
    YOUTUBE_CLIENT_SECRET: 'synthetic',
    LINKEDIN_CLIENT_ID: 'synthetic',
    LINKEDIN_CLIENT_SECRET: 'synthetic',
  };
  assert.doesNotThrow(() => assertSupdanceSaasConfiguration(env));
  assert.deepEqual(getSupdanceManagedProviders(env), ['youtube', 'linkedin']);
  assert.equal(isSupdanceManagedProvider('youtube', env), true);
  assert.equal(isSupdanceManagedProvider('x', env), false);
  delete env.YOUTUBE_CLIENT_SECRET;
  assert.equal(isSupdanceManagedProvider('youtube', env), false);
  assert.throws(() => assertSupdanceSaasConfiguration(env));
});

test('unknown, inherited-object and custom-credential providers stay unavailable', () => {
  for (const provider of [
    'not-a-provider',
    'constructor',
    '__proto__',
    'bluesky',
  ]) {
    const env = { ...configured(), SUPDANCE_MANAGED_PROVIDERS: provider };
    assert.equal(isSupdanceManagedProvider(provider, env), false);
    assert.throws(() => assertSupdanceSaasConfiguration(env));
  }
});

test('GMB fallback cannot mix IDs and secrets from different Google apps', () => {
  const env = {
    ...configured(),
    SUPDANCE_MANAGED_PROVIDERS: 'gmb',
    YOUTUBE_CLIENT_ID: 'synthetic',
    YOUTUBE_CLIENT_SECRET: 'synthetic',
  };
  assert.equal(isSupdanceManagedProvider('gmb', env), true);
  assert.equal(
    isSupdanceManagedProvider('gmb', {
      ...env,
      GOOGLE_GMB_CLIENT_ID: 'different-app',
    }),
    false
  );
});

test('new checkout availability excludes missing, incomplete and hidden channels', () => {
  const env = {
    ...configured(),
    SUPDANCE_MANAGED_PROVIDERS: 'youtube',
    YOUTUBE_CLIENT_ID: 'synthetic',
    YOUTUBE_CLIENT_SECRET: 'synthetic',
  };
  assert.equal(hasSupdanceManagedProviders(env), true);
  assert.equal(
    hasSupdanceManagedProviders({ ...env, HIDDEN_PROVIDERS: 'youtube' }),
    false
  );
  assert.equal(
    hasSupdanceManagedProviders({ ...env, YOUTUBE_CLIENT_SECRET: '' }),
    false
  );
  assert.equal(
    hasSupdanceManagedProviders({ ...env, SUPDANCE_MANAGED_PROVIDERS: '' }),
    false
  );
});

test('diagnostics and doctor never disclose secret values', () => {
  const sentinel = 'DO_NOT_DISCLOSE_THIS_SYNTHETIC_SECRET';
  const env = {
    ...configured(),
    STRIPE_SECRET_KEY: sentinel,
    ENCRYPTION_KEY: sentinel,
    SUPDANCE_MANAGED_PROVIDERS: sentinel,
  };
  const issues = getSupdanceSaasConfigurationIssues(env);
  assert.ok(issues.length > 0);
  assert.equal(JSON.stringify(issues).includes(sentinel), false);
  const doctor = fileURLToPath(
    new URL('../../scripts/supdance-saas-doctor.mjs', import.meta.url)
  );
  const run = spawnSync(
    process.execPath,
    ['--experimental-strip-types', doctor],
    {
      encoding: 'utf8',
      env,
    }
  );
  assert.equal(run.status, 1);
  assert.equal(`${run.stdout}${run.stderr}`.includes(sentinel), false);
  const result = JSON.parse(run.stdout);
  assert.equal(result.configurationReady, false);
  assert.equal(result.liveCredentialsVerified, false);
  assert.equal(result.platformApprovalsVerified, false);
});

test('hosted limits survive a missing payment key and self-hosted billing keeps its prior behavior', () => {
  assert.equal(requiresSubscriptionLimits({ SUPDANCE_SAAS_MODE: 'true' }), true);
  assert.equal(requiresSubscriptionLimits({ SUPDANCE_SAAS_MODE: 'false' }), false);
  assert.equal(requiresSubscriptionLimits({ STRIPE_PUBLISHABLE_KEY: 'fixture' }), true);
});

test('closed setup permits an empty merchant only with an explicit configuration environment', () => {
  const env = { ...configured(), SUPDANCE_CONFIG_SETUP: 'true', SUPDANCE_CONFIG_ENVIRONMENT: 'test' };
  for (const key of ['STRIPE_PUBLISHABLE_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_SIGNING_KEY']) delete env[key];
  assert.doesNotThrow(() => assertSupdanceSaasConfiguration(env));
  assert.throws(() => assertSupdanceSaasConfiguration({ ...env, SUPDANCE_CONFIG_ENVIRONMENT: '' }));
  assert.throws(() => assertSupdanceSaasConfiguration({ ...env, STRIPE_SECRET_KEY: 'invalid' }));
  assert.throws(() => assertSupdanceSaasConfiguration({ ...env, NOT_SECURED: 'true' }));
});

test('operator setup can start without mail or policy links only while registration and checkout are closed', () => {
  const env = { ...configured(), SUPDANCE_CONFIG_SETUP: 'true', DISABLE_REGISTRATION: 'true', SUPDANCE_CONFIG_ENVIRONMENT: 'live' };
  for (const key of ['SUPDANCE_TERMS_URL', 'SUPDANCE_PRIVACY_URL', 'SUPDANCE_SUPPORT_EMAIL',
    'EMAIL_PROVIDER', 'EMAIL_FROM_ADDRESS', 'EMAIL_FROM_NAME', 'RESEND_API_KEY',
    'STRIPE_PUBLISHABLE_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_SIGNING_KEY']) delete env[key];
  assert.equal(isSupdanceOperatorSetup(env), true);
  assert.equal(isSupdanceOperatorSetup({ ...env, SUPDANCE_SAAS_MODE: 'false' }), false);
  assert.deepEqual(getSupdanceSaasConfigurationIssues(env), []);
  for (const gate of ['SUPDANCE_CONFIG_SETUP', 'DISABLE_REGISTRATION']) {
    const issues = getSupdanceSaasConfigurationIssues({ ...env, [gate]: 'false' });
    for (const field of ['SUPDANCE_TERMS_URL', 'SUPDANCE_PRIVACY_URL', 'SUPDANCE_SUPPORT_EMAIL', 'EMAIL_PROVIDER']) {
      assert.ok(issues.some(issue => issue.includes(field)), field);
    }
  }
  assert.throws(() => assertSupdanceSaasConfiguration({ ...env, EMAIL_PROVIDER: 'resend' }), /RESEND_API_KEY/);
  assert.throws(() => assertSupdanceSaasConfiguration({ ...env, SUPDANCE_PRIVACY_URL: 'http://go.example.com/privacy' }), /SUPDANCE_PRIVACY_URL/);
  assert.throws(() => assertSupdanceSaasConfiguration({ ...env, ENCRYPTION_KEY: '' }), /ENCRYPTION_KEY/);
  assert.throws(() => assertSupdanceSaasConfiguration({ ...env, NOT_SECURED: 'true' }), /NOT_SECURED/);
});
