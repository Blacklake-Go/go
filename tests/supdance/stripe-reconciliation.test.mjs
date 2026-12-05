import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSaasStripeCheckout,
  loadSaasStripeSubscriptions,
  reconcileSaasStripeCustomer,
  withSaasStripeCustomerLease,
} from '../../libraries/nestjs-libraries/src/services/payment/supdance-stripe-reconciliation.ts';

const subscription = (changes = {}) => ({
  id: 'sub_first',
  customer: 'cus_a',
  created: 10,
  status: 'active',
  cancel_at: null,
  metadata: {
    service: 'gitroom',
    billing: 'PRO',
    period: 'MONTHLY',
    uniqueId: 'synthetic-checkout',
  },
  ...changes,
});

function harness(initial) {
  let current = initial;
  let granted = null;
  let revocations = 0;
  const canceled = [];
  return {
    setCurrent: (next) => {
      current = next;
    },
    get granted() {
      return granted;
    },
    get revocations() {
      return revocations;
    },
    canceled,
    input: {
      customerId: 'cus_a',
      loadSubscriptions: async () => current,
      assertLease: async () => {},
      cancelDuplicate: async (id) => {
        canceled.push(id);
        current = current.map((item) =>
          item.id === id ? { ...item, status: 'canceled' } : item
        );
      },
      grant: async (grant) => {
        granted = grant;
      },
      revoke: async () => {
        granted = null;
        revocations += 1;
      },
    },
  };
}

test('only active and trialing grant a paid entitlement', async () => {
  for (const status of ['active', 'trialing']) {
    const h = harness([subscription({ status })]);
    const result = await reconcileSaasStripeCustomer(h.input);
    assert.equal(result.active, true);
    assert.equal(h.granted.trialing, status === 'trialing');
    assert.equal(h.revocations, 0);
  }
});

test('past_due, unpaid, paused, incomplete and canceled immediately revoke', async () => {
  for (const status of [
    'past_due',
    'unpaid',
    'paused',
    'incomplete',
    'incomplete_expired',
    'canceled',
  ]) {
    const h = harness([subscription({ status })]);
    const result = await reconcileSaasStripeCustomer(h.input);
    assert.equal(result.active, false, status);
    assert.equal(h.granted, null, status);
    assert.equal(h.revocations, 1, status);
  }
});

test('a delayed created/updated event cannot restore a now-unpaid subscription', async () => {
  const h = harness([subscription()]);
  await reconcileSaasStripeCustomer(h.input);
  assert.equal(h.granted.billing, 'PRO');
  h.setCurrent([subscription({ status: 'past_due' })]);
  // Both a current payment-failure notification and a delayed old created
  // notification use the authoritative current state, never the event status.
  await reconcileSaasStripeCustomer(h.input);
  await reconcileSaasStripeCustomer(h.input);
  assert.equal(h.granted, null);
});

test('a delayed deletion of an old subscription preserves its active replacement', async () => {
  const h = harness([
    subscription({ status: 'canceled' }),
    subscription({ id: 'sub_replacement', created: 20 }),
  ]);
  await reconcileSaasStripeCustomer(h.input);
  assert.equal(h.granted.subscriptionId, 'sub_replacement');
  assert.equal(h.revocations, 0);
});

test('restoring the same subscription preserves the original monthly quota anchor', async () => {
  const h = harness([subscription({ created: 1_700_000_000 })]);
  await reconcileSaasStripeCustomer(h.input);
  const firstStart = h.granted.startedAt.getTime();
  h.setCurrent([subscription({ created: 1_700_000_000, status: 'past_due' })]);
  await reconcileSaasStripeCustomer(h.input);
  assert.equal(h.granted, null);
  h.setCurrent([subscription({ created: 1_700_000_000 })]);
  await reconcileSaasStripeCustomer(h.input);
  assert.equal(h.granted.startedAt.getTime(), firstStart);
  assert.equal(firstStart, 1_700_000_000_000);
});

test('a missing local entitlement cannot create another checkout while Stripe can still charge', async () => {
  for (const status of [
    'active',
    'trialing',
    'past_due',
    'unpaid',
    'paused',
    'incomplete',
  ]) {
    let checkouts = 0;
    let portals = 0;
    const result = await createSaasStripeCheckout({
      customerId: 'cus_a',
      loadSubscriptions: async () => [subscription({ status })],
      assertAvailable: () => {},
      createCheckout: async () => {
        checkouts += 1;
        return { url: 'checkout' };
      },
      manageExisting: async () => {
        portals += 1;
        return { portal: 'billing' };
      },
    });
    assert.deepEqual(result, { portal: 'billing' }, status);
    assert.equal(checkouts, 0, status);
    assert.equal(portals, 1, status);
  }
});

