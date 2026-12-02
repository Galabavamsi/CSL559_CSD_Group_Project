// Street selling (params.streetOn): stock in its last day goes out with a delivery partner, who sells it at a
// discount from a cart round the hub's zone, as a sabzi-wala does, and earns a higher commission on those sales.
// Not in the app or the documents: the team's idea for cutting waste (3 December 2026). Every number is an
// ASSUMPTION in params.ts with a slider.
//
// Book-keeping: units taken out leave the shelf and the books (as a sale would) and sit "on the street cart"
// (phys.street). Each unit sold moves to phys.streetSold. What is not sold goes back on the shelf when the cart
// comes back, unless it is in its last day (or its bin has filled meanwhile): then it is written off as expiry.
import { makeRng, type Rng } from '../core/rng';
import { distanceKm, project } from '../geo/distance';
import { daysLeft, isExpired } from '../rules/expiry';
import { vehicleOf } from '../rules/vehicles';
import type { Agent, Batch, Hub } from '../model/types';
import { assignVehicles, formTrips, leg } from './delivery';
import { DAY, HOUR } from './time';
import type { Sim } from './sim';

interface CartLine { skuId: number; batch: Batch; units: number; binIdx: number }

export function startStreet(s: Sim): void {
  const daily = () => {
    for (const hub of s.hubs) if (hub.p.streetOn && hub.status !== 'closed') tryRound(s, hub, 0);
    s.at((s.day + 1) * DAY + s.p.streetHour * HOUR, daily);
  };
  s.at(s.p.streetHour * HOUR, daily);
}

/** The partner who goes: a free agent, preferring a cart (the rickshaw), then a bicycle, a scooter, an auto. If none
 *  is free, the hub tries again every 15 minutes for an hour. */
function tryRound(s: Sim, hub: Hub, tries: number): void {
  let agent: Agent | null = null;
  for (const kind of [1, 3, 0, 2]) {
    for (const a of hub.agents) if (a.kind === kind && !a.leaving && a.freeSince !== null && (!agent || a.freeSince < agent.freeSince!)) agent = a;
    if (agent) break;
  }
  if (!agent) { if (tries < 4) s.after(15 * 60, () => tryRound(s, hub, tries + 1)); return; }
  const cart = loadCart(s, hub, agent);
  if (!cart.length) return;
  const r = makeRng(s.seed, `street:${hub.id}:${s.day}`);
  agent.freeSince = null; agent.state = 'street';
  const units = cart.reduce((x, l) => x + l.units, 0);
  s.count(hub, 'streetRounds'); s.count(hub, 'streetLoaded', units);
  s.emit('street.round', hub, `agent ${agent.id} takes ${units} last-day units out of ${hub.code} to sell in the street (${vehicleOf(agent.kind).name.toLowerCase()})`);
  // stops spread over the zone, visited in a loop
  const stops: { lat: number; lng: number }[] = [];
  const n = Math.max(1, Math.round(hub.p.streetStops));
  for (let i = 0; i < n; i++) {
    const ang = (2 * Math.PI * (i + r.next() * 0.6)) / n, dist = hub.radiusKm * (0.3 + 0.6 * r.next());
    stops.push({ lat: hub.lat + (dist * Math.sin(ang)) / 111.32, lng: hub.lng + (dist * Math.cos(ang)) / (111.32 * Math.cos((hub.lat * Math.PI) / 180)) });
  }
  const dwell = (hub.p.streetHours * 3600) / n;                    // the round's time, shared between its stops
  const go = (i: number, from: { lat: number; lng: number }) => {
    if (i === n) {
      leg(s, hub, agent!, hub.x, hub.z, distanceKm(from.lat, from.lng, hub.lat, hub.lng), 'returning', () => endRound(s, hub, agent!, cart));
      return;
    }
    const to = stops[i], p = project(to.lat, to.lng);
    leg(s, hub, agent!, p.x, p.z, distanceKm(from.lat, from.lng, to.lat, to.lng), 'street', () => {
      agent!.state = 'street'; agent!.x0 = agent!.x1; agent!.z0 = agent!.z1; agent!.t0 = s.t; agent!.t1 = s.t + dwell;
      sellAtStop(s, hub, cart, r);
      s.at(s.t + dwell, () => go(i + 1, to));
    });
  };
  go(0, hub);
}

