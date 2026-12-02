// THE ONE PARAMETERS FILE.
// Every number the model uses is here, in one of three kinds:
//   code        copied by tools/export_from_repo.py from the team repository, with the file and line it came from;
//   hld         from the design document (JustInTimeFarm2Home HLD), with the page;
//   assumption  a value neither the code nor the documents give. Each is marked ASSUMPTION with its reason, and
//               has a slider in the app (min, max, step).
import raw from '../data/params.json';

export type ParamKind = 'code' | 'hld' | 'assumption';
export interface ParamDef {
  value: number; kind: ParamKind; source: string; label: string; unit: string;
  min: number; max: number; step: number;
}
const R = raw as unknown as Record<string, { value: number | boolean; source: string }>;

/** A setting from the team repository (data/params.json). */
function c(key: string, label: string, unit = '', min?: number, max?: number, step?: number): ParamDef {
  const value = Number(R[key].value);
  return { value, kind: 'code', source: R[key].source, label, unit,
    min: min ?? 0, max: max ?? Math.max(1, value * 4), step: step ?? (Number.isInteger(value) ? 1 : 0.05) };
}
/** A value from the HLD. */
function h(value: number, label: string, page: string, unit: string, min: number, max: number, step: number): ParamDef {
  return { value, kind: 'hld', source: page, label, unit, min, max, step };
}
/** ASSUMPTION: a value the simulator had to choose. `why` is the reason. */
function a(value: number, label: string, why: string, unit: string, min: number, max: number, step: number): ParamDef {
  return { value, kind: 'assumption', source: `ASSUMPTION: ${why}`, label, unit, min, max, step };
}

