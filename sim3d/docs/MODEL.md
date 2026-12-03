# The model

What the simulator does and where each rule comes from. Three kinds of thing are kept apart:

1. **Rules from the code.** Ported from the team repository (`main` at `0a3211a`). Each carries a comment with `file:line` in the source, and the pure ones are tested against the Python's answers (`tests/engine/rules.test.ts`).
2. **Design, not yet in the app.** Described in `docs/DESIGN.md` or the HLD but not built. Simulated here and labelled.
3. **Assumptions.** Values neither the code nor the documents give. All are in `engine/params.ts`, marked ASSUMPTION with a reason, and each has a slider.

## Rules from the code

| Rule | Where it lives here | Source in the team repository |
| --- | --- | --- |
| Distance (haversine), ETA quote 2 + 3 × km (+5 busy) | `engine/geo/distance.ts` | `app/modules/serviceability/service.py:28-34, 74-78` |
| Zones: H3 resolution 9, cell centre within the radius, nearer hub wins; a busy hub serves 0.7 × radius | `engine/geo/zones.ts` | `serviceability/service.py:81-104`, `app/config.py:211-213` |
| Opening a hub: inside a city, ≥ 0.5 km from others, unique name, 18 bins, zones rebuilt | `engine/sim/sim.ts` (`openHub`) | `serviceability/service.py:130-176` |
| ATP = on hand − reserved − buffer; all-or-nothing hold of 10 minutes; sweeper every 30 s | `engine/sim/customers.ts` | `inventory/service.py:135-209`, `app/config.py:66-68` |
| Payment writes order, job and tasks; `hold_expired`, `price_changed` | `engine/sim/customers.ts` (`pay`) | `orders/service.py:160-222` |
| FEFO allocation by (use-by, walk_seq), minus units promised | `engine/sim/customers.ts` (`allocate`) | `inventory/service.py:767-798` |
| Batch picking: 3 at once when ≥ 4 wait; route by (walk_seq, tote) | `engine/sim/picking.ts` | `pickpack/service.py:64-108`, `app/config.py:111-112` |
| Empty shelf, in the code's order: the missing units leave the count; the line moves to another bin (never the same bin) only as far as stock nobody else holds allows; the rest is dropped and refunded; every batch of the item in that bin loses its unpromised units, never below what carts hold; substitute offer; blind count | `engine/sim/picking.ts` (`reportShort`) | `pickpack/service.py:280-349`, `inventory/service.py:697-745` |
| Pack commits the sale; busy above 5 unpacked orders; late bag after 5 minutes | `engine/sim/picking.ts`, `engine/sim/sim.ts` | `fulfilment/service.py:86-98`, `app/config.py:102-108` |
| Pooling: due at ≥ 4 orders or 10 minutes; ≤ 6 per trip by compass bearing; every permutation; km × 1.7; agent free longest | `engine/rules/pooling.ts`, `engine/sim/delivery.ts` | `delivery/service.py:54-148` |
| Door code: HMAC-SHA256 of "door-code:<id>", 4 digits, 5 tries | `engine/rules/doorcode.ts` | `orders/service.py:61-66`, `app/config.py:164` |
| Farm supply: drop slot 06:00–09:00, hub choice within 60 km (5 tried), `too_old`, kg → packs + trim, batch L<id> | `engine/rules/intake.ts`, `engine/sim/supply.ts` | `farms/service.py:107-275` |
| Rescue price: last day, 30% off, at least ₹1 (Python rounding) | `engine/rules/rescue.ts` | `catalogue/service.py:24-31` |
| Expiry job hourly; near-expiry flag at 2 days; counts auto-applied up to ₹500 | `engine/sim/upkeep.ts` | `app/background.py`, `inventory/counts.py:210-221`, `app/config.py:75-79` |
| Forecast models, reorder point, target stock, WAPE | `engine/rules/forecast.ts` | `forecasting/service.py:73-74, 86-129` |
| Network planning: misses + 5 × requests, greedy sites | `engine/rules/planning.ts` | `network_planning/service.py:63-103` |
| Substitutes: same category, no dearer, nearest in price | `engine/rules/substitute.ts` | `pickpack/service.py:201-207` |
| The KPI formulas | `engine/metrics/registry.ts` | `dashboard/service.py:113-208` and the modules it calls |

Quirks of the code that are kept on purpose: a `listed` lot never expires, so a farmer who does not come keeps the hub's capacity; an order has no "picking" status and can be cancelled until a picker claims it; a failed delivery's units stay sold; units are whole and trim leaves stock.

## Design, not yet in the app (simulated and labelled)