/** Take the units within streetDaysLeft days of their use-by (0 = the last day) that no order has a claim on, up to the vehicle's payload: a share of each
 *  (params.streetShare), so the app keeps some to sell at its rescue price. Only units really on the shelf go. */
function loadCart(s: Sim, hub: Hub, agent: Agent): CartLine[] {
  const cart: CartLine[] = [];
  let kg = 0;
  const cap = vehicleOf(agent.kind).payloadKg;
  for (const it of [...hub.items]) {
    if (isExpired(it.batch, s.t) || daysLeft(it.batch, s.t) > hub.p.streetDaysLeft) continue;
    const sku = s.skus[it.skuId];
    let take = Math.floor(Math.min(it.qty - it.promised, it.shelf) * hub.p.streetShare);
    take = Math.min(take, Math.floor(((cap - kg) * 1000) / sku.grams));
    if (take <= 0) continue;
    it.qty -= take; it.shelf -= take; hub.bins[it.binIdx].units -= take;
    hub.levels[it.skuId].onHand -= take; hub.ledger[it.skuId] -= take;
    hub.phys.shelf -= take; hub.phys.street += take;
    kg += (take * sku.grams) / 1000;
    cart.push({ skuId: it.skuId, batch: it.batch, units: take, binIdx: it.binIdx });
    s.checkLow(hub, it.skuId);
  }
  return cart;
}

/** Buyers at a stop: Poisson(streetBuyersPerStop); each buys 1 or 2 units with a chance that rises with the discount. */
function sellAtStop(s: Sim, hub: Hub, cart: CartLine[], r: Rng): void {
  const buyers = r.poisson(hub.p.streetBuyersPerStop * s.p.demandMult);
  const chance = Math.min(1, hub.p.streetBuyChance * (1 + hub.p.streetDiscount));
  for (let b = 0; b < buyers; b++) {
    const left = cart.map((l) => l.units);
    if (!left.some((x) => x > 0) || !r.chance(chance)) continue;
    const line = cart[r.weighted(left)];
    const n = Math.min(line.units, r.chance(0.4) ? 2 : 1);
    const price = s.skus[line.skuId].price * (1 - hub.p.streetDiscount);
    line.units -= n;
    hub.phys.street -= n; hub.phys.streetSold += n;
    s.count(hub, 'streetUnits', n); s.count(hub, 'streetSales', n * price);
    s.count(hub, 'streetCommission', n * price * hub.p.streetCommission);
    s.count(hub, 'kgStreet', (n * s.skus[line.skuId].grams) / 1000);
  }
}

/** Back at the hub: what is left goes back on its shelf if it still has a day to sell and its bin has room;
 *  otherwise (its last day, or no room) it is written off as expiry. */
function endRound(s: Sim, hub: Hub, agent: Agent, cart: CartLine[]): void {
  for (const l of cart) if (l.units > 0) {
    const bin = hub.bins[l.binIdx];
    if (!isExpired(l.batch, s.t) && daysLeft(l.batch, s.t) > 0 && bin.units + l.units <= bin.capacity) {
      s.addStock(hub, l.binIdx, l.skuId, l.batch, l.units);
      hub.phys.street -= l.units; hub.phys.shelf += l.units;
      s.count(hub, 'streetReturned', l.units); s.checkLow(hub, l.skuId);
      l.units = 0; continue;
    }
    const sku = s.skus[l.skuId];
    hub.phys.street -= l.units; hub.phys.removed += l.units;
    s.count(hub, 'streetUnsold', l.units); s.count(hub, 'writeOffExpiry', l.units); s.count(hub, 'expiredUnits', l.units);
    s.count(hub, 'expiredG', l.units * sku.grams); s.count(hub, 'wasteValue', l.units * sku.price);
    l.units = 0;
  }
  agent.state = 'idle'; agent.x0 = agent.x1 = hub.x; agent.z0 = agent.z1 = hub.z;
  s.emit('street.back', hub, `agent ${agent.id} back at ${hub.code} from the street round`);
  if (agent.leaving) { hub.agents = hub.agents.filter((x) => x !== agent); return; }
  agent.freeSince = s.t;
  assignVehicles(hub); formTrips(s, hub);
}
