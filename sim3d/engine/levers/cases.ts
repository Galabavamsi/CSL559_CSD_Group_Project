// The hindrance cases: the 27 of SIM_SPEC section 6, and eight added with vehicles, temperature and selling
// (C28-C35), each defined as lever settings with a default duration; the three combined presets; and the "stress this
// metric" mapping (SIM_SPEC 6.7). Nothing here scripts an effect: a case only changes settings, and every effect has
// to emerge from the rules.
import type { ParamKey } from '../params';

export interface CaseLever { key: ParamKey; value: number; hub?: string }      // hub: a hub code, or omitted for every hub
export interface CaseDef {
  id: string; name: string; group: 'Supply' | 'Hub' | 'Demand' | 'Delivery' | 'Planning' | 'Platform' | 'Preset';
  lever: string;                      // the lever in plain words
  what: string;                       // what happens
  up: string[]; down: string[];       // metric ids that should rise / fall (SIM_SPEC 10.3); empty when not tested
  levers: CaseLever[]; hours: number;
  parts?: string[];                   // for presets: the cases combined
  needs?: string;                     // a note when the case needs a later milestone
}
const BUSIEST = 'BH-01';              // Civic Centre: the hub the picker and closure cases use
const COLD = 'BH-04';                 // IIT Bhilai: the demo hub, used for the cold-room case
const SHORT = 'BH-02';

