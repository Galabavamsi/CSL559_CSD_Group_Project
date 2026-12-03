// The things the model keeps track of. State names are exactly the code's (SIM_SPEC 3.9).
import type { Params } from '../params';
import type { HubCounters } from '../metrics/counters';

export type Zone = 'ambient' | 'chilled' | 'frozen';
export type HubStatus = 'open' | 'busy' | 'closed';

export interface Sku {
  id: number; name: string; item: string; family: string; category: string; zone: Zone;
  shelfLifeDays: number; grams: number; price: number; caseSize: number; produce: boolean;
  popularity: number; photo: string;
}
export interface Bin { idx: number; code: string; zone: Zone; walkSeq: number; capacity: number; units: number }
export interface Batch {
  id: number; code: string; skuId: number; hubId: number; harvestDay: number; harvestT: number;
  expiryDay: number;            // the last day it may be sold (India date as a day number)
  lifeLostS: number;            // extra ageing carried over, while outside the cold (Q10 at the temperature it sat at: rules/temperature.ts)
  grade: 'A' | 'B' | 'C'; farmId: number; flaggedDay: number;
}
/** Stock of one batch in one bin. `qty` is what the system believes; `shelf` is what is really there. They differ
 *  only through unseen loss (shrinkage). */
export interface StockItem { id: number; binIdx: number; skuId: number; batch: Batch; qty: number; shelf: number; promised: number; tote: number }
export interface Level { onHand: number; reserved: number; rop: number; target: number; forecast: number; std: number; low: boolean; carried: boolean }

export interface Line { skuId: number; qty: number; shownPrice: number; listPrice: number; unitPrice: number }
export type HoldStatus = 'held' | 'confirmed' | 'fulfilled' | 'released' | 'expired' | 'cancelled';
export interface Hold { id: number; hubId: number; lines: Line[]; status: HoldStatus; heldAt: number; expiresAt: number }
export type OrderStatus = 'confirmed' | 'packed' | 'pooled' | 'out_for_delivery' | 'delivered' | 'delivery_failed' | 'cancelled';
export interface Order {
  id: string; n: number; hubId: number; lat: number; lng: number; x: number; z: number; cell: string;
  lines: Line[]; status: OrderStatus; hold: Hold; job: Job | null; trip: Trip | null;
  units: number; kg: number; value: number; etaQuoteMin: number; crateSlot: number;
  tPaid: number; tPacked: number; tPooled: number; tOut: number; tDone: number; harvestT: number; farmId: number;
  hh?: number;                  // the household that placed it, in household mode (sim/households.ts)
}
export type JobState = 'created' | 'picking' | 'packed' | 'handed_over' | 'cancelled';
export type TaskStatus = 'pending' | 'picked' | 'short' | 'reallocated' | 'cancelled' | 'substituted';
export interface Task { id: number; job: Job; item: StockItem | null; skuId: number; qty: number; status: TaskStatus }
export interface Job {
  id: number; order: Order; hubId: number; state: JobState; tote: string;
  createdAt: number; pickingAt: number; packedAt: number; handedAt: number;
  tasks: Task[]; unitsOrdered: number; unitsPicked: number; picker: Picker | null;
}
export interface Picker {
  id: number; hubId: number; state: 'idle' | 'claiming' | 'walking' | 'scanning' | 'packing' | 'blocked';
  jobs: Job[]; leaving: boolean; seq: number;                   // seq: the walk_seq position it stands at (0 = desk)
  fromSeq: number; toSeq: number; t0: number; t1: number;       // the move being made, for drawing
  furthest: number; busySince: number; token: number;
}
export interface Receiver { id: number; hubId: number; state: 'idle' | 'weighing' | 'putaway'; lot: DockLot | null; leaving: boolean; t0: number; t1: number; binIdx: number }
export interface Agent {
  id: number; hubId: number; onDuty: boolean; freeSince: number | null; trip: Trip | null; leaving: boolean;
  x0: number; z0: number; x1: number; z1: number; t0: number; t1: number; state: 'idle' | 'loading' | 'riding' | 'door' | 'returning' | 'charging' | 'street';
  kmLeft: number;               // road km left on this charge (rules/vehicles.ts)
  kind: number;                 // the vehicle it rides: an index into VEHICLES (rules/vehicles.ts)
}
export type StopStatus = 'waiting' | 'loaded' | 'delivered' | 'failed';
export interface Stop { order: Order; seq: number; status: StopStatus; tries: number; reason: string }
export interface Trip { id: number; hubId: number; agent: Agent; status: 'assigned' | 'out' | 'done'; km: number; stops: Stop[]; createdAt: number; leftAt: number; doneAt: number; at: number }

export interface Farm { id: number; name: string; lat: number; lng: number; x: number; z: number; items: string[]; demo: boolean; receivedG: number; rejectedG: number }
export type ListingStatus = 'listed' | 'received' | 'cancelled';
export interface Listing {
  id: number; farm: Farm; hubId: number; skuId: number; qtyG: number; harvestDay: number; status: ListingStatus;
  dropFrom: number; dropUntil: number; arriveAt: number; noShow: boolean; pricePerKg: number; requested: boolean;
}
export interface DockLot { listing: Listing; arrivedAt: number; weighedAt: number; units: number; unitsLeft: number; batch: Batch | null; receivedG: number; busy: boolean }
/** A vehicle on the map: a farmer bringing lots, or a truck. Drawn by the app between (x0,z0) and (x1,z1). */
export interface Mover { id: number; kind: 'farmer' | 'truck'; hubId: number; x0: number; z0: number; x1: number; z1: number; t0: number; t1: number; kg: number }
export interface CountTask { hubId: number; binIdx: number; blind: boolean; dueAt: number }

export interface Hub {
  id: number; code: string; name: string; city: string; lat: number; lng: number; x: number; z: number;
  radiusKm: number; status: HubStatus; statusSince: number; openedAt: number;
  p: Params;                                   // this hub's settings: falls through to the global ones unless overridden
  bins: Bin[]; items: StockItem[]; bySku: Map<number, StockItem[]>; levels: Level[]; homeBin: number[];
  ledger: Float64Array;                        // per SKU: the sum of every stock movement; must equal on hand
  created: Job[]; picking: number; waiting: Order[]; crate: (Order | null)[]; packBlocked: Picker[];
  pickers: Picker[]; receivers: Receiver[]; agents: Agent[]; dock: DockLot[]; expected: Listing[];
  holds: number; openTrips: number; lastEventAt: number; sales: Map<number, number>[];
  c: HubCounters;
  phys: { received: number; dock: number; shelf: number; tote: number; bag: number; out: number; delivered: number; returned: number; lost: number; removed: number; street: number; streetSold: number };
  expectedDaily: number[];                     // expected units a day per SKU (from the demand model), for history
}
export interface Cluster { idx: number; name: string; city: string; lat: number; lng: number; spreadKm: number; lookups: number; unserved: boolean }
export interface City { slug: string; name: string; lat: number; lng: number; radiusKm: number; hubRadiusKm: number }
export interface SimEvent { seq: number; t: number; type: string; hubId: number; text: string }