test('checkout rechecks Stripe after expiring a prior session', async () => {
  let completed = false;
  let created = false;
  const result = await createSaasStripeCheckout({
    customerId: 'cus_a',
    loadSubscriptions: async () => (completed ? [subscription()] : []),
    assertAvailable: () => {},
    expirePending: async () => {
      completed = true;
    },
    createCheckout: async () => {
      created = true;
    },
    manageExisting: async () => 'portal',
  });
  assert.equal(result, 'portal');
  assert.equal(created, false);
});

test('an uncertain expiration cannot start a replacement checkout', async () => {
  let created = false;
  await assert.rejects(
    createSaasStripeCheckout({
      customerId: 'cus_a',
      loadSubscriptions: async () => [],
      assertAvailable: () => {},
      expirePending: async () => {
        throw new Error('Session is no longer open');
      },
      createCheckout: async () => {
        created = true;
      },
      manageExisting: async () => 'portal',
    }),
    /Session is no longer open/
  );
  assert.equal(created, false);
});

test('ended subscriptions permit a new checkout; another customer or service does not block it', async () => {
  let checkouts = 0;
  const result = await createSaasStripeCheckout({
    customerId: 'cus_a',
    assertAvailable: () => {},
    loadSubscriptions: async () => [
      subscription({ status: 'canceled' }),
      subscription({ status: 'incomplete_expired' }),
      subscription({ customer: 'cus_other', status: 'past_due' }),
      subscription({
        metadata: { service: 'another-product' },
        status: 'active',
      }),
    ],
    createCheckout: async () => {
      checkouts += 1;
      return { url: 'checkout' };
    },
    manageExisting: async () =>
      assert.fail('No pending service subscription exists'),
  });
  assert.deepEqual(result, { url: 'checkout' });
  assert.equal(checkouts, 1);
});

test('checkout eligibility reads later Stripe pages and fails closed on broken pagination', async () => {
  const cursors = [];
  const loadSubscriptions = () =>
    loadSaasStripeSubscriptions(async (cursor) => {
      cursors.push(cursor);
      return cursor
        ? {
            data: [subscription({ id: 'sub_debt', status: 'past_due' })],
            has_more: false,
          }
        : { data: [subscription({ status: 'canceled' })], has_more: true };
    });
  const result = await createSaasStripeCheckout({
    customerId: 'cus_a',
    loadSubscriptions,
    assertAvailable: () => {},
    createCheckout: async () =>
      assert.fail('A later page contains a pending subscription'),
    manageExisting: async () => ({ portal: 'billing' }),
  });
  assert.deepEqual(cursors, [undefined, 'sub_first']);
  assert.deepEqual(result, { portal: 'billing' });
  await assert.rejects(
    createSaasStripeCheckout({
      customerId: 'cus_a',
      assertAvailable: () => {},
      loadSubscriptions: () =>
        loadSaasStripeSubscriptions(async () => ({ data: [], has_more: true })),
      createCheckout: async () =>
        assert.fail('A failed lookup must not allow checkout'),
      manageExisting: async () =>
        assert.fail('A failed lookup must not infer a subscription'),
    }),
    /pagination did not advance/
  );
});

test('pausing new sales preserves existing billing management but rejects new checkout', async () => {
  const noChannels = new Error('No connectable channels');
  let checks = 0;
  const input = {
    customerId: 'cus_a',
    assertAvailable: () => {
      checks += 1;
      throw noChannels;
    },
    createCheckout: async () => assert.fail('New sales are paused'),
    manageExisting: async () => ({ portal: 'billing' }),
  };
  assert.deepEqual(
    await createSaasStripeCheckout({
      ...input,
      loadSubscriptions: async () => [subscription({ status: 'past_due' })],
    }),
    { portal: 'billing' }
  );
  assert.equal(checks, 0, 'the existing subscription remains manageable');
  await assert.rejects(
    createSaasStripeCheckout({
      ...input,
      loadSubscriptions: async () => [],
    }),
    noChannels
  );
  assert.equal(checks, 1);
});

test('cancel-at-period-end keeps access until Stripe ends the subscription', async () => {
  const h = harness([subscription({ cancel_at: 2_000_000_000 })]);
  await reconcileSaasStripeCustomer(h.input);
  assert.equal(h.granted.cancelAt, 2_000_000_000);
  assert.equal(h.revocations, 0);
});

