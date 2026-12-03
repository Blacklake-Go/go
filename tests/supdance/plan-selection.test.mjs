import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseSupdancePlanSelection,
  supdanceBillingPath,
  supdancePriceDisplay,
  SUPDANCE_PLAN_IDS,
} from '../../libraries/helpers/src/supdance/plan-selection.ts';
import { pricing } from '../../libraries/nestjs-libraries/src/database/prisma/subscriptions/pricing.ts';

test('all paid plans preserve the selected period without accepting arbitrary tiers', () => {
  for (const plan of SUPDANCE_PLAN_IDS) {
    for (const period of ['MONTHLY', 'YEARLY']) {
      const path = supdanceBillingPath(plan, period);
      const url = new URL(path, 'https://go.supdance.com');
      assert.equal(url.pathname, '/billing');
      assert.equal(url.origin, 'https://go.supdance.com');
      assert.deepEqual(parseSupdancePlanSelection(url.searchParams), {
        plan,
        period,
      });
    }
  }
});

test('URL input cannot select a free/unknown tier or inject a destination', () => {
  for (const plan of [
    'FREE',
    'PRO&returnUrl=https://evil.example',
    '//evil.example',
    'constructor',
    'pro',
    '',
  ]) {
    assert.equal(
      parseSupdancePlanSelection(new URLSearchParams({ plan })).plan,
      undefined
    );
    assert.throws(
      () => supdanceBillingPath(plan, 'MONTHLY'),
      /Invalid subscription selection/
    );
  }
});

test('invalid periods do not silently become a paid annual selection', () => {
  for (const period of [
    'yearly',
    'LIFETIME',
    'YEARLY&price=0',
    '//evil.example',
    '',
  ]) {
    assert.deepEqual(
      parseSupdancePlanSelection(new URLSearchParams({ plan: 'TEAM', period })),
      { plan: 'TEAM' }
    );
    assert.throws(
      () => supdanceBillingPath('TEAM', period),
      /Invalid subscription selection/
    );
  }
});

test('yearly totals come from the same catalog as checkout, not rounded monthly marketing prices', () => {
  const expected = {
    STANDARD: [278, '23.17'],
    TEAM: [374, '31.17'],
    PRO: [470, '39.17'],
    ULTIMATE: [950, '79.17'],
  };
  for (const plan of SUPDANCE_PLAN_IDS) {
    const display = supdancePriceDisplay(pricing[plan], 'YEARLY');
    assert.equal(display.total, expected[plan][0]);
    assert.equal(display.monthly, expected[plan][1]);
    assert.equal(
      display.saving,
      pricing[plan].month_price * 12 - pricing[plan].year_price
    );
  }
});

test('monthly prices and channel quotas match the checked upstream baseline', () => {
  assert.deepEqual(
    SUPDANCE_PLAN_IDS.map(
      (plan) => supdancePriceDisplay(pricing[plan], 'MONTHLY').total
    ),
    [29, 39, 49, 99]
  );
  assert.deepEqual(
    SUPDANCE_PLAN_IDS.map((plan) => pricing[plan].channel),
    [5, 10, 30, 100]
  );
});
