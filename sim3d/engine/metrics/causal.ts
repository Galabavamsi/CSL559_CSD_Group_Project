// The cause-and-effect graph of SIM_SPEC section 5. It explains; it does not drive anything: every effect in the
// simulator emerges from the rules. Nodes are levers ("p:<setting>") and metrics (by id). The app uses it for the
// causal-graph panel and for "why is this red?", where it ranks a metric's upstream nodes by how far each has
// moved from the baseline twin.
export interface Edge { from: string; to: string; sign: '+' | '-'; delay: string; why: string }
const E: Edge[] = [];
const e = (from: string, to: string, sign: '+' | '-', delay: string, why: string) => E.push({ from, to, sign, delay, why });

// supply
e('p:supplyMult', 'unitsReceived', '+', 'next drop window', 'lots → intake → putaway (Flow A)');
e('p:noShowRate', 'noShows', '+', 'at the drop window', 'a farmer who does not come');
e('noShows', 'unitsReceived', '-', 'hours', 'the lot never reaches the dock');
e('p:lateMeanMin', 'inSlot', '-', 'hours', 'lots arrive after 09:00');
e('p:lateMeanMin', 'lotsOnDock', '+', 'hours', 'late lots land in the morning peak');
e('p:rejectMean', 'qcRejection', '+', 'at intake', 'more of each lot is graded out');
e('qcRejection', 'acceptedKg', '-', 'at intake', 'accepted = received − rejected');
e('acceptedKg', 'unitsReceived', '+', 'at intake', 'kilograms become whole packs');
e('unitsReceived', 'onHand', '+', 'minutes', 'putaway makes packs sellable at once');
e('p:harvestAgeDays', 'tooOld', '+', 'at listing', 'under half the shelf life left: refused');
e('p:harvestAgeDays', 'nearExpiryUnits', '+', 'at intake', 'use-by = harvest + shelf life');
e('tooOld', 'unitsReceived', '-', 'next drop window', 'the lot is never listed');
e('p:receivers', 'dockToStockP90', '-', 'minutes', 'weighing, grading and putaway capacity');
e('p:receiverSpeed', 'dockToStockP90', '-', 'minutes', 'service time at the dock');
e('dockToStockP90', 'lotsOnDock', '+', 'minutes', 'lots queue for a receiver');
e('dockToStockP90', 'stockOutRate', '+', 'minutes to hours', 'packs are not sellable until put away');
e('dockToStockP90', 'nearExpiryUnits', '+', 'hours', 'chilled packs age outside the cold room (assumption)');
// stock and holds
e('onHand', 'atp', '+', 'immediate', 'ATP = on hand − reserved − buffer');
e('reserved', 'atp', '-', 'immediate', 'held units cannot be promised twice');
e('holdsInProgress', 'reserved', '+', 'immediate', 'a hold reserves every line');
e('p:abandonRate', 'holdsExpired', '+', 'up to 10 min', 'units stay locked until the sweeper frees them');
e('p:payFail', 'holdsExpired', '+', 'up to 10 min', 'unpaid holds run out');
e('holdsExpired', 'holdConversion', '-', 'immediate', 'a hold that expires is not paid');
e('holdsExpired', 'reserved', '+', 'up to 10 min', 'dead holds lock stock');
e('p:safetyBuffer', 'atp', '-', 'immediate', 'the buffer hides units from customers');
e('atp', 'stockOutRate', '-', 'immediate', 'ATP ≤ 0 hides the item');
e('stockOutRate', 'linesUnavailable', '+', 'immediate', 'a wanted item is not on sale');
e('atp', 'holdRefused', '-', 'immediate', '409 insufficient_stock');
e('linesUnavailable', 'ordersPerHour', '-', 'immediate', 'lost sales');
e('holdRefused', 'customersRefused', '+', 'immediate', 'the customer leaves or retries');
e('stockOutRate', 'dailySales', '-', 'days', 'sales, not demand, are recorded');
e('dailySales', 'forecastDemand', '+', 'next forecast run', 'censored demand: a reinforcing loop');
e('p:forecastBias', 'forecastDemand', '+', 'next forecast run', 'the forecast is pushed up or down');
e('forecastDemand', 'requestedKg', '+', 'nightly', 'request = forecast + margin − stock [design]');
e('requestedKg', 'unitsReceived', '+', 'next drop window', 'farms answer the request');
e('onHand', 'inventoryDays', '+', 'immediate', 'stock ÷ daily sales');
e('onHand', 'nearExpiryUnits', '+', 'days', 'overstock ages on the shelf');
e('nearExpiryUnits', 'rescueUnits', '+', 'a day', 'the last day sells at 30% off');
e('rescueUnits', 'rescueShare', '+', 'hours', 'FEFO picks the oldest first');
e('nearExpiryUnits', 'expiredUnits', '+', 'days', 'the hourly expiry job');
e('expiredUnits', 'wastage', '+', 'immediate', 'value written off ÷ value sold');
e('expiredUnits', 'spoilage', '+', 'immediate', 'expired kg ÷ kg received');
e('p:coldDown', 'nearExpiryUnits', '+', 'hours', 'chilled stock ages 4× (assumption)');
e('p:coldDown', 'lotsRedirected', '+', 'at arrival', 'no chilled putaway: lots go to the next hub');
e('p:hubCapacityKg', 'lotsRedirected', '-', 'at listing', 'hub choice skips a full hub');
e('lotsRedirected', 'farmKm', '+', 'next day', 'farther drops');
e('farmKm', 'farmToDoorH', '+', 'next day', 'longer from field to shelf');
e('p:shrinkPerDay', 'phantomUnits', '+', 'hours', 'the system counts units that are gone');
e('phantomUnits', 'shortEvents', '+', 'hours', 'a picker finds the shelf empty');
e('shortEvents', 'fillRate', '-', 'immediate', 'units dropped from orders');
e('shortEvents', 'refunds', '+', 'immediate', 'dropped lines are refunded');
e('shortEvents', 'writeOffNotFound', '+', 'immediate', 'the missing units are written off');
e('phantomUnits', 'inventoryAccuracy', '-', 'when counted', 'counted lines do not match');
// demand, picking and packing
e('p:demandMult', 'ordersPerHour', '+', 'minutes', 'more customers arrive');
e('p:festival', 'ordersPerHour', '+', 'minutes', 'a festival day doubles demand');
e('p:peakMult', 'ordersPerHour', '+', 'minutes', 'the evening peak is taller');
e('ordersPerHour', 'jobsWaiting', '+', 'minutes', 'paying creates a pick job');
e('p:pickers', 'jobsWaiting', '-', 'minutes', 'fewer pickers, a longer queue');
e('p:pickSpeed', 'orderToPackedP90', '-', 'minutes', 'walk, scan and pack times');
e('p:pickSpeed', 'pickerRate', '+', 'minutes', 'units per picker-hour');
e('jobsWaiting', 'queueWaitP90', '+', 'minutes', 'orders wait to be claimed');
e('queueWaitP90', 'orderToPackedP90', '+', 'minutes', 'waiting is part of order-to-packed');
e('jobsWaiting', 'ordersPerWalk', '+', 'immediate', 'at 4 waiting, a picker takes 3 at once');
e('p:batchPickingOn', 'ordersPerWalk', '+', 'immediate', 'the batch rule');
e('ordersPerWalk', 'walkStepsPerOrder', '-', 'immediate', 'one walk serves three orders (measured: 48% less walking)');
e('p:randomSlotting', 'walkStepsPerOrder', '+', 'immediate', 'fast sellers sit further from the desk');
e('walkStepsPerOrder', 'orderToPackedP90', '+', 'minutes', 'longer walks');
e('jobsWaiting', 'hubsBusy', '+', 'immediate', 'more than 5 unpacked orders');
e('hubsBusy', 'busyMinutes', '+', 'immediate', 'time spent busy');
e('hubsBusy', 'coverage', '-', 'immediate', 'a busy hub serves 0.7 of its radius');
e('hubsBusy', 'misses', '+', 'immediate', 'lookups beyond 0.7R are turned away');
e('hubsBusy', 'etaQuote', '+', 'immediate', '+5 minutes on the quote');
e('misses', 'ordersPerHour', '-', 'minutes', 'demand shed: a balancing loop');
e('misses', 'unmetDemand', '+', 'immediate', 'misses + 5 × requests');
e('unmetDemand', 'suggestedGain', '+', 'planner run', 'greedy site choice (Flow H)');
e('p:hubClosed', 'hubsOpen', '-', 'immediate', 'the hub is shut');
e('hubsOpen', 'coverage', '+', 'immediate', 'zones are rebuilt');
e('hubsOpen', 'misses', '-', 'immediate', 'cells out of every radius');
e('p:newAreaMult', 'misses', '+', 'minutes', 'demand outside every zone');
// delivery
e('ordersPerHour', 'bagsWaiting', '+', 'minutes', 'packed bags wait for a trip');
e('p:agents', 'agentsFree', '+', 'immediate', 'agents on duty');
e('agentsFree', 'packedToRiderP90', '-', 'minutes', 'no agent, no trip');
e('agentsFree', 'bagsWaiting', '-', 'minutes', 'a free agent takes the queue');
e('bagsWaiting', 'lateBags', '+', '5 min', 'a bag is late after 5 minutes');
e('p:rideKmh', 'tripMinutes', '-', 'minutes', 'road km ÷ speed + door time');
e('tripMinutes', 'agentsFree', '-', 'trip length', 'agents return later: a reinforcing loop');
e('tripMinutes', 'orderToDoorP50', '+', 'minutes', 'riding is part of order-to-door');
e('p:poolMinOrders', 'poolingFactor', '+', 'minutes', 'trips wait for more orders');
e('p:poolMaxWaitMin', 'packedToRiderP90', '+', 'minutes', 'a lone bag waits longer for company');
e('ordersPerHour', 'poolingFactor', '+', 'minutes', 'trips fill before the timeout');
e('poolingFactor', 'kmPerOrder', '-', 'immediate', 'shared rounds');
e('poolingFactor', 'vehicleLoad', '+', 'immediate', 'more kg on each trip');
e('poolingFactor', 'packedToRiderP90', '+', 'minutes', 'orders wait for the fourth order');
e('packedToRiderP90', 'orderToDoorP50', '+', 'minutes', 'waiting at the hub');
e('orderToDoorP50', 'onTime', '-', 'minutes', 'the promise is 50 minutes (assumption)');
e('p:failRate', 'failedDeliveries', '+', 'at the door', 'nobody home, refused, not found');
e('p:wrongCodeRate', 'codeTriesPerStop', '+', 'at the door', 'wrong codes are counted; five lock the stop');
e('codeTriesPerStop', 'failedDeliveries', '+', 'at the door', 'a locked code can only fail');
e('failedDeliveries', 'deliverySuccess', '-', 'immediate', 'stops delivered ÷ stops');
e('failedDeliveries', 'fillRateDelivered', '-', 'trip end', 'the bag comes back');
e('failedDeliveries', 'unitsWasted', '+', 'trip end', 'a returned bag is written off [design]');
// platform
e('p:itDown', 'relayLag', '+', 'immediate', 'nothing is relayed');
e('p:itDown', 'outageLost', '+', 'immediate', 'requests cannot reach the server');
e('outageLost', 'ordersPerHour', '-', 'immediate', 'no holds, no payments');
e('p:motherLeadDays', 'transfersOnTime', '-', 'days', 'transfer orders arrive late');

