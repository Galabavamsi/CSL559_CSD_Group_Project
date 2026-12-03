// Flow D: delivery and pooling (SIM_SPEC 3.4). Packed orders leave the hub in trips; each is handed over against
// the customer's four-digit code. Rules from app/modules/delivery/service.py; times and movement are the
// simulator's (the code has no travel), set by the ASSUMPTIONS in params.ts.
import { distanceKm } from '../geo/distance';
import { due } from '../rules/pooling';
import { chargeMinutes, KIND_KEY, loadWithin, planRoute, rangeKm, speedKmh, vehicleOf } from '../rules/vehicles';
import { doorCode } from '../rules/doorcode';
import type { Agent, Hub, Order, Trip } from '../model/types';
import { DAY, HOUR } from './time';
import { resumeBlockedPackers } from './picking';
import type { Sim } from './sim';
import { delivered as householdDelivered } from './households';

export function startDelivery(s: Sim): void {
  // The trip timer: forms what is due at every hub with a free agent (delivery/service.py:151-156; config.py:165).
  s.every(() => s.p.deliveryCheckS, () => { for (const hub of s.hubs) if (hub.waiting.length) formTrips(s, hub); });
  // Every vehicle is charged overnight at the hub and starts the day full (ASSUMPTION).
  const morning = () => {
    for (const hub of s.hubs) for (const a of hub.agents) if (!a.trip && a.state !== 'charging') a.kmLeft = fullKm(hub, a.kind);
    s.at((s.day + 1) * DAY + 6 * HOUR - 60, morning);
  };
  s.at(6 * HOUR - 60, morning);
}

/** Road km on a full charge for a vehicle of this kind at this hub (the hub's main vehicle when no kind is given). */
export function fullKm(hub: Hub, kind = hub.p.vehicleKind): number { return rangeKm(vehicleOf(kind), hub.p.batteryHealth); }

/** The vehicles a hub's agents should ride: params.fleetAuto on autos, fleetCart on carts, fleetBike on bicycles, the
 *  rest on the main vehicle (vehicleKind). Never more than there are agents. */
export function fleetPlan(hub: Hub, n: number): number[] {
  const out: number[] = [];
  for (const [kind, count] of [[2, hub.p.fleetAuto], [1, hub.p.fleetCart], [3, hub.p.fleetBike]] as [number, number][])
    for (let i = 0; i < Math.round(count) && out.length < n; i++) out.push(kind);
  while (out.length < n) out.push(Math.round(hub.p.vehicleKind));
  return out;
}
/** Give each agent the vehicle the plan asks for. An agent out on a trip or on charge keeps its vehicle until it is
 *  back at the hub (this runs again then). */
export function assignVehicles(hub: Hub): void {
  const staying = hub.agents.filter((a) => !a.leaving);
  const want = new Map<number, number>(), have = new Map<number, number>();
  for (const k of fleetPlan(hub, staying.length)) want.set(k, (want.get(k) ?? 0) + 1);
  for (const a of staying) have.set(a.kind, (have.get(a.kind) ?? 0) + 1);
  const spare: Agent[] = [];
  for (const a of staying) if ((have.get(a.kind) ?? 0) > (want.get(a.kind) ?? 0) && !a.trip && a.state !== 'charging') { have.set(a.kind, have.get(a.kind)! - 1); spare.push(a); }
  for (const [k, n] of want) while ((have.get(k) ?? 0) < n && spare.length) { const a = spare.pop()!; a.kind = k; a.kmLeft = fullKm(hub, k); have.set(k, (have.get(k) ?? 0) + 1); }
}

export function resizeAgents(s: Sim, hub: Hub): void {
  const want = Math.round(hub.p.agents);
  const staying = hub.agents.filter((a) => !a.leaving);
  for (let i = staying.length; i < want; i++) {
    const back = hub.agents.find((a) => a.leaving);
    if (back) { back.leaving = false; continue; }
    hub.agents.push({ id: ++s.ids.staff, hubId: hub.id, onDuty: true, freeSince: s.t, trip: null, leaving: false,
      x0: hub.x, z0: hub.z, x1: hub.x, z1: hub.z, t0: s.t, t1: s.t, state: 'idle', kmLeft: fullKm(hub), kind: Math.round(hub.p.vehicleKind) });
  }
  for (let i = staying.length - 1; i >= want; i--) staying[i].leaving = true;
  hub.agents = hub.agents.filter((a) => !(a.leaving && a.trip === null && a.state !== 'street' && a.state !== 'charging'));
  assignVehicles(hub);
}