export const PARAM_DEFS = {
  // ---------------------------------------------------------------- from the code
  holdMinutes: c('RESERVATION_TTL_MINUTES', 'Cart hold lasts', 'min', 1, 30),
  sweepS: c('SWEEP_INTERVAL_SECONDS', 'Hold sweeper runs every', 's', 5, 120),
  expiryIntervalS: c('EXPIRY_INTERVAL_SECONDS', 'Expiry job runs every', 's', 600, 7200, 600),
  nearExpiryDays: c('NEAR_EXPIRY_DAYS', 'Near-expiry flag at', 'days', 0, 5),
  rescueWithinDays: c('RESCUE_WITHIN_DAYS', 'Rescue price in the last', 'days', 0, 3),
  rescueDiscount: c('RESCUE_DISCOUNT', 'Rescue discount', '', 0, 0.9, 0.05),
  minShelfLife: c('MIN_REMAINING_SHELF_LIFE', 'Least shelf life left at the dock', '', 0, 1, 0.05),
  batchPickBacklog: c('BATCH_PICK_BACKLOG', 'Batch picking starts at a backlog of', 'orders', 1, 20),
  batchSize: c('BATCH_SIZE', 'Orders per batch walk', 'orders', 1, 6),
  busyBacklog: c('BUSY_BACKLOG_THRESHOLD', 'Hub is busy above', 'unpacked orders', 1, 30),
  busyRadiusFactor: c('BUSY_RADIUS_FACTOR', 'A busy hub serves this share of its radius', '', 0.3, 1, 0.05),
  stallMin: c('PICK_STALL_MINUTES', 'A pick is stalled after', 'min', 1, 30),
  riderWaitMin: c('RIDER_WAIT_MINUTES', 'A bag is late for its rider after', 'min', 1, 30),
  poolMinOrders: c('POOL_MIN_ORDERS', 'A trip leaves when this many orders wait', 'orders', 1, 8),
  poolMaxWaitMin: c('POOL_MAX_WAIT_MINUTES', '...or the oldest has waited', 'min', 0, 60),
  tripMaxOrders: c('TRIP_MAX_ORDERS', 'Most orders on one trip', 'orders', 1, 8),
  roadFactor: c('ROAD_FACTOR', 'Road km per straight km', 'x', 1, 2.5, 0.05),
  doorCodeTries: c('DOOR_CODE_TRIES', 'Door code tries', '', 1, 10),
  deliveryCheckS: c('DELIVERY_CHECK_SECONDS', 'Trip timer runs every', 's', 5, 120),
  hubSearchKm: c('HUB_SEARCH_KM', 'A farm looks for a hub within', 'km', 5, 100),
  hubCandidates: c('HUB_CANDIDATES', 'Nearest hubs tried for a lot', '', 1, 8),
  intakeStartHour: c('INTAKE_START_HOUR', 'Drop window opens at', 'h', 4, 10),
  intakeHours: c('INTAKE_HOURS', 'Drop window lasts', 'h', 1, 6),
  overTolerance: c('INTAKE_OVER_TOLERANCE', 'A lot may weigh this much over its listing', '', 0, 0.5, 0.05),
  listingMaxKg: c('LISTING_MAX_KG', 'Largest lot', 'kg', 100, 4000, 100),
  leadTimeDays: c('LEAD_TIME_DAYS', 'Lead time used for the reorder point', 'days', 0.5, 5, 0.5),
  serviceZ: c('SERVICE_LEVEL_Z', 'Service level z', '', 0, 3, 0.05),
  coverDays: c('COVER_DAYS', 'Days of stock above the reorder point', 'days', 1, 7, 0.5),
  replenishMin: c('REPLENISHMENT_INTERVAL_MINUTES', 'Grocery replenishment runs every', 'min', 5, 120, 5),
  countAutoApprove: c('COUNT_AUTO_APPROVE_VALUE', 'A count difference applies itself up to', 'INR', 0, 5000, 100),
  freshShelfDays: c('FRESH_SHELF_LIFE_DAYS', 'Fresh means a shelf life of at most', 'days', 1, 14),
  kpiWindowDays: c('KPI_WINDOW_DAYS', 'The code\'s KPI window', 'days', 1, 60),
  forecastTestDays: c('FORECAST_TEST_DAYS', 'Forecast backtest', 'days', 7, 28),
  hubMinGapKm: c('HUB_MIN_GAP_KM', 'A new hub must be this far from others', 'km', 0.1, 3, 0.1),
  requestWeight: c('SERVICE_REQUEST_WEIGHT', 'A request for delivery counts as this many misses', '', 1, 20),
  newSiteRadiusKm: c('NEW_SITE_RADIUS_KM', 'Radius of a suggested hub', 'km', 1, 6, 0.5),
  packMinutes: c('PACK_MINUTES', 'ETA quote: pack time', 'min', 0, 10),
  minutesPerKm: c('MINUTES_PER_KM', 'ETA quote: minutes per km', 'min', 1, 8),
  busyPenaltyMin: c('BUSY_PENALTY_MINUTES', 'ETA quote: extra when busy', 'min', 0, 20),
  farmShareOfPrice: c('FARM_SHARE_OF_PRICE', 'A farm asks this share of the selling price', '', 0.2, 0.9, 0.05),
  weekendFactor: c('SALES_WEEKEND_FACTOR', 'Weekend demand', 'x', 1, 2, 0.05),
  festivalFactor: c('SALES_FESTIVAL_FACTOR', 'Festival-day demand', 'x', 1, 4, 0.1),
  relayIntervalS: c('RELAY_INTERVAL_SECONDS', 'Event relay runs every', 's', 0.1, 5, 0.1),
  demoSupplyMinUnits: c('DEMO_SUPPLY_MIN_UNITS', 'Demo farms top up an item under', 'units', 1, 30),
  hubCapacityKg: { value: 5000, kind: 'code', source: 'app/models.py:67-71 (capacity_kg)', label: 'Hub capacity for produce', unit: 'kg', min: 100, max: 8000, step: 100 } as ParamDef,

  // ---------------------------------------------------------------- from the HLD
  farmAcceptRate: h(0.8, 'A farmer accepts a stock request', 'HLD p.16', '', 0, 1, 0.05),
  noShowRate: h(0.05, 'Farmers who miss their drop', 'HLD p.16', '', 0, 0.6, 0.05),
  arrivalJitterMin: h(20, 'Farmers arrive within +/- this of their time', 'HLD p.16', 'min', 0, 90, 5),

  // ---------------------------------------------------------------- ASSUMPTIONS (SIM_SPEC 8.3)
  pickers: a(4, 'Pickers per hub', 'HLD peak staffing: 4 packers (p.11)', '', 0, 10, 1),
  receivers: a(2, 'Receivers (QC stations) per hub', 'HLD peak staffing: 2 QC stations (p.11)', '', 0, 6, 1),
  agents: a(5, 'Delivery agents per hub', 'HLD peak staffing: 5 agents (p.11)', '', 0, 12, 1),
  walkStepS: a(2, 'Walk time per bin step', 'a small room; the repo counts 2 x the furthest walk_seq per walk (scripts/compare_picking.py:29-32)', 's', 0.5, 6, 0.5),
  scanS: a(3, 'Scan time per unit', 'not in the code or the documents', 's', 1, 10, 0.5),
  packS: a(20, 'Pack time per order', 'set so the baseline order-to-packed p90 is near the 120 s target; the HLD\'s 4 min is the slow end', 's', 5, 240, 5),
  packExtraToteS: a(10, 'Extra pack time per extra tote', 'sorting totes at the desk', 's', 0, 60, 5),
  claimS: a(3, 'Time to claim an order', 'one tap on the handheld', 's', 0, 20, 1),
  pickSpeed: a(1, 'Picking speed', 'a multiplier on walk, scan and pack times', 'x', 0.25, 2, 0.05),
  batchPickingOn: a(1, 'Batch picking on', 'the code\'s rule, with a switch for case C8', '', 0, 1, 1),
  randomSlotting: a(0, 'Random home bins (poor slotting)', 'case C9; the code slots by velocity', '', 0, 1, 1),
  weighBaseMin: a(3, 'Weigh and grade a lot: base', 'HLD: QC 5 min per lot (p.11)', 'min', 1, 10, 0.5),
  weighPer10KgMin: a(1, 'Weigh and grade: extra per 10 kg', 'bigger lots take longer', 'min', 0, 4, 0.25),
  receiverSpeed: a(1, 'Receiving speed', 'a multiplier on weighing and putaway', 'x', 0.25, 2, 0.05),
  putawayS: a(15, 'Putaway time per bin portion', 'not in the code or the documents', 's', 5, 60, 5),
  lateMeanMin: a(0, 'Farmers arrive late by (mean)', 'case C3', 'min', 0, 240, 10),
  rejectMean: a(0.03, 'Mean share of a lot rejected', 'one real lot lost 1.5% (handbook 6-metrics:124); the HLD target is under 8%', '', 0, 0.5, 0.01),
  supplyMult: a(1, 'Supply offered by farms', 'case C2: a multiplier on the kg farms bring', 'x', 0, 2, 0.05),
  harvestAgeDays: a(0, 'Extra days since harvest at drop', 'case C5', 'days', 0, 4, 1),
  requestMargin: a(0.2, 'Extra margin on the nightly request to farms', 'design 5.1 asks for forecast + margin; the request already adds the safety stock z x sigma', '', 0, 1, 0.05),
  demandMult: a(1, 'Demand', 'a multiplier on customer arrivals', 'x', 0, 5, 0.1),
  tasteNoise: a(0.25, 'Day-to-day swing in what people want', 'each item is wanted more on some days and less on others (log-normal, this s.d.); it brings the forecast error near the 29% measured on generated sales (handbook, metrics)', '', 0, 0.8, 0.05),
  festival: a(0, 'Festival day', 'HLD p.11: about 2x; switches the festival factor on', '', 0, 1, 1),
  peakMult: a(1, 'Peak-hour demand', 'HLD design peak is 4x an average hour; multiplies 18:00-20:59', 'x', 1, 5, 0.25),
  newAreaMult: a(1, 'Demand in Risali and Kumhari', 'case C16: areas outside every zone', 'x', 0, 10, 0.5),
  requestRate: a(0.25, 'Turned-away customers who ask for delivery', 'not in the code or the documents', '', 0, 1, 0.05),
  browseMaxS: a(180, 'Longest time between seeing the shop and checking out', 'the gap in which stock can sell out', 's', 30, 600, 30),
  abandonRate: a(0.05, 'Holds never paid', 'SIM_SPEC 8.3: 5% let the hold expire', '', 0, 0.8, 0.05),
  releaseRate: a(0.05, 'Holds released by the customer', 'SIM_SPEC 8.3', '', 0, 0.5, 0.05),
  payMinMin: a(1, 'Fastest payment', 'SIM_SPEC 8.3: 90% pay within 1-6 min', 'min', 0.2, 5, 0.2),
  payMaxMin: a(6, 'Slowest payment', 'SIM_SPEC 8.3', 'min', 1, 9.5, 0.5),
  payFail: a(0, 'Payments failing', 'case C17: a payment outage', '', 0, 1, 1),
  retryRate: a(0.3, 'Refused customers who try again once', 'SIM_SPEC 8.3', '', 0, 1, 0.05),
  cancelRate: a(0.01, 'Paid orders cancelled before packing', 'not in the code or the documents', '', 0, 0.3, 0.01),
  substituteAccept: a(0.5, 'Substitutes accepted', 'the code only offers; the demo hub never accepts (app/demo_hub.py)', '', 0, 1, 0.05),
  rideKmh: a(25, 'Riding speed on road km', 'measured 23.6-28 km/h in Bhilai (docs/DESIGN.md:83-95)', 'km/h', 8, 40, 1),
  doorMin: a(3, 'Time at each door', 'HLD: 5 min per stop including the ride (p.12)', 'min', 1, 10, 0.5),
  loadBagS: a(15, 'Time to load a bag at the hub', 'not in the code or the documents', 's', 5, 120, 5),
  failRate: a(0.02, 'Failed deliveries', 'two thirds nobody home, the rest refused or not found; 2% keeps delivered fill rate near the HLD\'s 97%', '', 0, 0.3, 0.01),
  wrongCodeRate: a(0.02, 'Wrong door code per try', 'not in the code or the documents', '', 0, 0.6, 0.01),
  vehicleKind: a(0, 'Main delivery vehicle: 0 e-scooter, 1 battery cart, 2 electric auto, 3 bicycle', 'the app has no vehicles; payload, range, speed, charge time and cost of each are in engine/rules/vehicles.ts. Agents not given another vehicle below ride this one', '', 0, 3, 1),
  fleetAuto: a(0, 'Of the agents, on electric autos', 'a mixed fleet: these agents ride autos, the rest the main vehicle', '', 0, 6, 1),
  fleetCart: a(0, 'Of the agents, on battery carts', 'a mixed fleet', '', 0, 6, 1),
  fleetBike: a(0, 'Of the agents, on bicycles', 'a mixed fleet; a bicycle takes only short rounds (below) while a motor vehicle is on duty', '', 0, 6, 1),
  bikeMaxTripKm: a(8, 'Longest round a bicycle takes', 'ASSUMPTION: about 35 minutes of riding at 14 km/h, so a cargo bicycle keeps to the near part of a zone', 'km', 2, 20, 1),
  batteryHealth: a(1, 'Battery health', 'capacity left: 1 when new, 0.8 at the end of a traction battery\'s life (the usual mark); range scales with it', 'x', 0.5, 1, 0.05),
  swapMin: a(3, 'Battery swap at the hub takes', 'delivery e-scooter fleets in India swap batteries at a station in a few minutes; 0 = no swap station, so the vehicle is plugged in and waits for its charge. With plug charging alone an 80 km scooter runs flat by mid-afternoon: an agent rides about 108 km a day', 'min', 0, 20, 1),
  inrPerKWh: a(7.02, 'Electricity price', 'Chhattisgarh low-voltage EV-charging tariff 2025-26 (The Hitavada, 12 July 2025)', 'INR', 3, 15, 0.1),
  agentCostPerHour: a(90, 'Agent cost per hour', 'for delivery cost per order only', 'INR', 30, 300, 10),
  farmerKmh: a(36.6, 'Farmer scooter speed', 'measured run (docs/DESIGN.md 1.2)', 'km/h', 10, 60, 1),
  farmerRoadFactor: a(1.34, 'Farmer road km per straight km', 'measured run (docs/DESIGN.md 1.2)', 'x', 1, 2, 0.02),
  shrinkPerDay: a(0.0005, 'Units that vanish unseen each day', 'drives empty shelves and counts. A missing unit makes a pick short; the code then writes off that bin and opens a count, which finds the units still there, so baseline inventory accuracy reads well under 99.5% (see that metric)', '', 0, 0.05, 0.001),
  countsPerDay: a(4, 'Bins counted each afternoon', 'HLD: fast movers daily, others weekly', 'bins', 0, 18, 1),
  countDelayMin: a(20, 'A blind count is done after', 'someone has to walk to the bin', 'min', 1, 120, 1),
  q10: a(2.2, 'Q10: ageing speeds up this much per 10 °C', 'respiration of produce roughly doubles per 10 °C (NC State Extension, Postharvest Engineering); 2 to 3 is usual between 0 and 30 °C. With 30 °C in the hub chilled stock out of the cold ages about 7.8x (engine/rules/temperature.ts)', 'x', 1.5, 3.5, 0.1),
  ambientC: a(30, 'Room temperature in the hub', 'a hub with no air-conditioning in Bhilai; a heat wave is 40 °C and more, a December day about 22 °C', '°C', 15, 45, 1),
  coldRoomC: a(4, 'Cold-room temperature', 'the catalogue\'s shelf lives for chilled items are taken to hold at 4 °C; a room running warm ages them by Q10', '°C', 2, 20, 1),
  rescueBoost: a(0.5, 'Extra chance an item is bought at the rescue price', 'price response is not measured anywhere', '', 0, 2, 0.1),
  onTimeMin: a(50, 'On-time promise', 'the build makes no promise; the HLD\'s 2-hour slot would always be met here (median order-to-door is about 24 min), so the promise is 50 minutes, where the baseline meets the HLD\'s 95%', 'min', 20, 180, 5),
  stagingBags: a(40, 'Staging shelves hold', 'HLD: about 40 bags; packing waits when full', 'bags', 5, 80, 5),
  safetyBuffer: a(0, 'Safety buffer per item', 'the manager\'s setting; hides units from customers', 'units', 0, 20, 1),
  forecastBias: a(0, 'Forecast bias', 'cases C23 and C24', '', -0.8, 1, 0.05),
  ordersHour0: a(6, 'Shop opens at', 'HLD: hubs open 06:00-22:00', 'h', 0, 12, 1),
  ordersHour1: a(22, 'Shop closes at', 'HLD: hubs open 06:00-22:00', 'h', 12, 24, 1),
  itDown: a(0, 'IT outage', 'case C26: nothing reaches the server', '', 0, 1, 1),
  itBlip: a(0, 'Requests failing in a database failover', 'case C27: measured 2 failed calls in 14 s', '', 0, 1, 0.05),
  coldDown: a(0, 'Cold room down', 'case C10; set per hub', '', 0, 1, 1),
  hubClosed: a(0, 'Hub closed', 'case C13; nothing in the code sets a hub closed', '', 0, 1, 1),
  householdMode: a(0, 'Customers are households (agents)', 'off: customers are Poisson arrivals with no memory, as the HLD sizes them; on: households with pantries, habits, loyalty, churn and word of mouth (engine/sim/households.ts)', '', 0, 1, 1),
  subShare: a(0.5, 'Households on a subscription', 'exam A3: half the users order on demand, half subscribe; used in household mode', '', 0, 1, 0.05),
  hhPenetration: a(0.25, 'Share of households using us at the start', 'sets the market for word of mouth; not measured anywhere', '', 0.05, 0.9, 0.05),
  bassP: a(0.0002, 'Word of mouth: joining on its own, a day', 'Bass p; no Indian estimate found, so set where joining roughly balances leaving', '', 0, 0.01, 0.0001),
  bassQ: a(0.004, 'Word of mouth: joining because neighbours use us, a day', 'Bass q; no Indian estimate found', '', 0, 0.05, 0.001),
  churnMult: a(1, 'Churn', 'a multiplier on each household\'s weekly chance of leaving (mean 1.5% a week, Beta(1.5, 98.5))', 'x', 0, 10, 0.5),
  // ---- street selling of last-day stock by delivery partners (engine/sim/street.ts); off by default
  streetOn: a(0, 'Street selling of last-day stock', 'the team\'s idea (3 December 2026): a delivery partner takes stock in its last day round the zone on a cart and sells it at a discount, as a sabzi-wala does', '', 0, 1, 1),
  streetHour: a(15, 'Street round starts at', 'the quiet afternoon, before the evening peak needs the agents', 'h', 9, 20, 1),
  streetHours: a(2.5, 'Street round lasts', 'not measured anywhere', 'h', 0.5, 6, 0.5),
  streetStops: a(8, 'Stops on a street round', 'about one every 20 minutes', '', 2, 20, 1),
  streetDaysLeft: a(1, 'Street round takes stock with this many days left, or fewer', '0 = only stock in its last day; 1 = also stock that would be in its last day tomorrow (by the afternoon the app has usually sold the last-day stock at its rescue price)', 'days', 0, 3, 1),
  streetShare: a(0.7, 'Share of last-day stock taken out', 'the rest stays for the app to sell at its rescue price', '', 0.1, 1, 0.05),
  streetDiscount: a(0.4, 'Street price: off the list price', 'deeper than the app\'s 30% rescue discount, to sell out on the day', '', 0, 0.8, 0.05),
  streetCommission: a(0.15, 'Partner\'s commission on street sales', 'the team\'s idea: a higher commission than on deliveries, paid on top of hourly pay', '', 0, 0.5, 0.01),
  streetBuyersPerStop: a(4, 'People who stop at the cart, per stop', 'not measured anywhere', '', 0, 20, 0.5),
  streetBuyChance: a(0.4, 'Chance one of them buys, before the discount', 'raised by the discount: × (1 + discount)', '', 0, 1, 0.05),
  // ---- accounts (engine/accounts.ts)
  staffCostPerHour: a(75, 'Hub staff pay per hour', 'pickers and receivers; about Rs 15,000 a month for 26 eight-hour days', 'INR', 30, 300, 5),
  hubFixedPerDay: a(2000, 'Hub rent, cold-room power and overheads a day', 'about Rs 35,000 a month rent for a small store in Bhilai, plus the cold room\'s electricity, water and security', 'INR', 0, 10000, 100),
  paymentFeeRate: a(0.02, 'Payment gateway fee', 'the usual 2% of the order value for cards and UPI through a gateway', '', 0, 0.05, 0.005),
  deliveryFeeINR: a(0, 'Delivery fee charged per order', 'the app charges none; a slider to see what one would do to the accounts (it does not change demand here)', 'INR', 0, 60, 5),
  itPerHubDay: a(100, 'Servers and software, a hub a day', 'the digital side is a few hundred dollars a month for the whole network (agents_and_sizing.md 2.3)', 'INR', 0, 1000, 10),
  motherLeadDays: a(1, 'Mother-hub lead time', 'case C25; the code has no truck travel', 'days', 0.5, 5, 0.5),
} satisfies Record<string, ParamDef>;

