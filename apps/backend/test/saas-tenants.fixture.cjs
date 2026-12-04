// Run only in the dedicated loopback database. The fixture never starts a publishing worker.
const assert = require('node:assert/strict');
const { hashSync } = require('bcrypt');
const { PrismaClient } = require('@prisma/client');

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.ok(['/supdance_saas_fixture', '/supdance_saas_merchant_fixture'].includes(url.pathname));
assert.ok(process.env.SUPDANCE_FIXTURE_PASSWORD?.length >= 24);
const password = hashSync(process.env.SUPDANCE_FIXTURE_PASSWORD, 10);
const db = new PrismaClient();

async function seed(tx) {
  for (const group of ['a', 'b']) {
    const org = 'fixture-org-' + group;
    await tx.organization.upsert({
      where: { id: org }, create: { id: org, name: 'Fixture ' + group }, update: {},
    });
    const roles = group === 'a' ? ['admin', 'member', 'platform'] : ['admin', 'member'];
    for (const role of roles) {
      const id = 'fixture-' + group + '-' + role;
      await tx.user.upsert({
        where: { id },
        create: { id, email: id + '@example.invalid', timezone: 0, providerName: 'LOCAL',
          password, isSuperAdmin: role === 'platform' },
        update: { password },
      });
      await tx.userOrganization.upsert({
        where: { userId_organizationId: { userId: id, organizationId: org } },
        create: { userId: id, organizationId: org, role: role === 'member' ? 'USER' : 'ADMIN' },
        update: {},
      });
    }
    const channel = 'fixture-channel-' + group;
    await tx.integration.upsert({
      where: { id: channel },
      create: { id: channel, internalId: channel, organizationId: org, name: channel,
        providerIdentifier: 'youtube', type: 'social', token: '', disabled: true },
      update: {},
    });
    const post = 'fixture-post-' + group;
    await tx.post.upsert({
      where: { id: post }, create: { id: post, organizationId: org, integrationId: channel,
        group: post, state: 'QUEUE', publishDate: new Date('2099-12-01T12:00:00Z'), content: 'Fixture' },
      update: {},
    });
    const media = 'fixture-media-' + group;
    await tx.media.upsert({
      where: { id: media }, create: { id: media, organizationId: org, name: media, path: '/' + media + '.png' },
      update: {},
    });
    assert.equal(await tx.post.count({ where: { id: post, organizationId: org, integrationId: channel } }), 1);
    assert.equal(await tx.media.count({ where: { id: media, organizationId: org } }), 1);
    assert.equal(await tx.userOrganization.count({ where: { organizationId: org } }), roles.length);
  }
}

db.$transaction(seed).then(() => console.log('Verified two organizations, five memberships, two channels, two scheduled posts and two media rows.'))
  .catch(error => { console.error(error.code || error.name); process.exitCode = 1; })
  .finally(() => db.$disconnect());