/** Which free agent takes the next trip. With one kind of vehicle on duty this is the code's rule: the agent free
 *  longest (delivery/service.py:103-119). With a mixed fleet: the smallest vehicle that can take every order waiting,
 *  so a bicycle or scooter takes a small round and the auto the big one; if none can take them all, the vehicle that
 *  takes the most. A bicycle takes only a round up to bikeMaxTripKm while a motor vehicle is on duty. Between agents
 *  on the same vehicle, the one free longest. */
function chooseAgent(hub: Hub, queue: Order[], roadFactor: number): { agent: Agent; load: Order[]; stops: Order[]; km: number } | null {
  const longest = new Map<number, Agent>();
  for (const a of hub.agents) {
    if (!a.onDuty || a.leaving || a.freeSince === null) continue;
    const b = longest.get(a.kind);
    if (!b || a.freeSince < b.freeSince! || (a.freeSince === b.freeSince && a.id < b.id)) longest.set(a.kind, a);
  }
  if (!longest.size) return null;
  const plan = (a: Agent) => {
    const v = vehicleOf(a.kind);
    const load = loadWithin(hub, queue, Math.round(v.maxStops || hub.p.tripMaxOrders), v.payloadKg);
    return { agent: a, load, ...planRoute(hub, load, roadFactor) };
  };
  const motor = hub.agents.some((a) => !a.leaving && a.kind !== 3);
  if (longest.size === 1) {
    const p = plan([...longest.values()][0]);
    return p.agent.kind === 3 && motor && p.km > hub.p.bikeMaxTripKm ? null : p;   // a long round waits for a motor vehicle
  }
  const kinds = [...longest.keys()].sort((x, y) => vehicleOf(x).payloadKg - vehicleOf(y).payloadKg);
  let most: ReturnType<typeof plan> | null = null;
  for (const k of kinds) {
    const p = plan(longest.get(k)!);
    if (k === 3 && motor && p.km > hub.p.bikeMaxTripKm) continue;
    if (p.load.length === queue.length) return p;
    if (!most || p.load.length > most.load.length) most = p;
  }
  return most;
}

/** Form every trip that is due at this hub and has an agent to take it. Called when an order is packed, when an
 *  agent comes on duty or finishes a trip, and on the timer. Source: delivery/service.py:122-148. */
export function formTrips(s: Sim, hub: Hub): void {
  if (hub.status === 'closed') return;                           // a closed hub's packed orders wait (SIM_SPEC C13)
  // A trip takes its vehicle's own stop limit when it has one (an auto, a bicycle), else the code's TRIP_MAX_ORDERS.
  const rule = { poolMinOrders: hub.p.poolMinOrders, poolMaxWaitMin: hub.p.poolMaxWaitMin, tripMaxOrders: Math.round(hub.p.tripMaxOrders), roadFactor: hub.p.roadFactor };
  for (;;) {
    const queue = hub.waiting;                                   // by (packed_at, id): orders are appended as they are packed
    if (!due(queue.map((o) => ({ packedAt: o.tPacked })), s.t, rule)) break;
    const pick = chooseAgent(hub, queue, rule.roadFactor);
    if (!pick) break;
    const { agent, load, stops, km } = pick;
    const v = vehicleOf(agent.kind), full = fullKm(hub, agent.kind);
    // Range: a vehicle that cannot make the round trip on what is left goes on charge first, and the trip waits for
    // the next free agent. A trip longer than a full charge still goes (counted), so no order waits for ever.
    agent.kmLeft = Math.min(agent.kmLeft, full);
    if (agent.kmLeft < km && agent.kmLeft < full) { charge(s, hub, agent, full); continue; }
    if (km > full) s.count(hub, 'overRange');
    const trip: Trip = { id: ++s.ids.trip, hubId: hub.id, agent, status: 'assigned', km, createdAt: s.t, leftAt: 0, doneAt: 0, at: 0,
      stops: stops.map((order, i) => ({ order, seq: i + 1, status: 'waiting', tries: 0, reason: '' })) };
    hub.waiting = queue.filter((o) => !load.includes(o));
    agent.freeSince = null; agent.trip = trip; agent.state = 'loading';
    hub.openTrips++; s.trips.push(trip);
    let kg = 0, twin = 0;
    for (const o of stops) {
      o.status = 'pooled'; o.tPooled = s.t; o.trip = trip; kg += o.kg;
      twin += 2 * distanceKm(hub.lat, hub.lng, o.lat, o.lng) * rule.roadFactor;     // the same order on a trip of its own
    }
    s.count(hub, `trips_${KIND_KEY[agent.kind]}`); s.count(hub, 'tripCapKg', v.payloadKg);
    s.count(hub, 'trips'); s.count(hub, 'tripOrders', stops.length); s.count(hub, 'tripKm', km); s.count(hub, 'twinKm', twin); s.count(hub, 'tripKg', kg);
    s.sample(hub, 'ordersPerTrip', stops.length); s.sample(hub, 'tripKm', km); s.sample(hub, 'loadFactor', kg / v.payloadKg);
    s.emit('trip.formed', hub, `trip ${trip.id} at ${hub.code}: ${stops.length} orders, ${km} km, agent ${agent.id} (${v.name.toLowerCase()})`);
    loadBag(s, hub, trip, 0);
  }
}

