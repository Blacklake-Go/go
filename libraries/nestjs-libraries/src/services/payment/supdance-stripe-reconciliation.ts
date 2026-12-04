import { randomUUID } from 'node:crypto';

export interface SaasStripeSubscription {
  id: string;
  customer: string | { id: string };
  created: number;
  status: string;
  cancel_at: number | null;
  metadata: Record<string, string>;
}

export interface SaasStripeGrant {
  subscriptionId: string;
  identifier: string;
  billing: 'STANDARD' | 'TEAM' | 'PRO' | 'ULTIMATE';
  period: 'MONTHLY' | 'YEARLY';
  trialing: boolean;
  cancelAt: number | null;
  startedAt: Date;
}

const paidTiers = ['STANDARD', 'TEAM', 'PRO', 'ULTIMATE'];

function belongsToSaasCustomer(
  customerId: string,
  subscription: SaasStripeSubscription
) {
  const customer =
    typeof subscription.customer === 'string'
      ? subscription.customer
      : subscription.customer?.id;
  return (
    customer === customerId && subscription.metadata?.service === 'gitroom'
  );
}

/** An unpaid or incomplete subscription can still charge; it must be managed. */
export function hasSaasStripeSubscriptionToManage(
  customerId: string,
  subscriptions: SaasStripeSubscription[]
) {
  return manageableSaasStripeSubscriptions(customerId, subscriptions).length > 0;
}

export function manageableSaasStripeSubscriptions<T extends SaasStripeSubscription>(
  customerId: string,
  subscriptions: T[]
): T[] {
  return subscriptions.filter(
    (subscription) =>
      belongsToSaasCustomer(customerId, subscription) &&
      !['canceled', 'incomplete_expired'].includes(subscription.status)
  );
}

export async function loadSaasStripeSubscriptions<
  T extends SaasStripeSubscription
>(
  listPage: (
    startingAfter?: string
  ) => Promise<{ data: T[]; has_more: boolean }>
): Promise<T[]> {
  const subscriptions: T[] = [];
  let startingAfter: string | undefined;
  for (;;) {
    const page = await listPage(startingAfter);
    subscriptions.push(...page.data);
    if (!page.has_more) return subscriptions;
    const last = page.data[page.data.length - 1]?.id;
    if (!last || last === startingAfter) {
      throw new Error('Stripe subscription pagination did not advance');
    }
    startingAfter = last;
  }
}

/** A missing local entitlement does not mean the customer has no Stripe debt. */
export async function createSaasStripeCheckout<TCheckout, TManage>(input: {
  customerId: string;
  loadSubscriptions: () => Promise<SaasStripeSubscription[]>;
  assertAvailable: () => void | Promise<void>;
  createCheckout: () => Promise<TCheckout>;
  manageExisting: () => Promise<TManage>;
  expirePending?: () => Promise<void>;
}): Promise<TCheckout | TManage> {
  const hasSubscription = async () =>
    hasSaasStripeSubscriptionToManage(
      input.customerId,
      await input.loadSubscriptions()
    );
  if (await hasSubscription()) {
    return input.manageExisting();
  }
  await input.assertAvailable();
  if (input.expirePending) {
    await input.expirePending();
    if (await hasSubscription()) return input.manageExisting();
  }
  return input.createCheckout();
}

export function currentSaasStripeSubscriptions(
  customerId: string,
  subscriptions: SaasStripeSubscription[]
): SaasStripeSubscription[] {
  return subscriptions
    .filter((subscription) => {
      return (
        belongsToSaasCustomer(customerId, subscription) &&
        ['active', 'trialing'].includes(subscription.status) &&
        paidTiers.includes(subscription.metadata?.billing) &&
        ['MONTHLY', 'YEARLY'].includes(subscription.metadata?.period) &&
        !!subscription.metadata?.uniqueId?.trim()
      );
    })
    .sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
}

/**
 * Event payloads are deliberately not an input. Stripe does not guarantee
 * event order: each signed notification asks for a fresh authoritative view.
 * past_due / unpaid / paused immediately lose paid access; there is no grace
 * period. Cancelling at period end remains active until Stripe ends it.
 */
export async function reconcileSaasStripeCustomer(input: {
  customerId: string;
  loadSubscriptions: () => Promise<SaasStripeSubscription[]>;
  assertLease: () => Promise<void>;
  cancelDuplicate: (subscriptionId: string) => Promise<void>;
  grant: (grant: SaasStripeGrant) => Promise<unknown>;
  revoke: () => Promise<unknown>;
}): Promise<{ active: boolean; subscriptionId?: string }> {
  let current = currentSaasStripeSubscriptions(
    input.customerId,
    await input.loadSubscriptions()
  );

  // Preserve upstream's one-live-subscription policy, but never prefer an
  // unpaid subscription over one that is actually active.
  if (current.length > 1) {
    for (const duplicate of current.slice(1)) {
      await input.assertLease();
      await input.cancelDuplicate(duplicate.id);
    }
    current = currentSaasStripeSubscriptions(
      input.customerId,
      await input.loadSubscriptions()
    );
    if (current.length > 1) {
      throw new Error('Stripe subscription reconciliation must be retried');
    }
  }

  await input.assertLease();
  const subscription = current[0];
  if (!subscription) {
    await input.revoke();
    return { active: false };
  }

  await input.grant({
    subscriptionId: subscription.id,
    identifier: subscription.metadata.uniqueId,
    billing: subscription.metadata.billing as SaasStripeGrant['billing'],
    period: subscription.metadata.period as SaasStripeGrant['period'],
    trialing: subscription.status === 'trialing',
    cancelAt: subscription.cancel_at,
    startedAt: new Date(subscription.created * 1000),
  });
  return { active: true, subscriptionId: subscription.id };
}

export interface SaasBillingRedis {
  set(
    key: string,
    value: string,
    expiry: 'PX',
    duration: number,
    condition: 'NX'
  ): Promise<unknown>;
  eval(
    script: string,
    keys: number,
    ...args: (string | number)[]
  ): Promise<unknown>;
}

const renewLease = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('PEXPIRE', KEYS[1], ARGV[2])
  end
  return 0
`;
const releaseLease = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
  end
  return 0
`;

/** Serialize webhook reconciliation across backend replicas, not just a process. */
export async function withSaasStripeCustomerLease<T>(
  redis: SaasBillingRedis,
  customerId: string,
  work: (assertLease: () => Promise<void>) => Promise<T>,
  scope: 'reconcile' | 'checkout' = 'reconcile'
): Promise<T> {
  const key = `supdance:stripe:${scope}:${customerId}`;
  const owner = randomUUID();
  const ttl = 120_000;
  if ((await redis.set(key, owner, 'PX', ttl, 'NX')) !== 'OK') {
    // Throwing makes the HTTP request fail, so Stripe retries instead of
    // acknowledging a notification that has not been reconciled.
    throw new Error(`Stripe subscription ${scope} is busy; retry required`);
  }
  let lost = false;
  const assertLease = async () => {
    if (lost || (await redis.eval(renewLease, 1, key, owner, ttl)) !== 1) {
      lost = true;
      throw new Error(`Stripe subscription ${scope} lease was lost`);
    }
  };
  const heartbeat = setInterval(() => {
    assertLease().catch(() => {
      lost = true;
    });
  }, 30_000);
  heartbeat.unref();

  try {
    return await work(assertLease);
  } finally {
    clearInterval(heartbeat);
    // A delayed worker must never release the lease of its successor.
    await redis.eval(releaseLease, 1, key, owner).catch(() => undefined);
  }
}
