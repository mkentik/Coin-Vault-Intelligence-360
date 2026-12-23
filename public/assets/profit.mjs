// Contribution margin and projections. Pure arithmetic on stated assumptions: no forecast, no live price.
// Amounts are EUR. "net" is the price without VAT.

export function contribution(plan, a, period = 'monthly') {
  const months = period === 'annual' ? 12 : 1;
  const charge = (period === 'annual' ? plan.annual_cents : plan.monthly_cents) / 100;
  const gross = charge / months;
  const net = gross / (1 + a.vat_pct / 100);
  const fees = gross * (a.card_pct + a.billing_pct) / 100 + a.card_fixed / months;
  const ai = plan.monthly_credits * a.credit_use_pct / 100 * a.ai_per_credit;
  const refunds = net * a.refund_pct / 100;
  return {gross, net, fees, ai, refunds, data: a.data, other: a.other,
    contribution: net - fees - ai - refunds - a.data - a.other};
}

// Cost of all trials divided over the ones that become subscribers.
export const trialCostPerSubscriber = (trialCost, conversion_pct) => conversion_pct > 0 ? trialCost * 100 / conversion_pct : Infinity;

// One month. New trial cost is paid for the subscribers that replace the ones who left (churn).
export function business({subscribers, contributionEach, fixed, trialEach, churn_pct}) {
  const each = contributionEach - (churn_pct ? churn_pct / 100 * trialEach : 0);
  return {result: subscribers * each - fixed, breakEven: each > 0 ? Math.ceil(fixed / each) : null};
}

// Editable starting assumptions. None is verified for this business; see docs/PHASE3-FINANCIAL-SIMULATION.md.
export const ASSUMPTIONS = {vat_pct: 24, card_pct: 1.5, card_fixed: 0.25, billing_pct: 0.7, ai_per_credit: 0.0022,
  credit_use_pct: 100, data: 0, other: 0.30, refund_pct: 3, trial_cost: 0.03, conversion_pct: 5, churn_pct: 8, fixed: 150};
