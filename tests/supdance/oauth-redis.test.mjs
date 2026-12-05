import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  registerOAuthState,
  registerPageSelection,
  consumeOAuthState,
  consumePageSelection,
} from '../../libraries/nestjs-libraries/src/integrations/oauth.connection.state.ts';
import { withSaasStripeCustomerLease } from '../../libraries/nestjs-libraries/src/services/payment/supdance-stripe-reconciliation.ts';
import { connectTestRedis } from './redis-test-client.mjs';

const endpoint = process.env.SUPDANCE_TEST_REDIS_URL;
const options = {
  timeout: 15_000,
  skip: endpoint
    ? false
    : 'SUPDANCE_TEST_REDIS_URL is not configured; real Redis protocol test not run',
};

async function setup(t) {
  const redis = await connectTestRedis(endpoint);
  const state = `test_${randomUUID()}`;
  const oauthKey = `oauthState:youtube:${state}`;
  t.after(async () => {
    await redis.command('DEL', oauthKey, `oauthPage:${state}`, `login:${state}`);
    redis.close();
  });
  const connection = {
    organizationId: 'org_a',
    codeVerifier: 'synthetic-private-verifier',
  };
  await registerOAuthState(redis, 'youtube', state, connection);
  return { redis, state, oauthKey, connection };
}

test(
  'Redis consumes an OAuth state once across concurrent callbacks',
  options,
  async (t) => {
    const { redis, state, oauthKey, connection } = await setup(t);
    const second = await connectTestRedis(endpoint);
    t.after(() => second.close());
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        consumeOAuthState(index % 2 ? second : redis, 'youtube', state)
      )
    );
    assert.deepEqual(results.filter(Boolean), [connection]);
    assert.equal(await redis.get(oauthKey), null);
  }
);

test(
  'wrong provider cannot use or burn another provider OAuth state',
  options,
  async (t) => {
    const { redis, state, connection } = await setup(t);
    assert.equal(await consumeOAuthState(redis, 'facebook', state), null);
    assert.deepEqual(await consumeOAuthState(redis, 'youtube', state), connection);
  }
);

test(
  'unbound pre-rollout states and states without an organization are rejected',
  options,
  async (t) => {
    const { redis, state, oauthKey, connection } = await setup(t);
    await redis.del(oauthKey);
    await redis.set(`login:${state}`, connection.codeVerifier, 'EX', 60);
    assert.equal(await consumeOAuthState(redis, 'youtube', state), null);
    await assert.rejects(
      registerOAuthState(redis, 'youtube', state, { ...connection, organizationId: '' }),
      /Missing authorization context/
    );
  }
);

test(
  'expired OAuth state cannot be replayed',
  options,
  async (t) => {
    const { redis, state, oauthKey, connection } = await setup(t);
    await assert.rejects(
      registerOAuthState(redis, 'youtube', state, connection),
      /already exists/
    );
    await redis.command('PEXPIRE', oauthKey, 1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(await consumeOAuthState(redis, 'youtube', state), null);
  }
);

test(
  'page selection is bound to one integration and is consumed atomically',
  options,
  async (t) => {
    const { redis, state } = await setup(t);
    await consumeOAuthState(redis, 'youtube', state);
    const selection = { integrationId: 'oauth_channel', organizationId: 'org_a' };
    await registerPageSelection(redis, state, selection);
    assert.equal(await consumePageSelection(redis, state, 'other_channel'), null);
    const results = await Promise.all([
      consumePageSelection(redis, state, selection.integrationId),
      consumePageSelection(redis, state, selection.integrationId),
    ]);
    assert.deepEqual(results.filter(Boolean), [selection]);
    assert.equal(await consumeOAuthState(redis, 'youtube', state), null);
  }
);

test(
  'real Redis billing lease serializes customers and rejects stale owners',
  options,
  async (t) => {
    const { redis } = await setup(t);
    const second = await connectTestRedis(endpoint);
    t.after(() => second.close());
    const customer = `cus_test_${randomUUID()}`;
    const key = `supdance:stripe:reconcile:${customer}`;
    await withSaasStripeCustomerLease(redis, customer, async (assertLease) => {
      await assertLease();
      await assert.rejects(
        withSaasStripeCustomerLease(second, customer, async () => 'bad'),
        /busy/
      );
      await redis.command('SET', key, 'successor-owner', 'EX', 60);
      await assert.rejects(assertLease(), /lease was lost/);
    });
    assert.equal(await redis.command('GET', key), 'successor-owner');
    await redis.command('DEL', key);
    assert.equal(
      await withSaasStripeCustomerLease(
        second,
        customer,
        async (assertLease) => {
          await assertLease();
          return 'recovered';
        }
      ),
      'recovered'
    );
  }
);