/** The agent checks every bag out of the hub; only then is the trip `out` (delivery/service.py, section 4.5). */
function loadBag(s: Sim, hub: Hub, trip: Trip, i: number): void {
  s.after(hub.p.loadBagS, () => {
    const stop = trip.stops[i], order = stop.order, job = order.job!;
    stop.status = 'loaded';
    job.state = 'handed_over'; job.handedAt = s.t;
    s.sample(hub, 'toRider', s.t - order.tPacked);               // packed to handover: the agent loading the bag
    hub.crate[order.crateSlot] = null;
    hub.phys.bag -= order.units; hub.phys.out += order.units;
    resumeBlockedPackers(s, hub);
    if (i + 1 < trip.stops.length) { loadBag(s, hub, trip, i + 1); return; }
    trip.status = 'out'; trip.leftAt = s.t;
    for (const st of trip.stops) { st.order.status = 'out_for_delivery'; st.order.tOut = s.t; }
    s.emit('trip.left', hub, `trip ${trip.id} left ${hub.code}`);
    ride(s, hub, trip, 0);
  });
}

/** Put an agent's vehicle on charge at the hub: it is not free until the charge is done. */
function charge(s: Sim, hub: Hub, a: Agent, full: number): void {
  const v = vehicleOf(a.kind);
  const seconds = Math.max(60, chargeMinutes(v, a.kmLeft, full, hub.p.swapMin) * 60);
  a.freeSince = null; a.state = 'charging'; a.t0 = s.t; a.t1 = s.t + seconds;
  s.count(hub, 'charges'); s.count(hub, 'chargeSeconds', seconds);
  s.emit('vehicle.charging', hub, `agent ${a.id} at ${hub.code} charging for ${Math.round(seconds / 60)} min (${a.kmLeft.toFixed(1)} km left)`);
  s.at(a.t1, () => {
    a.kmLeft = fullKm(hub, a.kind); a.state = 'idle';
    if (a.leaving) { hub.agents = hub.agents.filter((x) => x !== a); return; }
    a.freeSince = s.t; assignVehicles(hub); formTrips(s, hub);
  });
}

export function leg(s: Sim, hub: Hub, a: Agent, x1: number, z1: number, straightKm: number, state: Agent['state'], then: () => void): void {
  // ASSUMPTION: riding speed on road km (params.rideKmh, capped by the vehicle's own top speed); road km = straight x
  // ROAD_FACTOR (config.py:163). Each road km comes off the charge and uses the vehicle's energy.
  const v = vehicleOf(a.kind), roadKm = straightKm * hub.p.roadFactor;
  const seconds = (roadKm / speedKmh(v, hub.p.rideKmh)) * 3600;
  a.kmLeft -= roadKm;
  const cost = roadKm * v.kWhPerKm * hub.p.inrPerKWh;
  s.count(hub, 'energyKWh', roadKm * v.kWhPerKm); s.count(hub, 'energyCost', cost); s.count(hub, `spend_${KIND_KEY[a.kind]}`, cost);
  a.x0 = a.x1; a.z0 = a.z1; a.x1 = x1; a.z1 = z1; a.t0 = s.t; a.t1 = s.t + seconds; a.state = state;
  s.at(a.t1, then);
}

function ride(s: Sim, hub: Hub, trip: Trip, i: number): void {
  const a = trip.agent, to = trip.stops[i].order;
  const from = i === 0 ? hub : trip.stops[i - 1].order;
  trip.at = i;
  leg(s, hub, a, to.x, to.z, distanceKm(from.lat, from.lng, to.lat, to.lng), 'riding', () => atDoor(s, hub, trip, i));
}

/** At the door: the right code delivers; a wrong one is counted, and at DOOR_CODE_TRIES the stop locks and only
 *  "fail" remains. A fail gives delivery_failed and the bag rides back; its units stay sold.
 *  Source: delivery/service.py (deliver, fail), config.py:164. */
