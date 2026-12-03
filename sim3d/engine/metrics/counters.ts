// Raw tallies kept per hub. Every metric in metrics/registry.ts is a formula over these, over current state, or
// over the duration samples below. Tallies only go up; a window is the difference of two snapshots.
export const COUNTERS = [
  // customer and shop
  'lookups', 'lookupsServed', 'misses', 'requests', 'linesUnavailable', 'emptyShop',
  'holdsMade', 'holdsPaid', 'holdsExpired', 'holdsReleased', 'holdRefused', 'holdExpiredRefusal', 'priceChanged',
  'payFailed', 'outageLost', 'orders', 'ordersCancelled', 'etaQuoteSum', 'kmToHubSum',
  'revenue', 'rescueGivenUp', 'refunds', 'unitsSold', 'rescueUnitsSold', 'kgSold',
  // picking and packing
  'jobsPacked', 'jobsCancelledAtPack', 'unitsOrdered', 'unitsPicked', 'pickerSeconds', 'pickerShiftSeconds',
  'walks', 'walkSteps', 'ordersWalked', 'scansOk', 'scansShort', 'shortEvents', 'shortMoved', 'shortDropped',
  'subOffers', 'subAccepted', 'busySeconds', 'busyTimes', 'lateBags', 'stalls', 'packBlockedSeconds',
  // delivery
  'trips', 'tripOrders', 'tripKm', 'twinKm', 'tripKg', 'tripSeconds', 'agentBusySeconds', 'agentShiftSeconds',
  'stops', 'stopsDelivered', 'stopsFailed', 'failNobodyHome', 'failRefused', 'failNotFound', 'failCodeLocked',
  'codeTries', 'codeWrong', 'onTime', 'bagsReturned', 'unitsDelivered', 'unitsOrderedDelivered', 'unitsReturned',
  'hhElsewhere', 'hhUnserved', 'hhLetDown', 'hhLostToShop', 'hhPostponed', 'subOrders', 'hhChurned', 'hhAdopted',
  'trips_scooter', 'trips_cart', 'trips_auto', 'trips_bike', 'kg_scooter', 'kg_cart', 'kg_auto', 'kg_bike',
  'spend_scooter', 'spend_cart', 'spend_auto', 'spend_bike', 'tripCapKg',
  'streetRounds', 'streetLoaded', 'streetUnits', 'streetSales', 'streetCommission', 'kgStreet', 'streetUnsold', 'streetReturned',
  'staffPay', 'hubFixed', 'itCost',
  'kgDelivered', 'charges', 'chargeSeconds', 'overRange', 'energyKWh', 'energyCost', 'vehicleCost', 'agentPay',
  // farm and intake
  'lotsListed', 'lotsReceived', 'lotsNoShow', 'lotsInSlot', 'lotsRedirected', 'tooOld', 'noHubWithRoom',
  'listedG', 'receivedG', 'rejectedG', 'acceptedG', 'trimG', 'unitsReceived', 'farmKm', 'farmerPayout',
  'requestsToFarms', 'requestedG', 'requestUnmetG',
  // inventory
  'expiredUnits', 'expiredG', 'wasteValue', 'writeOffExpiry', 'writeOffDamage', 'writeOffNotFound', 'writeOffTheft',
  'writeOffCount', 'shrinkUnits', 'nearExpiryFlags', 'stockLow', 'countLines', 'countMatched', 'countDiffValue',
  'countsWaiting', 'countsDone', 'salesValue', 'countFound',
  // supply (packaged goods)
  'transfersCreated', 'transfersReceived', 'transfersOnTime', 'capped', 'unitsTransferred',
  // platform
  'events', 'failedCalls',
] as const;
export type CounterName = (typeof COUNTERS)[number];
export const CI = Object.fromEntries(COUNTERS.map((n, i) => [n, i])) as Record<CounterName, number>;
export const NC = COUNTERS.length;

export const SAMPLES = ['toPack', 'claimToPack', 'toRider', 'queueWait', 'orderToDoor', 'dockToStock', 'tripMinutes',
  'farmToDoorH', 'ordersPerTrip', 'tripKm', 'loadFactor', 'packSeconds', 'orderGapDays'] as const;
export type SampleName = (typeof SAMPLES)[number];
const RING = 4096;

/** A ring of (time, value) samples: memory never grows. */
export class SampleRing {
  t = new Float64Array(RING); v = new Float32Array(RING); n = 0;
  push(t: number, v: number): void { const i = this.n % RING; this.t[i] = t; this.v[i] = v; this.n++; }
  /** Values with time >= since, appended to `out`. */
  collect(since: number, out: number[]): void {
    const m = Math.min(this.n, RING);
    for (let k = 0; k < m; k++) { const i = (this.n - 1 - k) % RING; if (this.t[i] < since) break; out.push(this.v[i]); }
  }
}

const SNAP = 1500;        // one snapshot a simulated minute: a little over a day
export class HubCounters {
  v = new Float64Array(NC);
  private snaps = new Float64Array(SNAP * NC);
  private snapT = new Float64Array(SNAP).fill(-Infinity);
  private k = 0;
  base = new Float64Array(NC);                  // the tallies when the report window began (end of warm-up)
  samples = Object.fromEntries(SAMPLES.map((s) => [s, new SampleRing()])) as Record<SampleName, SampleRing>;
  add(name: CounterName, by = 1): void { this.v[CI[name]] += by; }
  snapshot(t: number): void {
    const i = this.k % SNAP;
    this.snaps.set(this.v, i * NC); this.snapT[i] = t; this.k++;
  }
  /** The tally `agoS` seconds ago. Snapshots are a simulated minute apart, so this is one array read. Before the
   *  report window began, it is the tally at the window's start. */
  at(name: CounterName, agoS: number): number {
    const j = Math.ceil(agoS / 60);
    if (j >= Math.min(this.k, SNAP)) return this.base[CI[name]];
    const i = (this.k - 1 - j) % SNAP;
    return Math.max(this.base[CI[name]], this.snaps[i * NC + CI[name]]);
  }
  resetWindow(): void { this.base.set(this.v); }
}
