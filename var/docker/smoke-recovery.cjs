const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { AuthService } = require('./apps/backend/dist/libraries/helpers/src/auth/auth.service');
const { EncryptionService } = require('./apps/backend/dist/libraries/nestjs-libraries/src/services/encryption.service');

const [phase] = process.argv.slice(2);
const database = new URL(process.env.DATABASE_URL);
assert.match(database.hostname, /^supdance-smoke-\d+-db$/);
assert.ok(['seed', 'verify'].includes(phase));
assert.equal(database.pathname, phase === 'seed' ? '/postiz' : '/postiz_restored');

const email = 'release-recovery@example.test';
const password = 'Recovery-fixture-only-123';
const organizationId = 'release-recovery-organization';
const channelId = 'release-recovery-channel';
const postId = 'release-recovery-post';
const token = 'synthetic-recovery-channel-token';
const dueAt = new Date('2099-01-01T12:00:00Z');
const revision = 'release-recovery-dispatch-revision';

async function seed(db, encryption) {
  const ciphertext = await encryption.encrypt(token);
  assert.ok(encryption.isEncrypted(ciphertext));

  await db.$transaction(async (tx) => {
    await tx.organization.create({ data: { id: organizationId, name: 'Release recovery fixture' } });
    await tx.user.create({
      data: {
        email,
        password: AuthService.hashPassword(password),
        providerName: 'LOCAL',
        isSuperAdmin: true,
        timezone: 0,
        organizations: { create: { organizationId, role: 'SUPERADMIN' } },
      },
    });
    await tx.integration.create({
      data: {
        id: channelId,
        internalId: channelId,
        organizationId,
        name: 'Release recovery fixture',
        providerIdentifier: 'youtube',
        type: 'social',
        disabled: true,
        token: ciphertext,
      },
    });
    await tx.post.create({
      data: {
        id: postId,
        organizationId,
        integrationId: channelId,
        publishDate: dueAt,
        content: 'Release recovery fixture',
        group: postId,
        dispatchDueAt: dueAt,
        dispatchRevision: revision,
      },
    });
  });
}

async function verify(db, encryption) {
  const channel = await db.integration.findUniqueOrThrow({ where: { id: channelId } });
  assert.equal(channel.organizationId, organizationId);
  assert.ok(encryption.isEncrypted(channel.token));
  assert.ok(await encryption.decrypt(channel.token) === token);

  const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
  assert.equal(post.organizationId, organizationId);
  assert.equal(post.integrationId, channelId);
  assert.equal(post.state, 'QUEUE');
  assert.equal(post.dispatchRevision, revision);
  assert.equal(post.dispatchDueAt.toISOString(), dueAt.toISOString());

  const login = await fetch('http://127.0.0.1:5000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, provider: 'LOCAL' }),
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie().find((value) => value.startsWith('auth='));
  assert.ok(cookie);
  const headers = { Cookie: cookie.split(';')[0] };
  const self = await fetch('http://127.0.0.1:5000/api/user/self', {
    headers,
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(self.status, 200);
  assert.equal((await self.json()).orgId, organizationId);

  for (const adminPath of ['/channels', '/payments/stripe/config']) {
    const result = await fetch('http://127.0.0.1:5000/api/admin' + adminPath, {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(result.status, 200, adminPath);
  }
  const signup = await fetch('http://127.0.0.1:5000/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: 'LOCAL', email: 'closed-signup@example.test',
      company: 'Blocked signup fixture', password,
    }),
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(signup.status, 400);
  assert.match(await signup.text(), /Registration is disabled/);

  process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
  const unrelatedKey = new EncryptionService();
  await assert.rejects(unrelatedKey.decrypt(channel.token));
}

async function main() {
  const db = new PrismaClient();
  try {
    const encryption = new EncryptionService();
    await encryption.onModuleInit();
    if (phase === 'seed') {
      await seed(db, encryption);
    } else {
      await verify(db, encryption);
    }
  } finally {
    await db.$disconnect();
  }
}
main().catch((error) => {
  console.error('Release recovery fixture failed:', error.message);
  process.exitCode = 1;
});
