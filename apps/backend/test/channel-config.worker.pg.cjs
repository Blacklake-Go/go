// Run after channel-config.http.cjs against its same isolated fixture.
const assert = require('node:assert/strict');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');
const dbUrl = new URL(process.env.DATABASE_URL);
assert.equal(dbUrl.hostname, '127.0.0.1');
assert.equal(dbUrl.pathname, '/supdance_saas_fixture');
assert.equal(process.env.SUPDANCE_CONFIG_ENVIRONMENT, 'test');
assert.equal(process.env.SUPDANCE_SAAS_MODE, 'true');
const libs = path.resolve(process.env.SUPDANCE_TEST_WORKER_BUILD, 'libraries');
const worker = part => require(path.join(libs, 'nestjs-libraries/src', part));
const { ChannelConfigService } = worker('services/channel-config.service');
const { EncryptionService } = worker('services/encryption.service');
const { readChannelCredentials, channelCredentialEnvironment } = worker('services/hosted-channel-credentials');
const { scrubSecrets } = worker('sentry/initialize.sentry');
const { supdanceManagedProviderCredentials, channelCredentialGroup } =
  require(path.join(libs, 'helpers/src/configuration/supdance-saas.configuration'));
const db = new PrismaClient();
const config = new ChannelConfigService(db, new EncryptionService());

async function run() {
  await config.onModuleInit();
  for (const [id, sets] of Object.entries(supdanceManagedProviderCredentials)) {
    const fresh = await readChannelCredentials(id);
    const expectedId = ['gmb', 'youtube'].includes(id) ? 'saas-fixture-client' : 'fixture-client-' + channelCredentialGroup(id);
    assert.ok(fresh[sets[0][0]] === expectedId, id + ' wrong worker application');
    const snapshot = channelCredentialEnvironment(id);
    for (const key of sets[0]) {
      assert.ok(fresh[key] && fresh[key] === snapshot[key], id + ' mismatched worker snapshot');
    }
    for (const key of sets.flat()) {
      const marker = 'synthetic-log-value';
      assert.ok(!JSON.stringify(scrubSecrets({ [key]: marker, url: '?' + key + '=' + marker,
        body: JSON.stringify({ [key]: marker }) })).includes(marker), key + ' telemetry leak');
    }
  }
  console.log('19 worker credential mappings, current snapshots and telemetry redaction verified.');
}
run().catch(err => { console.error(err.message); process.exitCode = 1; }).finally(async () => {
  config.onModuleDestroy();
  await db.$disconnect();
});
