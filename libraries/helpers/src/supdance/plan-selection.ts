/** Public selections are hints only. Stripe and server permissions remain authoritative. */
export const SUPDANCE_PLAN_IDS = [
  'STANDARD',
  'TEAM',
  'PRO',
  'ULTIMATE',
] as const;
export type SupdancePlanId = (typeof SUPDANCE_PLAN_IDS)[number];
export type SupdanceBillingPeriod = 'MONTHLY' | 'YEARLY';

export function parseSupdancePlanSelection(params: {
  get: (key: string) => string | null;
}): { plan?: SupdancePlanId; period?: SupdanceBillingPeriod } {
  const plan = params.get('plan');
  const period = params.get('period');
  return {
    ...(SUPDANCE_PLAN_IDS.includes(plan as SupdancePlanId)
      ? { plan: plan as SupdancePlanId }
      : {}),
    ...(period === 'MONTHLY' || period === 'YEARLY' ? { period } : {}),
  };
}

export function supdanceBillingPath(
  plan: SupdancePlanId,
  period: SupdanceBillingPeriod
) {
  const selection = parseSupdancePlanSelection(
    new URLSearchParams({ plan, period })
  );
  if (!selection.plan || !selection.period) {
    throw new Error('Invalid subscription selection');
  }
  return `/billing?${new URLSearchParams(selection).toString()}`;
}

export function supdancePriceDisplay(
  price: { month_price: number; year_price: number },
  period: SupdanceBillingPeriod
) {
  const yearly = period === 'YEARLY';
  return {
    monthly: yearly
      ? (price.year_price / 12).toFixed(2)
      : String(price.month_price),
    total: yearly ? price.year_price : price.month_price,
    saving: price.month_price * 12 - price.year_price,
  };
}
