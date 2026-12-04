// The seeded loopback fixture only. No OAuth redirect is followed.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const base = new URL(process.env.SUPDANCE_TEST_API);
const origin = new URL(process.env.FRONTEND_URL);
const database = new URL(process.env.DATABASE_URL);
assert.equal(base.hostname, '127.0.0.1');
assert.equal(origin.hostname, 'localhost');
assert.equal(database.hostname, '127.0.0.1');
assert.equal(database.pathname, '/supdance_saas_fixture');
const db = new PrismaClient();

async function login(id) {
  const res = await fetch(new URL('/auth/login', base), { method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'LOCAL', email: id + '@example.invalid', password: process.env.SUPDANCE_FIXTURE_PASSWORD }) });
  assert.ok(res.ok, 'fixture login failed');
  return res.headers.getSetCookie().find(x => x.startsWith('auth=')).split(';')[0];
}
async function run() {
  const admin = await login('fixture-a-platform');
  const member = await login('fixture-b-member');
  const owner = await login('fixture-b-admin');
  let path = '/admin/channels/youtube/config';
  const marker = 'fixture-' + randomBytes(16).toString('hex');
  const request = (actor, action = '', body, site = origin.origin) => fetch(new URL(path + action, base), {
    method: body ? 'POST' : 'GET', headers: { cookie: actor, origin: site, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  for (const actor of [owner, member, admin + '; impersonate=fixture-b-member']) {
    assert.equal((await request(actor)).status, 403);
    assert.equal((await request(actor, '/draft', { expectedVersion: 0, values: {} })).status, 403);
  }
  assert.equal((await request(admin, '/draft', { expectedVersion: 0, values: {} }, 'https://foreign.invalid')).status, 403);
  const catalogResponse = await fetch(new URL('/admin/channels', base), { headers: { cookie: admin } });
  assert.equal(catalogResponse.status, 200);
  const catalog = await catalogResponse.json();
  assert.equal(new Set(catalog.map(row => row.identifier)).size, 35);
  assert.equal(catalog.filter(row => row.credentialSets.length).length, 19);
  assert.equal(catalog.find(row => row.identifier === 'dribbble').openForNewConnections, false);
  assert.equal(catalog.filter(row => row.configurable).length, 19);
  const priceUrl = new URL('/admin/payments/stripe/prices', base);
  for (const actor of [owner, member, admin + '; impersonate=fixture-b-member']) {
    assert.equal((await fetch(priceUrl, { headers: { cookie: actor } })).status, 403);
  }
  const priceResponse = await fetch(priceUrl, { headers: { cookie: admin } });
  assert.equal(priceResponse.status, 200);
  const merchant = await priceResponse.json();
  assert.equal(merchant.environment, 'test');
  assert.equal(merchant.rows.length, 8);
  assert.equal(merchant.ready, false);
  assert.ok(!/(?:[sr]k_(?:test|live)_|whsec_)/.test(JSON.stringify(merchant)));
  const initial = await request(admin);
  assert.equal(initial.status, 200);
  let version = (await initial.json()).version;
  const transition = async (action, extra = {}) => {
    const res = await request(admin, '/' + action, { expectedVersion: version, ...extra });
    assert.equal(res.status, 201, action);
    const raw = await res.text();
    assert.ok(!raw.includes(marker));
    assert.equal(JSON.parse(raw).version, ++version);
  };
  await transition('draft', { values: { YOUTUBE_CLIENT_ID: 'saas-fixture-client', YOUTUBE_CLIENT_SECRET: marker } });
  const conflict = await Promise.all([request(admin, '/validate', { expectedVersion: version }),
    request(admin, '/validate', { expectedVersion: version })]);
  assert.deepEqual(conflict.map(r => r.status).sort(), [201,409]);
  version++;
  await transition('activate');
  const activeVersion = version;
  const stored = await db.channelConfigRevision.findMany({ where: { channel: 'youtube', environment: 'test' } });
  assert.ok(stored.length > 0 && !JSON.stringify(stored).includes(marker));
  const list = await request(admin);
  const raw = await list.text();
  assert.ok(!raw.includes(marker) && !raw.includes('ciphertext'));
  assert.equal(JSON.parse(raw).effective.version, activeVersion);
  await transition('draft', { values: { YOUTUBE_CLIENT_SECRET: null } });
  assert.equal((await request(admin, '/validate', { expectedVersion: version })).status, 400);
  assert.equal((await (await request(admin)).json()).effective.version, activeVersion);
  await transition('disable');
  await transition('rollback', { sourceVersion: activeVersion });
  const result = await (await request(admin)).json();
  assert.equal(result.effective.sourceVersion, activeVersion);
  assert.equal(result.effective.actorId, 'fixture-a-platform');
  // This fixture never follows the generated third-party redirects.
  const paid = await login('fixture-a-admin');
  const googleId = 'saas-fixture-client';
  const checkedGroups = new Set();
  const managed = catalog.filter(row => row.configurable);
  for (const entry of managed) {
    const id = entry.identifier;
    path = '/admin/channels/' + id + '/config';
    const info = await (await request(admin)).json();
    const clientId = ['gmb', 'youtube'].includes(id) ? googleId : 'fixture-client-' + info.channel;
    version = info.version;
    assert.deepEqual(info.editableFields, id === 'gmb' ? entry.credentialSets[0] : [...new Set(entry.credentialSets.flat())]);
    for (const alias of info.sharedWith) {
      const sibling = await fetch(new URL('/admin/channels/' + alias + '/config', base), { headers: { cookie: admin } });
      const shared = await sibling.json();
      assert.equal(shared.channel, info.channel);
      assert.equal(shared.version, version);
    }
    if (!checkedGroups.has(info.channel) && id !== 'youtube') {
      const keys = entry.credentialSets[0];
      const values = Object.fromEntries(keys.map((key, index) => [key, index ? marker : clientId]));
      if (id === 'discord' || id === 'x' || id === 'gmb') {
        await transition('draft', { values: { ...values, [keys.at(-1)]: null } });
        assert.equal((await request(admin, '/validate', { expectedVersion: version })).status, 400, id);
      }
      await transition('draft', { values });
      await transition('validate');
      await transition('activate');
    }
    checkedGroups.add(info.channel);
    const urlResponse = await fetch(new URL('/integrations/social/' + id, base), { headers: { cookie: paid } });
    assert.equal(urlResponse.status, 200, id + ' OAuth start');
    const result = await urlResponse.json();
    assert.ok(result.url, id + ' missing authorization URL');
    const url = new URL(result.url);
    assert.ok([...url.searchParams.values()].includes(clientId), id + ' wrong app identity');
    assert.ok(!result.url.includes(marker), id + ' exposed a secret');
    console.log(id + ' fixture authorization URL verified');
  }
  assert.equal(checkedGroups.size, 17);
  const publicState = await (await fetch(new URL('/public/channel-availability', base))).json();
  assert.deepEqual(Object.keys(publicState).sort(), ['acceptingCustomers', 'channels', 'environment']);
  assert.equal(publicState.environment, 'test');
  assert.equal(publicState.acceptingCustomers, false);
  assert.deepEqual(publicState.channels.sort(), managed.map(row => row.identifier).sort());
  path = '/admin/channels/facebook/config';
  const facebook = await (await request(admin)).json();
  version = facebook.version;
  await transition('disable');
  const disabled = await (await fetch(new URL('/admin/channels', base), { headers: { cookie: admin } })).json();
  for (const id of ['facebook', 'instagram']) {
    assert.equal(disabled.find(row => row.identifier === id).openForNewConnections, false);
    const denied = await fetch(new URL('/integrations/social/' + id, base), { headers: { cookie: paid } });
    assert.equal(denied.status, 403, id);
  }
  await transition('rollback', { sourceVersion: facebook.effective.version });
  await transition('draft', { values: { FACEBOOK_APP_ID: 'different-fixture-app' } });
  await transition('validate');
  assert.equal((await request(admin, '/activate', { expectedVersion: version })).status, 409);
  await transition('rollback', { sourceVersion: facebook.effective.version });
  const masked = await db.channelConfigRevision.findMany({ where: { environment: 'test' } });
  assert.ok(!JSON.stringify(masked).includes(marker));

  console.log('Platform login, role/impersonation/origin rejection, revision conflict, encrypted storage, masked response, failed draft, disable and rollback verified.');
}
run().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.$disconnect());
