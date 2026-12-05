import type Stripe from 'stripe';
import { SUPDANCE_PLAN_IDS, type SupdanceBillingPeriod } from '@gitroom/helpers/supdance/plan-selection';
import { pricing } from '../../database/prisma/subscriptions/pricing';

const periods: SupdanceBillingPeriod[] = ['MONTHLY', 'YEARLY'];
const slots = SUPDANCE_PLAN_IDS.flatMap(plan => periods.map(period => ({
  plan, period, lookupKey: (plan + '_' + period).toLowerCase(),
  cents: 100 * (period === 'MONTHLY' ? pricing[plan].month_price : pricing[plan].year_price),
})));

function checkPrice(price: Stripe.Price, slot: typeof slots[number], live: boolean) {
  const product = price.product;
  if (price.livemode !== live) return 'environment';
  if (!price.active || typeof product === 'string' || !('active' in product) || !product.active ||
      product.livemode !== live || product.name.toUpperCase() !== slot.plan) return 'product';
  if (price.currency !== 'usd') return 'currency';
  if (price.billing_scheme !== 'per_unit' || price.transform_quantity || price.custom_unit_amount ||
      price.unit_amount !== slot.cents || Number(price.unit_amount_decimal) !== slot.cents) return 'amount';
  if (price.type !== 'recurring' || price.recurring?.interval !== (slot.period === 'MONTHLY' ? 'month' : 'year') ||
      price.recurring.interval_count !== 1 || price.recurring.usage_type !== 'licensed') return 'interval';
  return 'verified';
}

const readOptions = { timeout: 5000, maxNetworkRetries: 0 };

export async function checkStripeMerchant(stripe: Stripe, env: NodeJS.ProcessEnv = process.env) {
  const keyMode = /^(?:sk|rk)_(test|live)_[a-zA-Z0-9]+$/.exec(env.STRIPE_SECRET_KEY || '')?.[1];
  const mode = env.SUPDANCE_CONFIG_ENVIRONMENT || keyMode;
  const environment = mode || null;
  if (!/^acct_[a-zA-Z0-9]+$/.test(env.STRIPE_ACCOUNT_ID || '')) return { environment, status: 'missing-merchant' };
  const publicMode = /^pk_(test|live)_[a-zA-Z0-9]+$/.exec(env.STRIPE_PUBLISHABLE_KEY || '')?.[1];
  if (!keyMode || keyMode !== mode || publicMode !== mode) return { environment, status: 'environment' };
  try {
    const merchant = await stripe.accounts.retrieve({}, readOptions);
    if (merchant.id !== env.STRIPE_ACCOUNT_ID) return { environment, status: 'wrong-merchant' };
    return {
      environment,
      status: 'verified',
      livePaymentsEnabled: merchant.charges_enabled === true && merchant.payouts_enabled === true,
    };
  } catch {
    return { environment, status: 'merchant-unavailable' };
  }
}

export async function inspectStripeCatalog(stripe: Stripe, env: NodeJS.ProcessEnv = process.env) {
  const { livePaymentsEnabled, ...merchant } = await checkStripeMerchant(stripe, env);
  const rows = slots.map(slot => ({ ...slot, status: 'unchecked', priceId: '', productId: '' }));
  const report = { ...merchant, ready: false, rows };
  if (merchant.status !== 'verified') return report;
  if (merchant.environment === 'live' && !livePaymentsEnabled) {
    report.status = 'merchant-disabled';
    return report;
  }
  try {
    const result = await stripe.prices.list({ active: true, lookup_keys: slots.map(s => s.lookupKey),
      expand: ['data.product'], limit: 100 }, readOptions);
    if (result.has_more) {
      report.status = 'ambiguous-catalog';
      return report;
    }
    for (const row of rows) {
      const matches = result.data.filter(price => price.lookup_key === row.lookupKey);
      if (matches.length !== 1) {
        row.status = matches.length ? 'duplicate' : 'missing';
        continue;
      }
      const price = matches[0];
      row.status = checkPrice(price, row, merchant.environment === 'live');
      row.priceId = price.id;
      row.productId = typeof price.product === 'string' ? price.product : price.product.id;
    }
    for (const plan of SUPDANCE_PLAN_IDS) {
      const pair = rows.filter(row => row.plan === plan);
      if (pair.every(row => row.status === 'verified') && pair[0].productId !== pair[1].productId) {
        pair.forEach(row => { row.status = 'product'; });
      }
    }
    report.ready = rows.every(row => row.status === 'verified');
    report.status = report.ready ? 'verified' : 'invalid-prices';
  } catch {
    report.status = 'merchant-unavailable';
  }
  return report;
}
