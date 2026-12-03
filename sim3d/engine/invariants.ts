// Invariants (SIM_SPEC 10.1): things that must be true at every moment, whatever levers are pulled.
// The tests check them every simulated minute; development builds of the app check them as it runs.
import type { Sim } from './sim/sim';

export function checkInvariants(s: Sim): string[] {
  const bad: string[] = [];
  const held = new Map<string, number>();                        // hub:sku -> units held by live holds and unpacked orders
  const add = (hubId: number, skuId: number, n: number) => held.set(`${hubId}:${skuId}`, (held.get(`${hubId}:${skuId}`) ?? 0) + n);
  for (const h of s.holds) if (h.status === 'held') for (const l of h.lines) add(h.hubId, l.skuId, l.qty);
  for (const hub of s.hubs) {
    const jobs = [...hub.created];
    for (const p of hub.pickers) for (const j of p.jobs) if (j.state === 'picking') jobs.push(j);
    for (const j of jobs) {
      if (j.order.status !== 'confirmed') bad.push(`${hub.code}: order ${j.order.id} is ${j.order.status} but its job is ${j.state}`);
      for (const l of j.order.lines) add(hub.id, l.skuId, l.qty);
    }
    if (hub.picking !== jobs.length - hub.created.length) bad.push(`${hub.code}: picking count ${hub.picking} != ${jobs.length - hub.created.length}`);
    const perSku = s.skus.map(() => 0), perBin = hub.bins.map(() => 0);
    let shelf = 0, tote = 0;
    for (const it of hub.items) {
      if (it.qty < 0 || it.shelf < 0 || it.promised < 0 || it.tote < 0) bad.push(`${hub.code}: negative stock in item ${it.id}`);
      if (it.promised > it.qty) bad.push(`${hub.code}: item ${it.id} promises ${it.promised} of ${it.qty}`);
      perSku[it.skuId] += it.qty; perBin[it.binIdx] += it.qty; shelf += it.shelf; tote += it.tote;
    }
    hub.levels.forEach((l, k) => {
      if (l.onHand < 0) bad.push(`${hub.code}: on hand below zero for SKU ${k}`);
      if (l.reserved < 0) bad.push(`${hub.code}: reserved below zero for SKU ${k}`);
      if (l.reserved > l.onHand) bad.push(`${hub.code}: reserved ${l.reserved} > on hand ${l.onHand} for SKU ${k}`);
      if (perSku[k] !== l.onHand) bad.push(`${hub.code}: stock rows ${perSku[k]} != on hand ${l.onHand} for SKU ${k}`);
      if (hub.ledger[k] !== l.onHand) bad.push(`${hub.code}: ledger ${hub.ledger[k]} != on hand ${l.onHand} for SKU ${k}`);
      const want = held.get(`${hub.id}:${k}`) ?? 0;
      if (want !== l.reserved) bad.push(`${hub.code}: reserved ${l.reserved} != holds and open orders ${want} for SKU ${k}`);
    });
    hub.bins.forEach((b, i) => {
      if (b.units !== perBin[i]) bad.push(`${hub.code}: bin ${b.code} says ${b.units}, rows say ${perBin[i]}`);
      if (b.units > b.capacity) bad.push(`${hub.code}: bin ${b.code} over capacity (${b.units}/${b.capacity})`);
    });
    // every unit is in exactly one place
    const p = hub.phys;
    const places = p.dock + p.shelf + p.tote + p.bag + p.out + p.delivered + p.returned + p.lost + p.removed + p.street + p.streetSold;
    if (places !== p.received) bad.push(`${hub.code}: ${p.received} units received but ${places} accounted for`);
    if (p.shelf !== shelf) bad.push(`${hub.code}: shelf tally ${p.shelf} != rows ${shelf}`);
    if (p.tote !== tote) bad.push(`${hub.code}: tote tally ${p.tote} != rows ${tote}`);
    const dock = hub.dock.reduce((x, d) => x + d.unitsLeft, 0);
    if (p.dock !== dock) bad.push(`${hub.code}: dock tally ${p.dock} != lots ${dock}`);
    for (const k of ['dock', 'shelf', 'tote', 'bag', 'out', 'street'] as const) if (p[k] < 0) bad.push(`${hub.code}: negative units in ${k}`);
    for (const o of hub.waiting) if (o.status !== 'packed') bad.push(`${hub.code}: ${o.id} waits for a trip but is ${o.status}`);
    for (const o of hub.crate) if (o && o.status !== 'packed' && o.status !== 'pooled' && o.status !== 'confirmed') bad.push(`${hub.code}: crate slot holds ${o.id}, which is ${o.status}`);
  }
  return bad;
}
