import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  bindSupdanceOAuthProvider,
  bindSupdancePageSelection,
  consumeSupdanceOAuthState,
  consumeSupdancePageSelection,
} from '../../libraries/nestjs-libraries/src/integrations/supdance-oauth-state.ts';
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
  const keys = [
    `login:${state}`,
    `organization:${state}`,
    `supdance:oauth:provider:${state}`,
    `supdance:oauth:selection:${state}`,
  ];
  t.after(async () => {
    await redis.command('DEL', ...keys);
    redis.close();
  });
  await redis.set(keys[0], 'synthetic-private-verifier', 'EX', 60);
  await redis.set(keys[1], 'org_a', 'EX', 60);
  await bindSupdanceOAuthProvider(redis, state, 'youtube');
  return { redis, state, keys };
}

test(
  'Redis Lua consumes an OAuth state once across concurrent callbacks',
  options,
  async (t) => {
    const { redis, state } = await setup(t);
    const second = await connectTestRedis(endpoint);
    t.after(() => second.close());
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        consumeSupdanceOAuthState(index % 2 ? second : redis, state, 'youtube')
      )
    );
    assert.deepEqual(results.filter(Boolean), [
      { verifier: 'synthetic-private-verifier', organization: 'org_a' },
    ]);
    assert.equal(await redis.command('GET', `login:${state}`), null);
  }
);

test(
  'wrong provider cannot use or burn another provider OAuth state',
  options,
  async (t) => {
    const { redis, state } = await setup(t);
    assert.equal(
      await consumeSupdanceOAuthState(redis, state, 'facebook'),
      null
    );
    assert.deepEqual(await consumeSupdanceOAuthState(redis, state, 'youtube'), {
      verifier: 'synthetic-private-verifier',
      organization: 'org_a',
    });
  }
);

test(
  'unbound pre-rollout states and states without an organization are rejected',
  options,
  async (t) => {
    const { redis, state, keys } = await setup(t);
    await redis.command('DEL', keys[2]);
    assert.equal(
      await consumeSupdanceOAuthState(redis, state, 'youtube'),
      null
    );
    await bindSupdanceOAuthProvider(redis, state, 'youtube');
    await redis.command('DEL', keys[1]);
    assert.equal(
      await consumeSupdanceOAuthState(redis, state, 'youtube'),
      null
    );
  }
);

test(
  'expired OAuth verifier cannot be replayed while other context survives',
  options,
  async (t) => {
    const { redis, state, keys } = await setup(t);
    await redis.command('PEXPIRE', keys[0], 1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(
      await consumeSupdanceOAuthState(redis, state, 'youtube'),
      null
    );
  }
);

test(
  'page selection is bound to one integration and is consumed atomically',
  options,
  async (t) => {
    const { redis, state } = await setup(t);
    await consumeSupdanceOAuthState(redis, state, 'youtube');
    await bindSupdancePageSelection(
      redis,
      state,
      'channel_created_by_this_oauth'
    );
    assert.equal(
      await consumeSupdancePageSelection(redis, state, 'some_other_channel'),
      null
    );
    const results = await Promise.all([
      consumeSupdancePageSelection(
        redis,
        state,
        'channel_created_by_this_oauth'
      ),
      consumeSupdancePageSelection(
        redis,
        state,
        'channel_created_by_this_oauth'
      ),
    ]);
    assert.deepEqual(results.filter(Boolean), ['org_a']);
    assert.equal(
      await consumeSupdanceOAuthState(redis, state, 'youtube'),
      null
    );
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