test('duplicate notifications reapply the same entitlement without cumulative grants', async () => {
  const h = harness([subscription()]);
  const first = await reconcileSaasStripeCustomer(h.input);
  const expected = { ...h.granted };
  const second = await reconcileSaasStripeCustomer(h.input);
  assert.deepEqual(first, second);
  assert.deepEqual(h.granted, expected);
  assert.deepEqual(h.canceled, []);
});

test('another customer, another product or invalid metadata cannot grant access', async () => {
  const invalid = [
    subscription({ customer: 'cus_somebody_else' }),
    subscription({
      metadata: { ...subscription().metadata, service: 'another-product' },
    }),
    subscription({ metadata: { ...subscription().metadata, billing: 'FREE' } }),
    subscription({
      metadata: { ...subscription().metadata, period: 'WEEKLY' },
    }),
    subscription({ metadata: { ...subscription().metadata, uniqueId: '' } }),
  ];
  for (const item of invalid) {
    const h = harness([item]);
    await reconcileSaasStripeCustomer(h.input);
    assert.equal(h.granted, null);
    assert.equal(h.revocations, 1);
  }
});

test('duplicate paid subscriptions preserve the oldest eligible one and refetch after cancel', async () => {
  const h = harness([
    subscription({ id: 'sub_newer', created: 20 }),
    subscription({ id: 'sub_oldest' }),
    subscription({ id: 'sub_older_unpaid', created: 1, status: 'past_due' }),
  ]);
  await reconcileSaasStripeCustomer(h.input);
  assert.deepEqual(h.canceled, ['sub_newer']);
  assert.equal(h.granted.subscriptionId, 'sub_oldest');
});

test('Stripe retrieval, cancellation and database write errors require retry', async () => {
  const failure = new Error('temporary failure');
  const h = harness([subscription()]);
  await assert.rejects(
    reconcileSaasStripeCustomer({
      ...h.input,
      loadSubscriptions: async () => {
        throw failure;
      },
    }),
    failure
  );
  assert.equal(h.revocations, 0);
  await assert.rejects(
    reconcileSaasStripeCustomer({
      ...h.input,
      grant: async () => {
        throw failure;
      },
    }),
    failure
  );
  h.setCurrent([
    subscription(),
    subscription({ id: 'sub_duplicate', created: 20 }),
  ]);
  await assert.rejects(
    reconcileSaasStripeCustomer({
      ...h.input,
      cancelDuplicate: async () => {
        throw failure;
      },
    }),
    failure
  );
});

class LeaseRedis {
  values = new Map();
  async set(key, owner) {
    if (this.values.has(key)) return null;
    this.values.set(key, owner);
    return 'OK';
  }
  async eval(script, _keys, key, owner) {
    if (this.values.get(key) !== owner) return 0;
    if (script.includes("redis.call('DEL'")) this.values.delete(key);
    return 1;
  }
}

test('concurrent notifications for one customer cannot overwrite each other', async () => {
  const redis = new LeaseRedis();
  let release;
  let entered;
  const ready = new Promise((resolve) => {
    entered = resolve;
  });
  const hold = new Promise((resolve) => {
    release = resolve;
  });
  const first = withSaasStripeCustomerLease(
    redis,
    'cus_a',
    async (assertLease) => {
      entered();
      await hold;
      await assertLease();
      return 'first';
    }
  );
  await ready;
  await assert.rejects(
    withSaasStripeCustomerLease(redis, 'cus_a', async () => 'second'),
    /busy/
  );
  assert.equal(
    await withSaasStripeCustomerLease(
      redis,
      'cus_b',
      async () => 'independent'
    ),
    'independent'
  );
  release();
  assert.equal(await first, 'first');
  assert.equal(
    await withSaasStripeCustomerLease(redis, 'cus_a', async () => 'retry'),
    'retry'
  );
});

test('a lost lease prevents stale writes and cannot delete a successor lease', async () => {
  const redis = new LeaseRedis();
  const key = 'supdance:stripe:reconcile:cus_a';
  let written = false;
  await assert.rejects(
    withSaasStripeCustomerLease(redis, 'cus_a', async (assertLease) => {
      redis.values.set(key, 'successor');
      await assertLease();
      written = true;
    }),
    /lease was lost/
  );
  assert.equal(written, false);
  assert.equal(redis.values.get(key), 'successor');
});

test('a failed reconciliation releases its lock so a redelivery can succeed', async () => {
  const redis = new LeaseRedis();
  await assert.rejects(
    withSaasStripeCustomerLease(redis, 'cus_a', async () => {
      throw new Error('DB unavailable');
    })
  );
  assert.equal(
    await withSaasStripeCustomerLease(redis, 'cus_a', async () => 'recovered'),
    'recovered'
  );
});