export type ParamKey = keyof typeof PARAM_DEFS;
export type Params = { [K in ParamKey]: number };

export function defaultParams(): Params {
  const p = {} as Params;
  for (const k of Object.keys(PARAM_DEFS) as ParamKey[]) p[k] = PARAM_DEFS[k].value;
  return p;
}
/** Validate and clamp a lever value: never NaN, always inside the slider's range. */
export function clampParam(key: ParamKey, value: number): number {
  const d = PARAM_DEFS[key];
  if (!Number.isFinite(value)) return d.value;
  return Math.min(d.max, Math.max(d.min, value));
}

// Share of a day's lookups in each hour of India time. ASSUMPTION shaped on HLD p.11: two peaks (06:00-11:00 and
// 17:00-23:00), the busiest hour 12% of the day. The shop is shut outside 06:00-22:00.
export const HOUR_SHARE = [0, 0, 0, 0, 0, 0, 5, 8, 10, 9, 7, 4, 3, 3, 3, 3, 4, 7, 10, 12, 9, 3, 0, 0].map((x) => x / 100);

// How often each produce item is wanted, relative. ASSUMPTION (SIM_SPEC 8.3): tomato, onion, potato high; leafy
// greens and herbs medium; fruit medium.
export const POPULARITY: Record<string, number> = {
  Tomato: 14, Onion: 18, Potato: 18, Carrot: 5, Cauliflower: 5, Okra: 4, Brinjal: 4, 'Green chilli': 6,
  Spinach: 5, Coriander: 7, Banana: 10, Guava: 4,
};
// With these weights 54% of units wanted are chilled items. A hub has 600 chilled units of shelf (4 bins x 150),
// so the mix is set where a day's chilled stock, with its safety stock, still fits the cold room (docs/MODEL.md).
// Basket: 1-3 lines, 1-2 units each. Source: scripts/simulate_orders.py:41-56.
export const LINES_WEIGHTS = [0.3, 0.4, 0.3];
export const TWO_UNITS_CHANCE = 0.4;
export const START_WEEKDAY = 0;      // day 0 (the hidden warm-up day) is Monday 30 November 2026; day 1 is Tuesday 1 December
export const START_LABEL = '2026-11-30';
