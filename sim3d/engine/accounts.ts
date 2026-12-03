// The accounts: a profit and loss for the hubs in view, over the report window, from the model's own tallies.
// Income is what customers paid (the app's sales at pack, delivery fees, street sales). Costs are what the hub pays:
// the farmers for what it accepts (so produce that later expires is a cost with no sale), riders by the hour plus
// their street commission, the vehicles and their electricity, the hub's staff, rent and power, payment fees and
// servers. Every rate is a slider in params.ts.
import { makeCtx, type Ctx } from './metrics/registry';
import type { Engine, LevelKey } from './index';
import type { Hub } from './model/types';

export interface AccountLine { label: string; amount: number; note: string; kind: 'income' | 'cost' | 'total' | 'memo' }
export interface Accounts {
  hubs: number; days: number; orders: number;
  lines: AccountLine[];
  profit: number; profitPerOrder: number | null; profitPerHubDay: number;
  contributionPerOrder: number | null; fixedPerHubDay: number; breakEvenOrdersPerHubDay: number | null;
  riderPerDay: number | null; riderPerHour: number | null;
}

/** The sums, from a metrics context (used by the panel, the tiles and the report). */
export function accountsOf(c: Ctx, p: Hub['p'], hubs: number): Accounts {
  const orders = c.d('orders');
  const sales = c.d('revenue'), street = c.d('streetSales'), fees = orders * p.deliveryFeeINR;
  const produce = c.d('farmerPayout');
  const riders = c.d('agentPay'), commission = c.d('streetCommission');
  const vehicles = c.d('vehicleCost'), energy = c.d('energyCost');
  const staff = c.d('staffPay'), fixed = c.d('hubFixed'), it = c.d('itCost');
  const payment = (sales + fees) * p.paymentFeeRate;
  const income = sales + street + fees;
  const costs = produce + riders + commission + vehicles + energy + staff + fixed + payment + it;
  const profit = income - costs;
  const days = Math.max(c.days, 1e-6);
  // Variable with each order: the produce, the payment fee, electricity and street commission. The rest is paid by
  // the hour or the day whatever the orders, so it is what the orders' contributions have to cover.
  const variable = produce + payment + energy + commission;
  const fixedAll = riders + vehicles + staff + fixed + it;
  const contribution = orders > 0 ? (income - variable) / orders : null;
  const fixedPerHubDay = fixedAll / days / Math.max(1, hubs);
  const agentDays = c.d('agentShiftSeconds') / (16 * 3600);
  const L: AccountLine[] = [
    { label: 'Sales through the app', amount: sales, note: 'value of the units packed, at the price each customer paid', kind: 'income' },
    { label: 'Delivery fees', amount: fees, note: `Rs ${p.deliveryFeeINR} an order (the app charges none)`, kind: 'income' },
    { label: 'Street sales', amount: street, note: `last-day stock sold from a cart at ${Math.round(p.streetDiscount * 100)}% off`, kind: 'income' },
    { label: 'Income', amount: income, note: '', kind: 'total' },
    { label: 'Produce bought from farmers', amount: produce, note: 'accepted kg × the farm\'s ask (55% of the selling price for the demo farms)', kind: 'cost' },
    { label: 'Riders\' pay', amount: riders, note: `Rs ${p.agentCostPerHour} an hour on duty`, kind: 'cost' },
    { label: 'Riders\' street commission', amount: commission, note: `${Math.round(p.streetCommission * 100)}% of street sales`, kind: 'cost' },
    { label: 'Vehicles: wear and upkeep', amount: vehicles, note: 'price ÷ life + upkeep, for the hours on duty', kind: 'cost' },
    { label: 'Electricity for vehicles', amount: energy, note: `kWh × Rs ${p.inrPerKWh}`, kind: 'cost' },
    { label: 'Hub staff (pickers, receivers)', amount: staff, note: `Rs ${p.staffCostPerHour} an hour`, kind: 'cost' },
    { label: 'Rent, cold-room power, overheads', amount: fixed, note: `Rs ${p.hubFixedPerDay} a hub a day`, kind: 'cost' },
    { label: 'Payment gateway fees', amount: payment, note: `${(p.paymentFeeRate * 100).toFixed(1)}% of what customers pay through the app`, kind: 'cost' },
    { label: 'Servers and software', amount: it, note: `Rs ${p.itPerHubDay} a hub a day`, kind: 'cost' },
    { label: 'Costs', amount: costs, note: '', kind: 'total' },
    { label: 'Profit', amount: profit, note: 'income − costs', kind: 'total' },
    { label: 'Memo: produce written off', amount: c.d('wasteValue') * 0.55, note: 'expired or damaged units at about what the farm was paid (already inside "produce")', kind: 'memo' },
  ];
  return {
    hubs, days, orders, lines: L, profit,
    profitPerOrder: orders > 0 ? profit / orders : null, profitPerHubDay: profit / days / Math.max(1, hubs),
    contributionPerOrder: contribution, fixedPerHubDay,
    breakEvenOrdersPerHubDay: contribution && contribution > 0 ? fixedPerHubDay / contribution : null,
    riderPerDay: agentDays > 0 ? (riders + commission) / agentDays : null,
    riderPerHour: agentDays > 0 ? (riders + commission) / (agentDays * 16) : null,
  };
}

export function accounts(e: Engine, level: LevelKey): Accounts {
  const hubs = e.hubsOf(level);
  return accountsOf(makeCtx(e.sim, hubs, Infinity), e.sim.p, hubs.length);
}