export const CASES: CaseDef[] = [
  { id: 'C1', name: 'Farmer no-shows', group: 'Supply', lever: 'No-shows 5% → 30% for 2 days', what: 'Fewer lots arrive in the 06:00–09:00 window.',
    up: ['stockOutRate', 'linesUnavailable'], down: ['unitsReceived', 'ordersPerHour'], levers: [{ key: 'noShowRate', value: 0.3 }], hours: 48 },
  { id: 'C2', name: 'Harvest failure', group: 'Supply', lever: 'Supply offered −50% for 2 days', what: 'Farms bring half the kilograms the hubs asked for.',
    up: ['stockOutRate', 'linesUnavailable'], down: ['unitsReceived', 'ordersPerHour'], levers: [{ key: 'supplyMult', value: 0.5 }], hours: 48 },
  { id: 'C3', name: 'Late farmers', group: 'Supply', lever: 'Arrival delay +90 min (mean)', what: 'Lots reach the dock after the morning peak has started.',
    up: ['linesUnavailable', 'lotsOnDock'], down: ['inSlot'], levers: [{ key: 'lateMeanMin', value: 90 }], hours: 24 },
  { id: 'C4', name: 'Bad batch (heat wave)', group: 'Supply', lever: 'Rejection 3% → 25%', what: 'Less of each lot is accepted at the dock.',
    up: ['qcRejection'], down: ['acceptedKg'], levers: [{ key: 'rejectMean', value: 0.25 }], hours: 24 },
  { id: 'C5', name: 'Old produce at drop', group: 'Supply', lever: 'Harvest age +2 days', what: 'More listings are refused as too old; what arrives has a shorter use-by.',
    up: ['tooOld', 'linesUnavailable'], down: ['unitsReceived'], levers: [{ key: 'harvestAgeDays', value: 2 }], hours: 48 },
  { id: 'C6', name: 'Receiver shortage', group: 'Hub', lever: 'QC stations 2 → 1 at half speed', what: 'Lots wait at the dock; chilled packs age outside the cold room.',
    up: ['dockToStockP90'], down: [], levers: [{ key: 'receivers', value: 1 }, { key: 'receiverSpeed', value: 0.5 }], hours: 24 },
  { id: 'C7', name: 'Picker shortage', group: 'Hub', lever: `Pickers 4 → 1 at ${BUSIEST}, and the one left is a trainee at 40% speed`, what: 'The queue grows past 4 (batching starts), then past 5 (the hub turns busy and its zone shrinks).',
    up: ['orderToPackedP90', 'busyMinutes', 'misses'], down: ['coverage'], levers: [{ key: 'pickers', value: 1, hub: BUSIEST }, { key: 'pickSpeed', value: 0.4, hub: BUSIEST }], hours: 5 },
  { id: 'C8', name: 'Batch picking off', group: 'Hub', lever: `Batching switched off, with the picker shortage of C7 at ${BUSIEST} so that a queue forms`, what: 'Every walk takes one order, however many wait.',
    up: ['walkStepsPerOrder'], down: ['ordersPerWalk'], levers: [{ key: 'batchPickingOn', value: 0 }, { key: 'pickers', value: 1, hub: BUSIEST }, { key: 'pickSpeed', value: 0.4, hub: BUSIEST }], hours: 5 },
  { id: 'C9', name: 'Poor slotting', group: 'Hub', lever: 'Home bins random instead of by sales', what: 'Fast sellers sit further from the packing desk.',
    up: ['walkStepsPerOrder'], down: [], levers: [{ key: 'randomSlotting', value: 1 }], hours: 48 },
  { id: 'C10', name: 'Cold-room failure', group: 'Hub', lever: `Chilled zone down 6 h at ${COLD}`, what: 'No new chilled stock can be shelved, and chilled stock ages eight times as fast.',
    up: ['expiredUnits', 'wastage', 'lotsRedirected', 'rescueShare'], down: [], levers: [{ key: 'coldDown', value: 1, hub: COLD }], hours: 6 },
  { id: 'C11', name: 'Hub full', group: 'Hub', lever: `Capacity 5000 → 300 kg at ${BUSIEST}`, what: 'Hub choice passes it over; lots go to the next hub.',
    up: ['lotsRedirected', 'linesUnavailable'], down: [], levers: [{ key: 'hubCapacityKg', value: 300, hub: BUSIEST }], hours: 48 },
  { id: 'C12', name: 'Phantom stock', group: 'Hub', lever: '2% of units vanish unseen each day', what: 'The system count runs above the shelf count.',
    up: ['shortEvents', 'refunds', 'writeOffNotFound'], down: ['fillRate', 'inventoryAccuracy'], levers: [{ key: 'shrinkPerDay', value: 0.02 }], hours: 48 },
  { id: 'C13', name: 'Hub closed', group: 'Hub', lever: `${BUSIEST} closed for 3 h`, what: 'Its cells go to a neighbour only where the neighbour\'s own radius reaches.',
    up: ['misses'], down: ['coverage'], levers: [{ key: 'hubClosed', value: 1, hub: BUSIEST }], hours: 3 },
  { id: 'C14', name: 'Festival rush', group: 'Demand', lever: 'Day ×2, peak hours ×4', what: 'Many more holds and orders.',
    up: ['ordersPerHour', 'poolingFactor', 'holdRefused'], down: ['kmPerOrder'], levers: [{ key: 'festival', value: 1 }, { key: 'peakMult', value: 2 }], hours: 24 },
  { id: 'C15', name: 'Demand slump', group: 'Demand', lever: 'Demand ×0.4', what: 'Trips leave on the 10-minute timeout with one or two orders; stock ages.',
    up: ['kmPerOrder', 'expiredUnits'], down: ['poolingFactor', 'vehicleLoad'], levers: [{ key: 'demandMult', value: 0.4 }], hours: 48 },
  { id: 'C16', name: 'New neighbourhood', group: 'Demand', lever: 'Demand ×5 in Risali and Kumhari', what: 'Lookups there are turned away; the planner suggests a site; open the hub live.',
    up: ['misses', 'requests'], down: [], levers: [{ key: 'newAreaMult', value: 5 }], hours: 48 },
  { id: 'C17', name: 'Payment outage', group: 'Demand', lever: 'Payments fail for 30 min', what: 'Holds sit unpaid, then expire after 10 minutes: units are locked in dead holds.',
    up: ['holdsExpired'], down: ['holdConversion'], levers: [{ key: 'payFail', value: 1 }], hours: 0.5 },
  { id: 'C18', name: 'Cart abandonment', group: 'Demand', lever: '30% of holds never paid', what: 'Units are locked for up to 10 minutes each.',
    up: ['holdsExpired'], down: ['holdConversion'], levers: [{ key: 'abandonRate', value: 0.3 }], hours: 24 },
  { id: 'C19', name: 'Agent shortage', group: 'Delivery', lever: `Agents 5 → 1 at ${SHORT}`, what: 'Packed bags wait for a free agent.',
    up: ['packedToRiderP90', 'lateBags'], down: ['onTime'], levers: [{ key: 'agents', value: 1, hub: SHORT }], hours: 6 },
  { id: 'C20', name: 'Monsoon evening', group: 'Delivery', lever: 'Riding speed ×0.5; failed deliveries +5 points', what: 'Trips take twice as long; agents return late.',
    up: ['tripMinutes', 'failedDeliveries'], down: ['onTime'], levers: [{ key: 'rideKmh', value: 12.5 }, { key: 'failRate', value: 0.08 }], hours: 5 },
  { id: 'C21', name: 'Door problems', group: 'Delivery', lever: 'Nobody home 15%; wrong codes 20%', what: 'More failed stops and locked codes.',
    up: ['failedDeliveries', 'codeTriesPerStop'], down: ['deliverySuccess', 'fillRateDelivered'], levers: [{ key: 'failRate', value: 0.15 }, { key: 'wrongCodeRate', value: 0.2 }], hours: 24 },
  { id: 'C22', name: 'The pooling knob (slower)', group: 'Delivery', lever: 'Trip trigger 4 orders / 10 min → 8 orders / 30 min', what: 'Trips wait longer and fill more.',
    up: ['poolingFactor', 'orderToDoorP50'], down: ['kmPerOrder'], levers: [{ key: 'poolMinOrders', value: 8 }, { key: 'poolMaxWaitMin', value: 30 }, { key: 'tripMaxOrders', value: 8 }], hours: 24 },
  { id: 'C23', name: 'Forecast too high', group: 'Planning', lever: 'Forecast +40%', what: 'Too much is asked of the farms.',
    up: ['inventoryDays', 'nearExpiryUnits', 'requestedKg'], down: [], levers: [{ key: 'forecastBias', value: 0.4 }], hours: 120 },
  { id: 'C24', name: 'Forecast too low', group: 'Planning', lever: 'Forecast −40%', what: 'Too little is asked of the farms.',
    up: ['stockOutRate', 'linesUnavailable'], down: ['unitsReceived'], levers: [{ key: 'forecastBias', value: -0.4 }], hours: 120 },
  { id: 'C25', name: 'Truck delay', group: 'Planning', lever: 'Mother-hub lead time 1 → 3 days', what: 'Transfer orders arrive late.',
    up: [], down: [], levers: [{ key: 'motherLeadDays', value: 3 }], hours: 72, needs: 'packaged goods (milestone M5)' },
  { id: 'C26', name: 'IT outage', group: 'Platform', lever: 'API unreachable for 20 min', what: 'Customers cannot hold or pay; staff cannot scan; dashboards go stale.',
    up: ['relayLag', 'outageLost'], down: ['ordersPerHour'], levers: [{ key: 'itDown', value: 1 }], hours: 1 / 3 },
  { id: 'C27', name: 'Database failover', group: 'Platform', lever: 'A blip: a few calls fail for 14 s', what: 'Almost nothing changes: shows resilience.',
    up: [], down: [], levers: [{ key: 'itBlip', value: 0.5 }], hours: 14 / 3600 },
  // ---- added with vehicles and temperature (sim3d-brief/research/agents_and_sizing.md)
  { id: 'C28', name: 'Cold room running warm', group: 'Hub', lever: `Cold room 4 °C → 12 °C at ${COLD} for a day`, what: 'The room still works, but chilled stock ages about 1.9× as fast (Q10).',
    up: ['rescueShare'], down: [], levers: [{ key: 'coldRoomC', value: 12, hub: COLD }], hours: 24 },
  { id: 'C29', name: 'Heat wave', group: 'Hub', lever: 'Room temperature 30 °C → 42 °C for 2 days', what: 'Ambient produce on open shelves and chilled lots on the dock age faster (Q10).',
    up: ['rescueShare', 'nearExpiryUnits', 'rescueUnits'], down: [], levers: [{ key: 'ambientC', value: 42 }], hours: 48 },
  { id: 'C30', name: 'No battery swap', group: 'Delivery', lever: 'Swap station 3 min → none: plug charging only', what: 'Scooters that run flat wait hours at the plug; fewer agents are free.',
    up: ['chargeShare', 'packedToRiderP90', 'lateBags'], down: ['onTime'], levers: [{ key: 'swapMin', value: 0 }], hours: 24 },
  { id: 'C31', name: 'Battery carts', group: 'Delivery', lever: 'Scooters → the exam\'s battery carts (50 kg, 40 km, 20 km/h), plug charging', what: 'Slower trips and charging stops; cheaper vehicles.',
    up: ['chargeShare', 'charges', 'tripMinutes', 'orderToDoorP50'], down: ['onTime'], levers: [{ key: 'vehicleKind', value: 1 }, { key: 'swapMin', value: 0 }], hours: 24 },
  { id: 'C32', name: 'Electric autos', group: 'Delivery', lever: 'Scooters → electric autos (300 kg, 25 stops); trips wait for 12 orders or 30 min', what: 'Big pooled trips: fewer km per order, longer waits at the door.',
    up: ['poolingFactor', 'tripMinutes', 'energyPerOrder', 'costPerKg'], down: ['kmPerOrder', 'onTime'], levers: [{ key: 'vehicleKind', value: 2 }, { key: 'poolMinOrders', value: 12 }, { key: 'poolMaxWaitMin', value: 30 }], hours: 24 },
  { id: 'C33', name: 'An auto in the fleet', group: 'Delivery', lever: 'One of five agents on an electric auto', what: 'The auto takes the big rounds at the peak; the rest of the day it waits, and still costs.',
    up: ['tripShare_auto'], down: ['vehicleLoad', 'profitPerHubDay'], levers: [{ key: 'fleetAuto', value: 1 }], hours: 24 },
  { id: 'C34', name: 'Bicycles in the fleet', group: 'Delivery', lever: 'Two of five agents on cargo bicycles (rounds up to 8 km)', what: 'Cheaper vehicles on short rounds; slower, so some orders arrive later.',
    up: ['tripShare_bike', 'orderToDoorP50', 'profitPerHubDay'], down: ['onTime', 'deliveryCost'], levers: [{ key: 'fleetBike', value: 2 }], hours: 24 },
  { id: 'C35', name: 'Street selling', group: 'Supply', lever: 'A partner sells stock near its use-by from a cart at 15:00, 40% off, 15% commission', what: 'Stock that might expire sells in the street; the app has less of it to sell.',
    up: ['streetSales', 'linesUnavailable', 'profitPerHubDay'], down: ['rescueShare'], levers: [{ key: 'streetOn', value: 1 }], hours: 72 },
  { id: 'P1', name: 'Diwali evening in the rain', group: 'Preset', lever: 'Festival rush + monsoon evening', what: 'C14 and C20 together.', up: [], down: [], levers: [], hours: 6, parts: ['C14', 'C20'] },
  { id: 'P2', name: 'Bad morning', group: 'Preset', lever: 'Farmer no-shows + receiver shortage', what: 'C1 and C6 together.', up: [], down: [], levers: [], hours: 24, parts: ['C1', 'C6'] },
  { id: 'P3', name: 'Hot day', group: 'Preset', lever: 'Bad batch + cold-room failure', what: 'C4 and C10 together.', up: [], down: [], levers: [], hours: 24, parts: ['C4', 'C10'] },
];
export const CASE_BY_ID = new Map(CASES.map((c) => [c.id, c]));

