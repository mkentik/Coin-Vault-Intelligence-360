import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {contribution, business, trialCostPerSubscriber} from '../public/assets/profit.mjs';

const plan = {monthly_cents: 1240, annual_cents: 12400, monthly_credits: 100};
const a = {vat_pct: 24, card_pct: 2, card_fixed: 0.25, billing_pct: 1, ai_per_credit: 0.01, credit_use_pct: 50, data: 0.1, other: 0.2, refund_pct: 10};
const close = (x, y) => assert.ok(Math.abs(x - y) < 0.005, `${x} != ${y}`);

test('contribution subtracts VAT, fees, AI, data, refunds and other variable costs', () => {
  const r = contribution(plan, a, 'monthly');
  close(r.net, 10);                       // 12.40 without 24% VAT
  close(r.fees, 12.4 * 0.03 + 0.25);
  close(r.ai, 0.5);
  close(r.refunds, 1);
  close(r.contribution, 10 - 0.622 - 0.5 - 1 - 0.1 - 0.2);
});

test('an annual plan pays the fixed card fee once a year', () => {
  const r = contribution(plan, a, 'annual');
  close(r.net, 124 / 1.24 / 12);
  close(r.fees, 124 * 0.03 / 12 + 0.25 / 12);
});

test('trial cost per subscriber includes trials that never convert', () => {
  close(trialCostPerSubscriber(0.03, 5), 0.6);
  assert.equal(trialCostPerSubscriber(0.03, 0), Infinity);
});

test('business result subtracts fixed costs, so positive contribution can still lose money', () => {
  const r = business({subscribers: 10, contributionEach: 5, fixed: 300, trialEach: 1, churn_pct: 10});
  close(r.result, 10 * 5 - 10 * 0.1 * 1 - 300);
  assert.equal(r.breakEven, Math.ceil(300 / (5 - 0.1)));
  assert.equal(business({subscribers: 10, contributionEach: -1, fixed: 0, trialEach: 0, churn_pct: 0}).breakEven, null);
});

test('the router calculators are the same file as the site calculators', () => {
  assert.equal(readFileSync('supabase/functions/ai/valuation.mjs', 'utf8'), readFileSync('public/assets/valuation.mjs', 'utf8'));
});