- **Hubs ask farms for stock** (DESIGN §5.1, HLD flow D). Each evening at 21:00, per hub and item: request = forecast for tomorrow + safety stock (1.65 × σ, the code's own formula) + margin − on the shelf − on its way. A zone is never asked for more than its bins can take (the cap the code puts on replenishment); when a zone is too small for everything asked, every item in it is cut by the same share. A listed lot counts as on its way only until its drop window shuts, so the lot of a farmer who never came does not shrink the next night's request. Farms within 60 km are ranked by distance × (1 + rejection rate); each accepts with probability 0.8 (HLD p.16); a request is split over two or three farms (HLD p.10). This is what sizes each morning's lots: the code has no rule for how much farmers list.
- **A returned bag** (DESIGN §4.7): written off as waste; its units stay sold, as in the code.
- **Agents' movement and travel times:** the code has no travel. Agents ride straight legs at an assumed speed; farmers likewise.
- **A farmer who finds the hub shut or its cold room down** is sent to the next hub the code's own rule would choose.

## Schedules added here

In the app these happen only when a manager asks. Here: the forecast and the requests to farms run nightly at 21:00; 4 bins per hub are counted at 14:00; the site planner runs every 30 minutes. The app says so on screen.

## The run

- Day 0 is a hidden warm-up day (Monday 30 November 2026). The visible run starts at 05:00 on day 1, Tuesday 1 December 2026.
- 60 days of generated sales history feed the first forecast, in the shape of `scripts/generate_sales.py`: Poisson, weekend ×1.35, two festival days ×2. The level comes from the simulator's own demand model.
- The same seed and the same lever log give the same run, byte for byte. Each customer has their own random stream, so the same person arrives at the same moment in a baseline run and a hindered one.
- Hour-of-day share of lookups: 06:00 5%, 07:00 8%, 08:00 10%, 09:00 9%, 10:00 7%, 11:00 4%, 12:00 3%, 13:00 3%, 14:00 3%, 15:00 3%, 16:00 4%, 17:00 7%, 18:00 10%, 19:00 12%, 20:00 9%, 21:00 3% (two peaks, busiest hour 12%, HLD p.11).
- Item weights: Tomato 14, Onion 18, Potato 18, Carrot 5, Cauliflower 5, Okra 4, Brinjal 4, Green chilli 6, Spinach 5, Coriander 7, Banana 10, Guava 4.

## Geography

Cities, hubs, farms and demand clusters are frozen in `data/region.json` (made by `tools/make_region.ts`, world seed 42). BH-01 to BH-04 are the code's hubs. RP-01 to RP-03 were placed by the planner's own greedy rule on Raipur's demand. Durg's and Raipur's radii, Raipur's clusters, the 100 extra farms and the mother hub at Kumhari are assumptions (SIM_SPEC 7).

## Settings from the code

| Setting | What it is | Value | Slider range | Source |
| --- | --- | --- | --- | --- |
| `holdMinutes` | Cart hold lasts | 10 min | 1–30 | app/config.py:66 |
| `sweepS` | Hold sweeper runs every | 30 s | 5–120 | app/config.py:68 |
| `expiryIntervalS` | Expiry job runs every | 3600 s | 600–7200 | app/config.py:78 |
| `nearExpiryDays` | Near-expiry flag at | 2 days | 0–5 | app/config.py:79 |
| `rescueWithinDays` | Rescue price in the last | 1 days | 0–3 | app/config.py:130 |
| `rescueDiscount` | Rescue discount | 0.3 | 0–0.9 | app/config.py:131 |
| `minShelfLife` | Least shelf life left at the dock | 0.5 | 0–1 | app/config.py:88 |
| `batchPickBacklog` | Batch picking starts at a backlog of | 4 orders | 1–20 | app/config.py:111 |
| `batchSize` | Orders per batch walk | 3 orders | 1–6 | app/config.py:112 |
| `busyBacklog` | Hub is busy above | 5 unpacked orders | 1–30 | app/config.py:102 |
| `busyRadiusFactor` | A busy hub serves this share of its radius | 0.7 | 0.3–1 | app/config.py:213 |
| `stallMin` | A pick is stalled after | 5 min | 1–30 | app/config.py:105 |
| `riderWaitMin` | A bag is late for its rider after | 5 min | 1–30 | app/config.py:108 |
| `poolMinOrders` | A trip leaves when this many orders wait | 4 orders | 1–8 | app/config.py:158 |
| `poolMaxWaitMin` | ...or the oldest has waited | 10 min | 0–60 | app/config.py:159 |
| `tripMaxOrders` | Most orders on one trip | 6 orders | 1–8 | app/config.py:160 |
| `roadFactor` | Road km per straight km | 1.7 x | 1–2.5 | app/config.py:163 |
| `doorCodeTries` | Door code tries | 5 | 1–10 | app/config.py:164 |
| `deliveryCheckS` | Trip timer runs every | 30 s | 5–120 | app/config.py:165 |
| `hubSearchKm` | A farm looks for a hub within | 60 km | 5–100 | app/config.py:124 |
| `hubCandidates` | Nearest hubs tried for a lot | 5 | 1–8 | app/config.py:125 |
| `intakeStartHour` | Drop window opens at | 6 h | 4–10 | app/config.py:147 |
| `intakeHours` | Drop window lasts | 3 h | 1–6 | app/config.py:148 |
| `overTolerance` | A lot may weigh this much over its listing | 0.1 | 0–0.5 | app/config.py:150 |
| `listingMaxKg` | Largest lot | 2000 kg | 100–4000 | app/config.py:144 |
| `leadTimeDays` | Lead time used for the reorder point | 1 days | 0.5–5 | app/config.py:82 |
| `serviceZ` | Service level z | 1.65 | 0–3 | app/config.py:83 |
| `coverDays` | Days of stock above the reorder point | 3 days | 1–7 | app/config.py:84 |
| `replenishMin` | Grocery replenishment runs every | 15 min | 5–120 | app/config.py:86 |
| `countAutoApprove` | A count difference applies itself up to | 500 INR | 0–5000 | app/config.py:75 |
| `freshShelfDays` | Fresh means a shelf life of at most | 7 days | 1–14 | app/config.py:99 |
| `kpiWindowDays` | The code's KPI window | 30 days | 1–60 | app/config.py:97 |
| `forecastTestDays` | Forecast backtest | 14 days | 7–28 | app/config.py:94 |
| `hubMinGapKm` | A new hub must be this far from others | 0.5 km | 0.1–3 | app/config.py:137 |
| `requestWeight` | A request for delivery counts as this many misses | 5 | 1–20 | app/config.py:141 |
| `newSiteRadiusKm` | Radius of a suggested hub | 3 km | 1–6 | app/config.py:216 |
| `packMinutes` | ETA quote: pack time | 2 min | 0–10 | app/config.py:221 |
| `minutesPerKm` | ETA quote: minutes per km | 3 min | 1–8 | app/config.py:222 |
| `busyPenaltyMin` | ETA quote: extra when busy | 5 min | 0–20 | app/config.py:223 |
| `farmShareOfPrice` | A farm asks this share of the selling price | 0.55 | 0.2–0.9 | app/demo_supply.py:64 |
| `weekendFactor` | Weekend demand | 1.35 x | 1–2 | scripts/generate_sales.py:44 |
| `festivalFactor` | Festival-day demand | 2 x | 1–4 | scripts/generate_sales.py:45 |
| `relayIntervalS` | Event relay runs every | 0.2 s | 0.1–5 | app/config.py:117 |
| `demoSupplyMinUnits` | Demo farms top up an item under | 6 units | 1–30 | app/config.py:182 |
| `hubCapacityKg` | Hub capacity for produce | 5000 kg | 100–8000 | app/models.py:67-71 (capacity_kg) |

## Values from the HLD

| Setting | What it is | Value | Slider range | Source |
| --- | --- | --- | --- | --- |
| `farmAcceptRate` | A farmer accepts a stock request | 0.8 | 0–1 | HLD p.16 |
| `noShowRate` | Farmers who miss their drop | 0.05 | 0–0.6 | HLD p.16 |
| `arrivalJitterMin` | Farmers arrive within +/- this of their time | 20 min | 0–90 | HLD p.16 |

## Assumptions

| Setting | What it is | Default | Slider range | Reason |
| --- | --- | --- | --- | --- |
| `pickers` | Pickers per hub | 4 | 0–10 | HLD peak staffing: 4 packers (p.11) |
| `receivers` | Receivers (QC stations) per hub | 2 | 0–6 | HLD peak staffing: 2 QC stations (p.11) |
| `agents` | Delivery agents per hub | 5 | 0–12 | HLD peak staffing: 5 agents (p.11) |
| `walkStepS` | Walk time per bin step | 2 s | 0.5–6 | a small room; the repo counts 2 x the furthest walk_seq per walk (scripts/compare_picking.py:29-32) |
| `scanS` | Scan time per unit | 3 s | 1–10 | not in the code or the documents |
| `packS` | Pack time per order | 20 s | 5–240 | set so the baseline order-to-packed p90 is near the 120 s target; the HLD's 4 min is the slow end |
| `packExtraToteS` | Extra pack time per extra tote | 10 s | 0–60 | sorting totes at the desk |
| `claimS` | Time to claim an order | 3 s | 0–20 | one tap on the handheld |
| `pickSpeed` | Picking speed | 1 x | 0.25–2 | a multiplier on walk, scan and pack times |
| `batchPickingOn` | Batch picking on | 1 | 0–1 | the code's rule, with a switch for case C8 |
| `randomSlotting` | Random home bins (poor slotting) | 0 | 0–1 | case C9; the code slots by velocity |
| `weighBaseMin` | Weigh and grade a lot: base | 3 min | 1–10 | HLD: QC 5 min per lot (p.11) |
| `weighPer10KgMin` | Weigh and grade: extra per 10 kg | 1 min | 0–4 | bigger lots take longer |
| `receiverSpeed` | Receiving speed | 1 x | 0.25–2 | a multiplier on weighing and putaway |
| `putawayS` | Putaway time per bin portion | 15 s | 5–60 | not in the code or the documents |
| `lateMeanMin` | Farmers arrive late by (mean) | 0 min | 0–240 | case C3 |
| `rejectMean` | Mean share of a lot rejected | 0.03 | 0–0.5 | one real lot lost 1.5% (handbook 6-metrics:124); the HLD target is under 8% |
| `supplyMult` | Supply offered by farms | 1 x | 0–2 | case C2: a multiplier on the kg farms bring |
| `harvestAgeDays` | Extra days since harvest at drop | 0 days | 0–4 | case C5 |
| `requestMargin` | Extra margin on the nightly request to farms | 0.2 | 0–1 | design 5.1 asks for forecast + margin; the request already adds the safety stock z x sigma |
| `demandMult` | Demand | 1 x | 0–5 | a multiplier on customer arrivals |
| `tasteNoise` | Day-to-day swing in what people want | 0.25 | 0–0.8 | each item is wanted more on some days and less on others (log-normal, this s.d.); it brings the forecast error near the 29% measured on generated sales (handbook, metrics) |
| `festival` | Festival day | 0 | 0–1 | HLD p.11: about 2x; switches the festival factor on |
| `peakMult` | Peak-hour demand | 1 x | 1–5 | HLD design peak is 4x an average hour; multiplies 18:00-20:59 |
| `newAreaMult` | Demand in Risali and Kumhari | 1 x | 0–10 | case C16: areas outside every zone |
| `requestRate` | Turned-away customers who ask for delivery | 0.25 | 0–1 | not in the code or the documents |
| `browseMaxS` | Longest time between seeing the shop and checking out | 180 s | 30–600 | the gap in which stock can sell out |
| `abandonRate` | Holds never paid | 0.05 | 0–0.8 | SIM_SPEC 8.3: 5% let the hold expire |
| `releaseRate` | Holds released by the customer | 0.05 | 0–0.5 | SIM_SPEC 8.3 |
| `payMinMin` | Fastest payment | 1 min | 0.2–5 | SIM_SPEC 8.3: 90% pay within 1-6 min |
| `payMaxMin` | Slowest payment | 6 min | 1–9.5 | SIM_SPEC 8.3 |
| `payFail` | Payments failing | 0 | 0–1 | case C17: a payment outage |
| `retryRate` | Refused customers who try again once | 0.3 | 0–1 | SIM_SPEC 8.3 |
| `cancelRate` | Paid orders cancelled before packing | 0.01 | 0–0.3 | not in the code or the documents |
| `substituteAccept` | Substitutes accepted | 0.5 | 0–1 | the code only offers; the demo hub never accepts (app/demo_hub.py) |
| `rideKmh` | Riding speed on road km | 25 km/h | 8–40 | measured 23.6-28 km/h in Bhilai (docs/DESIGN.md:83-95) |
| `doorMin` | Time at each door | 3 min | 1–10 | HLD: 5 min per stop including the ride (p.12) |
| `loadBagS` | Time to load a bag at the hub | 15 s | 5–120 | not in the code or the documents |
| `failRate` | Failed deliveries | 0.02 | 0–0.3 | two thirds nobody home, the rest refused or not found; 2% keeps delivered fill rate near the HLD's 97% |
| `wrongCodeRate` | Wrong door code per try | 0.02 | 0–0.6 | not in the code or the documents |
| `vehicleKind` | Main delivery vehicle: 0 e-scooter, 1 battery cart, 2 electric auto, 3 bicycle | 0 | 0–3 | the app has no vehicles; payload, range, speed, charge time and cost of each are in engine/rules/vehicles.ts. Agents not given another vehicle below ride this one |
| `fleetAuto` | Of the agents, on electric autos | 0 | 0–6 | a mixed fleet: these agents ride autos, the rest the main vehicle |
| `fleetCart` | Of the agents, on battery carts | 0 | 0–6 | a mixed fleet |
| `fleetBike` | Of the agents, on bicycles | 0 | 0–6 | a mixed fleet; a bicycle takes only short rounds (below) while a motor vehicle is on duty |
| `bikeMaxTripKm` | Longest round a bicycle takes | 8 km | 2–20 | ASSUMPTION: about 35 minutes of riding at 14 km/h, so a cargo bicycle keeps to the near part of a zone |
| `batteryHealth` | Battery health | 1 x | 0.5–1 | capacity left: 1 when new, 0.8 at the end of a traction battery's life (the usual mark); range scales with it |
| `swapMin` | Battery swap at the hub takes | 3 min | 0–20 | delivery e-scooter fleets in India swap batteries at a station in a few minutes; 0 = no swap station, so the vehicle is plugged in and waits for its charge. With plug charging alone an 80 km scooter runs flat by mid-afternoon: an agent rides about 108 km a day |
| `inrPerKWh` | Electricity price | 7.02 INR | 3–15 | Chhattisgarh low-voltage EV-charging tariff 2025-26 (The Hitavada, 12 July 2025) |
| `agentCostPerHour` | Agent cost per hour | 90 INR | 30–300 | for delivery cost per order only |
| `farmerKmh` | Farmer scooter speed | 36.6 km/h | 10–60 | measured run (docs/DESIGN.md 1.2) |
| `farmerRoadFactor` | Farmer road km per straight km | 1.34 x | 1–2 | measured run (docs/DESIGN.md 1.2) |
| `shrinkPerDay` | Units that vanish unseen each day | 0.0005 | 0–0.05 | drives empty shelves and counts. A missing unit makes a pick short; the code then writes off that bin and opens a count, which finds the units still there, so baseline inventory accuracy reads well under 99.5% (see that metric) |
| `countsPerDay` | Bins counted each afternoon | 4 bins | 0–18 | HLD: fast movers daily, others weekly |
| `countDelayMin` | A blind count is done after | 20 min | 1–120 | someone has to walk to the bin |
| `q10` | Q10: ageing speeds up this much per 10 °C | 2.2 x | 1.5–3.5 | respiration of produce roughly doubles per 10 °C (NC State Extension, Postharvest Engineering); 2 to 3 is usual between 0 and 30 °C. With 30 °C in the hub chilled stock out of the cold ages about 7.8x (engine/rules/temperature.ts) |
| `ambientC` | Room temperature in the hub | 30 °C | 15–45 | a hub with no air-conditioning in Bhilai; a heat wave is 40 °C and more, a December day about 22 °C |
| `coldRoomC` | Cold-room temperature | 4 °C | 2–20 | the catalogue's shelf lives for chilled items are taken to hold at 4 °C; a room running warm ages them by Q10 |
| `rescueBoost` | Extra chance an item is bought at the rescue price | 0.5 | 0–2 | price response is not measured anywhere |
| `onTimeMin` | On-time promise | 50 min | 20–180 | the build makes no promise; the HLD's 2-hour slot would always be met here (median order-to-door is about 24 min), so the promise is 50 minutes, where the baseline meets the HLD's 95% |
| `stagingBags` | Staging shelves hold | 40 bags | 5–80 | HLD: about 40 bags; packing waits when full |
| `safetyBuffer` | Safety buffer per item | 0 units | 0–20 | the manager's setting; hides units from customers |
| `forecastBias` | Forecast bias | 0 | -0.8–1 | cases C23 and C24 |
| `ordersHour0` | Shop opens at | 6 h | 0–12 | HLD: hubs open 06:00-22:00 |
| `ordersHour1` | Shop closes at | 22 h | 12–24 | HLD: hubs open 06:00-22:00 |
| `itDown` | IT outage | 0 | 0–1 | case C26: nothing reaches the server |
| `itBlip` | Requests failing in a database failover | 0 | 0–1 | case C27: measured 2 failed calls in 14 s |
| `coldDown` | Cold room down | 0 | 0–1 | case C10; set per hub |
| `hubClosed` | Hub closed | 0 | 0–1 | case C13; nothing in the code sets a hub closed |
| `householdMode` | Customers are households (agents) | 0 | 0–1 | off: customers are Poisson arrivals with no memory, as the HLD sizes them; on: households with pantries, habits, loyalty, churn and word of mouth (engine/sim/households.ts) |
| `subShare` | Households on a subscription | 0.5 | 0–1 | exam A3: half the users order on demand, half subscribe; used in household mode |
| `hhPenetration` | Share of households using us at the start | 0.25 | 0.05–0.9 | sets the market for word of mouth; not measured anywhere |
| `bassP` | Word of mouth: joining on its own, a day | 0.0002 | 0–0.01 | Bass p; no Indian estimate found, so set where joining roughly balances leaving |
| `bassQ` | Word of mouth: joining because neighbours use us, a day | 0.004 | 0–0.05 | Bass q; no Indian estimate found |
| `churnMult` | Churn | 1 x | 0–10 | a multiplier on each household's weekly chance of leaving (mean 1.5% a week, Beta(1.5, 98.5)) |
| `streetOn` | Street selling of last-day stock | 0 | 0–1 | the team's idea (3 December 2026): a delivery partner takes stock in its last day round the zone on a cart and sells it at a discount, as a sabzi-wala does |
| `streetHour` | Street round starts at | 15 h | 9–20 | the quiet afternoon, before the evening peak needs the agents |
| `streetHours` | Street round lasts | 2.5 h | 0.5–6 | not measured anywhere |
| `streetStops` | Stops on a street round | 8 | 2–20 | about one every 20 minutes |
| `streetDaysLeft` | Street round takes stock with this many days left, or fewer | 1 days | 0–3 | 0 = only stock in its last day; 1 = also stock that would be in its last day tomorrow (by the afternoon the app has usually sold the last-day stock at its rescue price) |
| `streetShare` | Share of last-day stock taken out | 0.7 | 0.1–1 | the rest stays for the app to sell at its rescue price |
| `streetDiscount` | Street price: off the list price | 0.4 | 0–0.8 | deeper than the app's 30% rescue discount, to sell out on the day |
| `streetCommission` | Partner's commission on street sales | 0.15 | 0–0.5 | the team's idea: a higher commission than on deliveries, paid on top of hourly pay |
| `streetBuyersPerStop` | People who stop at the cart, per stop | 4 | 0–20 | not measured anywhere |
| `streetBuyChance` | Chance one of them buys, before the discount | 0.4 | 0–1 | raised by the discount: × (1 + discount) |
| `staffCostPerHour` | Hub staff pay per hour | 75 INR | 30–300 | pickers and receivers; about Rs 15,000 a month for 26 eight-hour days |
| `hubFixedPerDay` | Hub rent, cold-room power and overheads a day | 2000 INR | 0–10000 | about Rs 35,000 a month rent for a small store in Bhilai, plus the cold room's electricity, water and security |
| `paymentFeeRate` | Payment gateway fee | 0.02 | 0–0.05 | the usual 2% of the order value for cards and UPI through a gateway |
| `deliveryFeeINR` | Delivery fee charged per order | 0 INR | 0–60 | the app charges none; a slider to see what one would do to the accounts (it does not change demand here) |
| `itPerHubDay` | Servers and software, a hub a day | 100 INR | 0–1000 | the digital side is a few hundred dollars a month for the whole network (agents_and_sizing.md 2.3) |
| `motherLeadDays` | Mother-hub lead time | 1 days | 0.5–5 | case C25; the code has no truck travel |

## Cause and effect

The graph of SIM_SPEC §5 is in `engine/metrics/causal.ts` (105 links). It explains; it drives nothing. Loops: Busy shrink (balancing); Batching (balancing); Censored demand (reinforcing); Agent spiral (reinforcing); Freshness (reinforcing); Network growth (slow balancing).

## Decisions

Where the brief, the spec and the code left a choice, or where I departed from the brief.

1. **Plain three.js, not React Three Fiber.** The 3D views are a few instanced meshes updated every frame from the worker's pictures; plain three.js does that with less machinery. It also avoids drei's text component, which fetches a font from the internet unless told otherwise. React is used for the panels.
2. **Baseline demand is about 205 orders a hub a day, not the HLD's 300.** A hub in the code has 600 chilled units of shelf (4 bins × 150) and 9 of the 12 produce items are chilled. With one drop a day, a day's chilled stock plus its safety stock must fit those 600 units. At 300 orders a day it does not, and every chilled item's request is cut. So the baseline runs at the volume the code's shelves can carry, and the item mix leans to the staples (onion, potato, banana are ambient). This is a finding about the design, not a tuning trick: **the cold room, not the pickers or the agents, is what limits a hub.**
3. **Baseline stock-outs after 10:00 are about 2% on a weekday and about 4% at the weekend** (target ≤ 2%). Three causes, all from the documents: 5% of farmers miss their drop (HLD p.16) and there is one drop a day, so an item whose lot does not come is out until tomorrow; items sell out in the evening by design, since safety stock covers 95% of days; and weekend demand is 1.35× a weekday's against the same cold room (decision 2). Cases C1 and C2 magnify exactly this.
4. **Baseline wastage and spoilage are near zero.** The nightly request nets off what is on the shelf, and FEFO sells the oldest first, so stock turns within a day. Waste appears when demand falls (C15), when the cold room fails (C10), or when a bag comes back.
5. **Produce ages by temperature (Q10), which gives about 7.8× out of the cold, not the spec's 4×.** Respiration of produce roughly doubles per 10 °C; with Q10 = 2.2, a cold room at 4 °C and a hub at 30 °C, chilled stock out of the cold ages about 7.8× (`engine/rules/temperature.ts`). The model first used a plain 8× for the same reason: at 4× a six-hour failure costs 18 hours of shelf life, which a hub that sells its stock within a day absorbs without one write-off. A cold room running warm (C28) and a heat wave that ages ambient stock above 30 °C (C29) come from the same rule.
6. **C7 is "pickers 4 → 1, and the one left at 40% speed".** With the assumed pick times, one picker at full speed, helped by batch picking, carries a 200-order day without the hub turning busy. That is itself worth saying in the demo: **batch picking makes a hub robust to losing pickers.** The case needs the slower picker to push the queue past 5.
7. **C8 (batching off) is judged against C7**, because without a queue no batch would form in either run.
8. **The on-time promise is 50 minutes**, not the HLD's 2-hour slot, which every order here would meet (median order-to-door is about 24 minutes).
9. **C23 (forecast +40%) raises stock and near-expiry units but not write-offs**, for the reason in decision 4. The bigger requests overfill the cold room, so every chilled item's request is cut by the same share.
10. **C5 (old produce) lowers the share sold at the rescue price**, where the spec expected it to rise: spinach, the item that is always in its last day, is refused outright as too old.
11. **C11 (hub full) is measured by lots sent elsewhere and lost lines**, not by farm-to-hub distance, which can fall when a lot goes to the hub nearest its farm.
12. **Only the smallest unit of each item is stocked** (the code's default at intake), so "Tomato 1 kg" never appears.
13. **Sales are counted by India's day.** The code buckets them by UTC day (05:30 to 05:30 in India).
14. **A use-by date runs to the end of its day;** time outside the cold takes hours off the end, so a batch can run out mid-day.
15. **Whether a farmer comes, and how late, is settled half an hour before the window opens**, so a lever pulled in the morning acts on that morning's lots.
16. **Each item's demand swings from day to day** (log-normal, s.d. 0.25, an assumption). It brings the forecast error to about 28%, close to the 29% the team measured on generated sales.
17. **Staff shifts are not modelled.** The shop is open 06:00–22:00 and staff are there whenever there is work; utilisation is measured against 06:00–22:00.
18. **Two cases may hold the same setting.** The newer case's value shows while both run; when one ends the other's value shows; when the last ends the setting returns to what it was before any case (a slider moved meanwhile is what it returns to).
19. **A batch refused at the scan because it expired is written off as expiry**, and only that batch is avoided; the code writes it off as "not found" and avoids the whole bin. Here the fresh batch beside it is really on the shelf, so the picker takes it.
20. **A crate slot is taken when packing starts**, not when it ends, so two pickers never pack for the same free slot. A picker with a bag and no free slot waits (the code has no rule for a full staging shelf).
21. **A payment is refused the moment the hold's ten minutes are up**, even if the 30-second sweeper has not passed yet, as in the code (`orders/service.py`, `hold_expired`).
22. **Vehicles have a payload, a range and a cost** (`engine/rules/vehicles.ts`): an e-scooter (25 kg, 80 km), the exam's battery cart (50 kg, 40 km, Rs 40,000) and electric auto (300 kg, 70 km, Rs 2,00,000). A trip stops taking orders at the payload (the longest-waiting order always goes); a vehicle that cannot make its next round goes on charge. Up to 7 stops the route is the code's exact one; an auto's 25 stops are routed by nearest-neighbour and 2-opt.
23. **The hub swaps batteries in 3 minutes by default.** On a plug alone an 80 km scooter runs flat by mid-afternoon, because an agent rides about 108 km a day; on-time delivery then falls from 97% to 67% (case C30). Swap stations are how delivery e-scooter fleets in India run.
24. **Delivery cost counts the agent, the vehicle and the electricity**: pay at Rs 90 an hour on duty, the vehicle's price over its life plus upkeep spread over the 16 open hours, and kWh × Rs 7.02 (Chhattisgarh's EV tariff). At this model's small baskets (about 1.6 kg) that is about Rs 38 an order and Rs 23 a kg; the exam's 10.7 kg orders bring it to about Rs 2 a kg (the Sizing panel).
25. **Electric autos cost more per kg here, not less** (C32): a 300 kg auto is cheap per kg only when it is full, and at 205 orders a hub a day it is not. Autos suit scheduled subscription rounds at the exam's scale; carts and scooters suit on-demand orders.
26. **Households as agents are a switch, off by default** (`engine/sim/households.ts`), so every statistical result above stays as it was. On, each household keeps a pantry and shops when it runs low (or gets a subscription delivery twice a week), picks us or another shop by a logit, reacts to a failed shop with the published grocery shares, learns from each delivery, may leave (Beta-distributed weekly chance, raised when unhappy), and new ones join by Bass word of mouth. The household count is set so orders match the statistical model (about 205 a hub a day over a week at seed 42). Every coefficient is an assumption to be fitted to order logs.
28. **A mixed fleet: the smallest free vehicle that can take every waiting order takes the trip.** With one kind of vehicle on duty the code's rule stands (the agent free longest). A cargo bicycle (15 kg, 3 stops, 14 km/h, no battery) takes only rounds up to 8 km while a motor vehicle is on duty; a long round waits for one. At seed 42 an auto among four scooters gets about 7% of trips, since a queue rarely outgrows a scooter, and lowers profit (C33); two bicycles for two scooters cut costs slightly but on-time delivery falls from 97% to 90% (C34).
29. **Street selling is off by default** (`engine/sim/street.ts`; the team's idea, 3 December 2026). At 15:00 a partner, on a cart if one is free, takes 70% of the free stock with a day or less left round the zone, sells it at 40% off at eight stops, and earns 15% commission. Unsold stock comes back to its shelf, or is written off if it is in its last day. Because a hub here sells its stock within a day, there is little to take: about Rs 2,000 of street sales in three days across seven hubs, a small gain in profit, and more lines the app cannot sell (C35). It pays when there is surplus (a forecast too high, a slump, a cold room that has failed).
30. **The accounts** (`engine/accounts.ts`) count income (app sales, delivery fees, street sales) against the produce bought, riders' pay and commission, vehicles, electricity, hub staff, rent and power, payment fees and servers. Every rate is an ASSUMPTION with a slider. At seed 42 a hub loses about Rs 10,000 a day: 205 small orders (about Rs 81 each) leave about Rs 34 each after produce and fees, against about Rs 17,000 a day of people, rent and vehicles paid by the hour, so a hub needs about 500 orders a day to break even. Staff are paid for the whole 16-hour day here (decision 17); shifts sized to the hourly curve, a bigger basket or a delivery fee move this, and the sliders show how much.
31. **The capacity in the Sizing panel is measured, not assumed:** for each station, the orders a day it could handle at the rate it is working in this run, kept at 85% busy. Shelves allow for safety stock and the request margin but not the item mix inside a zone, so the real cold-room limit (decision 2) is a little lower than the panel's.

## Known limits

Small things a fresh review found and that are left as they are:

- An hourly figure covers the last 60 to 61 minutes, because tallies are kept in one-minute steps.
- A hub opened in the middle of a run is judged from the start of the report window, so its per-day figures read low on its first day.
- Busy minutes can include a few minutes from before the report window if the hub was already busy when it began.
- A case that changes a setting for every hub replaces a slider that was set for one hub only.
- The 35 cases are tested for direction at seed 42; C28-C35 were also checked at seed 43 (C28 and C29 at 44 too) before their directions were written down. At other seeds C3, C7, C10 and C12 do not always move every expected metric, because their effect is small next to day-to-day chance.

## Not built

- Packaged goods from the mother hub: the 16 groceries, replenishment, transfer orders, trucks (milestone M5). Case C25 is listed but has no effect yet. Hubs sell produce only, as Bhilai's hubs do in the code.
- Live mode against a running backend, and the Python validation harness.
- A dark theme, and online map tiles. Roads are not drawn: a road map would have to be bundled from OpenStreetMap to stay offline.
- The 2-hour soak at 600×. The built app has a Playwright smoke test (`npx playwright test`) and was also checked by hand in a browser (see README).