/** "Stress this metric": the case a KPI tile applies (SIM_SPEC 6.7). */
export const STRESS: Record<string, string> = {
  orderToPackedP90: 'C7', orderToPackedP50: 'C7', pickerRate: 'C7', queueWaitP90: 'C7', busyMinutes: 'C7', hubsBusy: 'C7',
  packedToRiderP90: 'C19', lateBags: 'C19', bagsWaiting: 'C19', agentUtil: 'C19',
  fillRate: 'C12', inventoryAccuracy: 'C12', shortEvents: 'C12', phantomUnits: 'C12', shrinkage: 'C12', pickAccuracy: 'C12',
  stockOutRate: 'C2', skusOut: 'C2', linesUnavailable: 'C2', atp: 'C2',
  wastage: 'C10', spoilage: 'C10', nearExpiryUnits: 'C10', expiredUnits: 'C10', unitsWasted: 'C10', rescueUnits: 'C10', rescueShare: 'C10',
  daysOfCoverOk: 'C23', inventoryDays: 'C23', wape: 'C14', forecastAccuracy: 'C14',
  qcRejection: 'C4', farmToDoorH: 'C5', dockToStockP90: 'C6', lotsOnDock: 'C6', inSlot: 'C3',
  poolingFactor: 'C15', kmPerOrder: 'C15', vehicleLoad: 'C15', poolingSaving: 'C15', ordersPerHubDay: 'C15', ordersPerHour: 'C15',
  onTime: 'C20', orderToDoorP50: 'C20', orderToDoorP90: 'C20', tripMinutes: 'C20',
  deliverySuccess: 'C21', failedDeliveries: 'C21', fillRateDelivered: 'C21', codeTriesPerStop: 'C21',
  coverage: 'C13', misses: 'C13', hubsOpen: 'C13', unmetDemand: 'C16', requests: 'C16',
  holdConversion: 'C17', holdsExpired: 'C17', holdExpiryRate: 'C18', holdRefused: 'C14',
  transfersOnTime: 'C25', relayLag: 'C26', outageLost: 'C26', sinceLastEvent: 'C26',
  streetSales: 'C35', streetSellThrough: 'C35', tripShare_auto: 'C33', tripShare_bike: 'C34', chargeShare: 'C30', rangeLeft: 'C30', charges: 'C31', costPerKg: 'C32', deliveryCost: 'C32', energyPerOrder: 'C32',
};