function atDoor(s: Sim, hub: Hub, trip: Trip, i: number): void {
  const a = trip.agent, stop = trip.stops[i], order = stop.order, r = s.rDeliver;
  a.state = 'door'; a.x0 = a.x1; a.z0 = a.z1; a.t0 = s.t; a.t1 = s.t + hub.p.doorMin * 60;
  s.at(a.t1, () => {
    s.count(hub, 'stops'); s.count(hub, 'unitsOrderedDelivered', order.job!.unitsOrdered);
    let reason = '';
    const u = r.next(), f = hub.p.failRate;
    if (u < f) reason = u < (f * 2) / 3 ? 'nobody_home' : u < (f * 5) / 6 ? 'refused' : 'not_found';
    else {
      const code = doorCode(order.id);                           // never stored; worked out each time it is needed
      for (;;) {
        s.count(hub, 'codeTries');
        if (!r.chance(hub.p.wrongCodeRate)) break;               // the customer read out `code` and the agent typed it right
        s.count(hub, 'codeWrong'); stop.tries++;
        if (stop.tries >= hub.p.doorCodeTries) { reason = 'code_locked'; break; }
      }
      void code;
    }
    order.tDone = s.t;
    if (!reason) {
      stop.status = 'delivered'; order.status = 'delivered';
      hub.phys.out -= order.units; hub.phys.delivered += order.units;
      s.count(hub, 'stopsDelivered'); s.count(hub, 'unitsDelivered', order.units); s.count(hub, 'kgDelivered', order.kg); s.count(hub, `kg_${KIND_KEY[trip.agent.kind]}`, order.kg);
      const minutes = (s.t - order.tPaid) / 60;
      s.sample(hub, 'orderToDoor', minutes);
      if (minutes <= hub.p.onTimeMin) s.count(hub, 'onTime');
      if (order.hh !== undefined) householdDelivered(s, order, true, minutes <= hub.p.onTimeMin, order.job!.unitsOrdered);
      if (Number.isFinite(order.harvestT)) s.sample(hub, 'farmToDoorH', (s.t - order.harvestT) / 3600);
    } else {
      stop.status = 'failed'; stop.reason = reason; order.status = 'delivery_failed';
      s.count(hub, 'stopsFailed');
      if (order.hh !== undefined) householdDelivered(s, order, false, false, order.job!.unitsOrdered);
      s.count(hub, reason === 'nobody_home' ? 'failNobodyHome' : reason === 'refused' ? 'failRefused' : reason === 'not_found' ? 'failNotFound' : 'failCodeLocked');
    }
    if (i + 1 < trip.stops.length) { ride(s, hub, trip, i + 1); return; }
    const last = order;
    trip.at = trip.stops.length;
    leg(s, hub, a, hub.x, hub.z, distanceKm(last.lat, last.lng, hub.lat, hub.lng), 'returning', () => endTrip(s, hub, trip));
  });
}

function endTrip(s: Sim, hub: Hub, trip: Trip): void {
  const a = trip.agent;
  trip.status = 'done'; trip.doneAt = s.t;
  hub.openTrips--;
  s.trips.splice(s.trips.indexOf(trip), 1);
  s.count(hub, 'tripSeconds', trip.doneAt - trip.createdAt); s.count(hub, 'agentBusySeconds', trip.doneAt - trip.createdAt);
  s.sample(hub, 'tripMinutes', (trip.doneAt - trip.createdAt) / 60);
  // [design, not built: docs/DESIGN.md 4.7] The hub's half of a failed delivery. Here a returned bag is written off
  // as waste: its units stay sold, as in the code, and are counted under "units wasted" (Y4).
  for (const st of trip.stops) if (st.status === 'failed') {
    const o: Order = st.order;
    hub.phys.out -= o.units; hub.phys.returned += o.units;
    s.count(hub, 'bagsReturned'); s.count(hub, 'unitsReturned', o.units);
  }
  s.emit('trip.done', hub, `trip ${trip.id} done: ${trip.stops.filter((x) => x.status === 'delivered').length} of ${trip.stops.length} delivered`);
  a.trip = null; a.state = 'idle'; a.x0 = a.x1 = hub.x; a.z0 = a.z1 = hub.z;
  if (a.leaving) { hub.agents = hub.agents.filter((x) => x !== a); return; }
  a.freeSince = s.t;                                             // free again, and waiting bags may leave at once
  assignVehicles(hub);
  formTrips(s, hub);
}