export const EDGES: readonly Edge[] = E;
export const LOOPS = [
  { name: 'Busy shrink (balancing)', path: ['jobsWaiting', 'hubsBusy', 'misses', 'ordersPerHour', 'jobsWaiting'], text: 'backlog → busy → zone to 70% → fewer new orders → backlog falls; the turned-away customers show up as misses.' },
  { name: 'Batching (balancing)', path: ['jobsWaiting', 'ordersPerWalk', 'walkStepsPerOrder', 'orderToPackedP90'], text: 'backlog ≥ 4 → batches of 3 → about half the walking → the queue clears.' },
  { name: 'Censored demand (reinforcing)', path: ['stockOutRate', 'dailySales', 'forecastDemand', 'requestedKg', 'unitsReceived', 'onHand', 'atp', 'stockOutRate'], text: 'stock-outs → fewer recorded sales → a lower forecast → smaller requests → more stock-outs.' },
  { name: 'Agent spiral (reinforcing)', path: ['agentsFree', 'bagsWaiting', 'tripMinutes', 'agentsFree'], text: 'fewer free agents → bags pile up → bigger, longer trips → agents return later.' },
  { name: 'Freshness (reinforcing)', path: ['onHand', 'nearExpiryUnits', 'expiredUnits', 'wastage'], text: 'overstock → older batches → rescue prices and write-offs → wastage.' },
  { name: 'Network growth (slow balancing)', path: ['misses', 'unmetDemand', 'suggestedGain', 'hubsOpen', 'coverage'], text: 'misses → a suggested site → a new hub → coverage up.' },
];
/** Every node upstream of `id`, nearest first, with the edge that leads towards it. */
export function upstream(id: string, depth = 4): { node: string; edge: Edge; hops: number }[] {
  const seen = new Set([id]), out: { node: string; edge: Edge; hops: number }[] = [];
  let frontier = [id];
  for (let h = 1; h <= depth && frontier.length; h++) {
    const next: string[] = [];
    for (const to of frontier) for (const ed of E) if (ed.to === to && !seen.has(ed.from)) { seen.add(ed.from); out.push({ node: ed.from, edge: ed, hops: h }); next.push(ed.from); }
    frontier = next;
  }
  return out;
}
