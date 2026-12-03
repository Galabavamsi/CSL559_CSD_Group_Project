# Metrics

Every metric the simulator shows, generated from `engine/metrics/registry.ts` (run `npm run docs`).

- **Kind:** *in the code* = the app computes it; *HLD* = the design document defines it; *docs only* = named in the docs, never computed; *gap* = the raw fields exist in the code but nothing computes a metric; *simulator estimate* = computed here from stated assumptions.
- **Window:** *last hour* for flow figures, *this run* for stock and money figures, *now* for a state. The code's own KPIs use a 30-day window (`KPI_WINDOW_DAYS`, `app/config.py:97`); a run here is hours or days, so the window is scaled and labelled on every tile.
- **Levels:** every metric is shown per hub, per city and for the whole region. A ratio is the sum of numerators over the sum of denominators; a percentile pools the samples.
- **Percentiles** use the repository's own method: the value at index int(q × (n − 1)) of the sorted values (`app/modules/fulfilment/service.py:247-250`).

## The KPI board (the 11 figures the ops page judges)

| Code | Metric | Formula | Build target | HLD target | Window | Kind | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P1 | Order to packed (p90) | p90 of packed_at − created_at over packed jobs | ≤ 120 s | ≤ 300 s | last hour | in the code | app/modules/fulfilment/service.py:274-301 |
| P7 | Fill rate | units picked ÷ units ordered, over packed jobs | ≥ 99.0% | ≥ 97.0% | last hour | in the code | app/modules/fulfilment/service.py:274-301 |
| P8 | Picker productivity | units picked ÷ picker-hours from claim to pack | ≥ 100 /h | ≥ 80 /h | last hour | in the code | app/modules/fulfilment/service.py:274-301 |
| P6 | Packed to rider (p90) | p90 of handed_at − packed_at (the agent loading the bag) | ≤ 300 s |  | last hour | in the code | app/modules/fulfilment/service.py:274-301 |
| I7 | Inventory accuracy | counted lines that matched ÷ counted lines | ≥ 99.5% | ≥ 99.5% | this run | in the code | app/modules/inventory/counts.py:210-221 |
| S7 | Stock-out rate | carried SKUs with ATP ≤ 0 ÷ carried SKUs, now | ≤ 2.00% | ≤ 2.00% | now | in the code | app/modules/replenishment/service.py:299-305 |
| S8 | SKUs with the right days of cover | share of forecast SKUs with ATP ÷ daily demand in 1–2 days (fresh) or 3–5 days (others) | ≥ 100.0% |  | now | in the code | app/modules/replenishment/service.py:308-332 |
| S9 | Wastage | value written off as expiry or damage ÷ value sold, at list price | ≤ 1.00% |  | this run | in the code | app/modules/replenishment/service.py:345-351 |
| S10 | Transfers on time | transfer orders received within 1 day ÷ transfer orders received | ≥ 95.0% |  | this run | in the code | app/modules/replenishment/service.py:354-362 |
| S5 | Forecast error (WAPE) | Σ|actual − forecast| ÷ Σ actual over the 14-day backtest | ≤ 30.0% | ≤ 20.0% | now | in the code | app/modules/forecasting/service.py:175-204 |
| T5 | Event relay lag | age of the oldest event not yet relayed | ≤ 30 s |  | now | in the code | app/modules/dashboard/service.py:60-64 |

- **Fill rate:** A job cancelled at pack counts 0 of N. The HLD measures delivered ÷ ordered: see "Fill rate, delivered".
- **Picker productivity:** Idle time between orders is not counted, so this cannot be compared with a person's hourly rate.
- **Packed to rider (p90):** Pulls against pooling: a lone bag waits up to 10 minutes for company, so off-peak this misses by design.
- **Inventory accuracy:** Low by the code's own rule: a short pick writes off every batch's unpromised units in that bin and opens a blind count (pickpack/service.py:280-349, counts.py:228). The count finds the units still on the shelf, so its lines do not match. With no units going missing, every count matches.
- **SKUs with the right days of cover:** Forecasts run nightly at 21:00 here (an assumption); in the app only when a manager asks.
- **Wastage:** Leaves out not-found and theft write-offs, farm rejections and trim: see spoilage, shrinkage and trim loss.
- **Transfers on time:** Packaged goods only: produce is never reordered from the mother hub.
- **Event relay lag:** Modelled only through the IT-outage lever (case C26).

## Customer

| Code | Metric | Formula | Build target | HLD target | Window | Kind | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| H6 | Orders per hub per day | paid orders ÷ hubs ÷ days |  | ≥ 300 | this run | HLD | HLD p.12 |
| C1 | Delivery-time quote (average) | ceil(2 + 3 × km, + 5 if busy), averaged |  |  | last hour | in the code | app/modules/serviceability/service.py:74-78 |
| C2 | Distance to the serving hub (average) | straight-line km from the address to its hub |  |  | last hour | in the code | app/modules/serviceability/service.py:28-34 |
| C3 | Units at the rescue price now | unpromised units of batches in their last day |  |  | now | in the code | app/modules/catalogue/service.py:24-31 |
| C4 | Average bill | value sold ÷ orders packed |  |  | last hour | in the code | app/modules/orders/service.py:55-58 |
| C5 | Price-change refusals | payments refused because the bill would be dearer than shown (409 price_changed) |  |  | last hour | in the code | app/modules/orders/service.py |
| C6a | Holds made | carts held |  |  | last hour | in the code | app/modules/inventory/service.py:135-209 |
| C6b | Holds refused for lack of stock | 409 insufficient_stock: nothing is held |  |  | last hour | in the code | app/modules/inventory/service.py:135-209 |
| C7 | Holds in progress | carts held and not yet paid |  |  | now | in the code | app/modules/dashboard/service.py |
| C8 | Expired holds released | holds the 30-second sweeper released |  |  | last hour | in the code | app/background.py |
| C9 | Paid orders | orders paid in the window |  |  | last hour | in the code | app/modules/dashboard/service.py |
| C12 | Cancelled orders | orders cancelled while confirmed |  |  | last hour | in the code | app/modules/orders/service.py |
| C13 | Refunds | value refunded for dropped lines |  |  | last hour | in the code | app/modules/pickpack/service.py |
| X1 | Wanted items not on sale | lines a customer wanted while the item had nothing to promise (lost sales) |  |  | last hour | simulator estimate | simulator |
| Y5 | Customers refused | failed holds + misses + price_changed + hold_expired |  |  | last hour | docs only | docs/DESIGN.md:576 |
| Z1 | Hold conversion | holds paid ÷ holds made |  |  | last hour | gap | gap: fields exist, nothing computes it |
| Z1b | Hold expiry rate | holds expired ÷ holds made |  |  | last hour | gap | gap |
| Z2 | Cancellation rate | cancelled orders ÷ paid orders |  |  | last hour | gap | gap |
| Z10 | Share sold at the rescue price | rescue units sold ÷ units sold |  |  | this run | gap | gap |
| A1 | Households using us | households that have not left |  |  | now | simulator estimate | engine/sim/households.ts; sim3d-brief/research/agents_and_sizing.md 3 |
| A2 | People served | people in the households that use us |  |  | now | simulator estimate | engine/sim/households.ts; sim3d-brief/research/agents_and_sizing.md 3 |
| A3 | Household satisfaction (mean) | mean of each household's smoothed experience: 1 on time and complete, 0 a failed delivery |  |  | now | simulator estimate | engine/sim/households.ts; sim3d-brief/research/agents_and_sizing.md 3 |
| A4 | Household loyalty (mean) | mean loyalty, the habit term of the choice logit |  |  | now | simulator estimate | engine/sim/households.ts; sim3d-brief/research/agents_and_sizing.md 3 |
| A5 | Households that left | weekly chance θ ~ Beta(1.5, 98.5), × (1 + 3 × (1 − satisfaction)) |  |  | this run | simulator estimate | Fader & Hardie 2007; engine/sim/households.ts; sim3d-brief/research/agents_and_sizing.md 3 |
| A6 | Households that joined | Bass: (p + q × A ÷ M) × (M − A) a day per area |  |  | this run | simulator estimate | Bass 1969; engine/sim/households.ts; sim3d-brief/research/agents_and_sizing.md 3 |
| A7 | Shopping trips lost to another shop | chose elsewhere by the logit, or went elsewhere after our shop failed them (56% of failures) |  |  | last hour | simulator estimate | Gruen, Corsten & Bharadwaj 2002; engine/sim/households.ts; sim3d-brief/research/agents_and_sizing.md 3 |
| A8 | Orders from subscriptions | subscription orders ÷ paid orders |  |  | last hour | simulator estimate | engine/sim/households.ts; sim3d-brief/research/agents_and_sizing.md 3 |
| A9 | Days between a household's orders (median) | time between two paid orders of one household, median |  |  | this run | simulator estimate | engine/sim/households.ts; sim3d-brief/research/agents_and_sizing.md 3 |

- **Orders per hub per day:** The HLD's pilot size. The baseline runs lower: see docs/MODEL.md, "Chilled space".
- **People served:** How many people the network feeds some of their produce to. The exam's sizing (agents_and_sizing.md 2.1) is the whole need; this is the share that comes to us.

## Inventory

| Code | Metric | Formula | Build target | HLD target | Window | Kind | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| H1 | Spoilage rate (north star) | expired kg ÷ kg received |  | ≤ 5.00% | this run | HLD | HLD p.18 |
| H12 | Inventory days | units on hand ÷ units sold a day |  | ≤ 1.50 d | this run | HLD | HLD p.18 |
| I1 | Units on hand | sum of on hand |  |  | now | in the code | app/modules/inventory/service.py |
| I1b | Units held or promised | sum of reserved |  |  | now | in the code | app/modules/inventory/service.py |
| I2 | Available to promise | on hand − reserved − safety buffer |  |  | now | in the code | app/modules/inventory/service.py |
| I3 | SKUs carried | SKUs a hub carries |  |  | now | in the code | app/modules/dashboard/service.py |
| I4 | SKUs out of stock | carried SKUs with ATP ≤ 0 |  |  | now | in the code | app/modules/replenishment/service.py:299-305 |
| I5 | SKUs below the reorder point | on hand − held < reorder point |  |  | now | in the code | app/modules/dashboard/service.py:37 |
| I6 | stock.low signals | times an item fell under its reorder point |  |  | last hour | in the code | app/modules/replenishment/service.py:43 |
| I8 | Count difference value | |counted − system| × price, summed |  |  | this run | in the code | app/modules/inventory/counts.py |
| I9 | Counts waiting for approval | differences over INR 500 awaiting a manager |  |  | now | in the code | app/config.py:75 |
| I10 | Phantom units (system − shelf) | units the system counts that are not on the shelf |  |  | now | simulator estimate | simulator: the truth the stock audit cannot see |
| I11 | Near-expiry units | units of batches within 2 days of use-by |  |  | now | in the code | app/config.py:79 |
| I12 | Units written off for expiry | units past use-by, written off by the hourly job |  |  | this run | in the code | app/background.py |
| I13a | Write-offs: not found | units written off at an empty shelf |  |  | this run | in the code | app/modules/pickpack/service.py |
| I13b | Write-offs: count | units written off by a count |  |  | this run | in the code | app/modules/inventory/counts.py |
| Z13 | Chilled zone fill | units ÷ capacity in chilled bins |  |  | now | gap | app/modules/serviceability/service.py:25 |
| Z13b | Ambient zone fill | units ÷ capacity in ambient bins |  |  | now | gap | app/modules/serviceability/service.py:25 |
| Z9 | Shrinkage rate | not-found, theft and count write-offs ÷ units sold |  |  | this run | gap | gap |
| Z12 | Hub produce capacity used | kg on shelves and on the way ÷ capacity_kg |  |  | now | gap | app/modules/farms/service.py:107-115 |
| M2 | Street stock sold | units sold in the street ÷ units taken out |  |  | this run | simulator estimate | engine/sim/street.ts |


## Farm

| Code | Metric | Formula | Build target | HLD target | Window | Kind | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F4 | QC rejection rate | rejected kg ÷ received kg |  | ≤ 8.00% | this run | in the code | app/modules/farms/service.py:95-104; HLD p.18 |
| F1a | Received from farms | kg weighed at the dock |  |  | this run | in the code | app/modules/farms/service.py |
| F1b | Accepted | received − rejected |  |  | this run | in the code | app/modules/farms/service.py |
| F3 | Packs made from lots | floor(accepted g ÷ unit g) |  |  | this run | in the code | app/modules/farms/service.py:257-263 |
| F2 | Shortfall against the listing | (listed − received) ÷ listed, over lots received |  |  | this run | in the code | app/modules/farms/service.py |
| F5 | Farm-to-hub distance (average) | km from farm to hub ÷ lots received |  |  | this run | in the code | app/modules/farms/service.py:118-140 |
| F7a | Lots on their way | listings still `listed` |  |  | now | in the code | app/modules/farms/service.py:231-239 |
| F7b | Lots on the dock | lots arrived and not yet fully put away |  |  | now | in the code | app/modules/farms/service.py:242-250 |
| Y11 | Lots taken in | lots weighed (the code sets no limit per drop window) |  |  | this run | docs only | docs |
| Y10 | Trim loss | trim kg ÷ received kg |  |  | this run | docs only | docs; trim leaves stock (farms/service.py:257-275) |
| Z3 | Dock-to-stock time (p90) | fully put away − arrived at the dock, p90 |  |  | this run | gap | gap |
| Z11 | Farms arriving in their slot | lots weighed inside 06:00–09:00 ÷ lots received |  |  | this run | gap | gap |
| F11 | Farmer no-shows | lots that never came (they keep the hub's capacity: a `listed` lot never expires) |  |  | this run | simulator estimate | HLD p.16 |
| F12 | Lots sent on to another hub | hub shut or cold room down on arrival |  |  | this run | simulator estimate | ASSUMPTION |
| F13 | Listings refused: too old | under half the shelf life left at the drop (422 too_old) |  |  | this run | in the code | app/modules/farms/service.py:186-193 |
| F14 | Listings refused: no hub with room | 409 no_hub_with_room |  |  | this run | in the code | app/modules/farms/service.py:118-140 |
| Y9 | Requested from farms | forecast + margin − on shelf − on its way [design, not yet in the app] |  |  | this run | docs only | docs/DESIGN.md 5.1 |


## Picking

| Code | Metric | Formula | Build target | HLD target | Window | Kind | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P2 | Order to packed (median) | median of packed_at − created_at |  |  | last hour | in the code | app/modules/fulfilment/service.py:274-301 |
| P3 | Claim to packed (p90) | p90 of packed_at − picking_at |  |  | last hour | in the code | app/modules/fulfilment/service.py:274-301 |
| P9 | Orders packed | jobs that reached `packed` |  |  | last hour | in the code | app/modules/fulfilment/service.py:274-301 |
| P10a | Orders waiting for a picker | jobs `created` |  |  | now | in the code | app/modules/dashboard/service.py |
| P10b | Orders being picked | jobs `picking` |  |  | now | in the code | app/modules/dashboard/service.py |
| P11 | Hubs busy now | hubs with more than 5 unpacked orders |  |  | now | in the code | app/modules/fulfilment/service.py:86-98 |
| P11b | Busy minutes | time spent `busy` |  |  | this run | in the code | app/modules/fulfilment/service.py:86-98 |
| P13 | Bags late for a rider | packed bags that waited over 5 minutes |  |  | last hour | in the code | app/config.py:108 |
| P15 | Empty-shelf reports | "Not on shelf" reports |  |  | last hour | in the code | app/modules/pickpack/service.py |
| P15b | Units dropped from orders | units no bin could supply |  |  | last hour | in the code | app/modules/pickpack/service.py |
| P16 | Substitutes offered | same category, no dearer, nearest in price |  |  | last hour | in the code | app/modules/pickpack/service.py:183-207 |
| P17 | Orders per walk | orders claimed ÷ walks |  |  | last hour | in the code | app/modules/pickpack/service.py:64-95 |
| X4 | Walk steps per order | bin steps walked ÷ orders claimed |  |  | last hour | in the code | scripts/compare_picking.py:29-32 |
| Z4 | Queue wait (p90) | claim time − payment time, p90 |  |  | last hour | gap | gap |
| Z5 | Pick accuracy | units found ÷ units looked for |  |  | last hour | gap | gap |
| Z6 | Picker utilisation | time from claim to pack ÷ time on shift |  |  | last hour | gap | gap |


## Delivery

| Code | Metric | Formula | Build target | HLD target | Window | Kind | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| H2 | Fill rate, delivered | items delivered ÷ items ordered, over finished stops |  | ≥ 97.0% | last hour | HLD | HLD p.18 |
| H4 | Farm-to-door time (median) | delivered time − harvest time, median |  | ≤ 36.0 h | last hour | HLD | HLD p.18; harvest taken as 05:00 on the harvest day (ASSUMPTION) |
| Y2 | Pooling factor (orders per trip) | orders on trips ÷ trips |  | ≥ 4 | last hour | docs only | HLD p.18; docs/DESIGN.md:575 |
| H8 | Vehicle load factor | kg carried ÷ (trips × vehicle payload) |  | ≥ 80.0% | last hour | simulator estimate | HLD p.18; payloads in engine/rules/vehicles.ts (scooter 25 kg ASSUMPTION; cart 50 kg and auto 300 kg from the exam) |
| H11 | On-time delivery | delivered within the promise ÷ delivered |  | ≥ 95.0% | last hour | simulator estimate | HLD p.18; the 50-minute promise is an ASSUMPTION |
| D1 | Bags waiting at the hub | packed orders on no trip |  |  | now | in the code | app/modules/delivery/service.py:42-51 |
| D2 | Oldest bag has waited | now − packed_at of the first in the queue |  |  | now | in the code | app/modules/delivery/service.py:54-59 |
| D4 | Planned km per trip | trip km (straight × 1.7) ÷ trips |  |  | last hour | in the code | app/modules/delivery/service.py:88-100 |
| D5 | Trip duration (median) | trip done − trip formed, median |  |  | last hour | gap | gap (Z7) |
| Z8 | Delivery success rate | stops delivered ÷ stops |  |  | last hour | gap | gap |
| D6 | Failed deliveries | stops ended as nobody_home, refused, not_found or a locked code |  |  | last hour | in the code | app/modules/delivery/service.py |
| D7 | Door-code tries per stop | codes typed ÷ stops |  |  | last hour | in the code | app/config.py:164 |
| D8 | Agents free now | on duty with no trip |  |  | now | in the code | app/modules/delivery/service.py:103-119 |
| D9 | Trips out now | trips `assigned` or `out` |  |  | now | in the code | app/modules/delivery/service.py:34 |
| D10 | Units per stop | units delivered ÷ stops delivered |  |  | last hour | in the code | app/modules/delivery/service.py:187 |
| Y1 | Order to door (median) | delivered_at − paid_at, median |  |  | last hour | docs only | docs/DESIGN.md:575 |
| Y1b | Order to door (p90) | delivered_at − paid_at, p90 |  |  | last hour | docs only | docs/DESIGN.md:575 |
| Y3 | km per order, pooled | trip km ÷ orders on trips |  |  | last hour | docs only | docs/DESIGN.md:576 |
| Y3b | km per order, without pooling | 2 × straight × 1.7 for each order alone ÷ orders on trips |  |  | last hour | docs only | docs/DESIGN.md:576 |
| Y3c | km saved by pooling | 1 − pooled km ÷ km with every order alone |  |  | last hour | docs only | docs/DESIGN.md:576 |
| Y4 | Units wasted | units written off as expiry or damage + units in bags that came back [design] |  |  | this run | docs only | docs/DESIGN.md:576 |
| Z7 | Agent utilisation | time on trips ÷ time on duty |  |  | last hour | gap | gap |
| X11 | kg delivered per agent-day | kg delivered ÷ agent-days on duty (16 h) |  |  | last hour | simulator estimate | simulator |
| X12 | Agent time spent charging | seconds on charge ÷ seconds on duty |  |  | last hour | simulator estimate | simulator: range in engine/rules/vehicles.ts |
| X13 | Charges during the day | times a vehicle went on charge because it could not make the next trip |  |  | last hour | simulator estimate | simulator |
| X14 | Trips longer than a full charge | trips planned longer than the vehicle's range (they still go) |  |  | last hour | simulator estimate | simulator |
| X15 | Electricity per order | kWh used ÷ stops made |  |  | last hour | simulator estimate | kWh per km in engine/rules/vehicles.ts (ASSUMPTION) |
| V1a | Trips by e-scooter | trips made by e-scooter ÷ trips |  |  | last hour | simulator estimate | mixed fleet: engine/sim/delivery.ts (chooseAgent) |
| V2a | Trips by battery cart | trips made by battery cart ÷ trips |  |  | last hour | simulator estimate | mixed fleet: engine/sim/delivery.ts (chooseAgent) |
| V3a | Trips by electric auto | trips made by electric auto ÷ trips |  |  | last hour | simulator estimate | mixed fleet: engine/sim/delivery.ts (chooseAgent) |
| V4a | Trips by bicycle | trips made by bicycle ÷ trips |  |  | last hour | simulator estimate | mixed fleet: engine/sim/delivery.ts (chooseAgent) |
| X16 | Lowest charge left now | the fewest road km any agent has left |  |  | now | simulator estimate | simulator |

- **Pooling factor (orders per trip):** The HLD target is at peak.

## Supply

| Code | Metric | Formula | Build target | HLD target | Window | Kind | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| H3 | Forecast accuracy | 1 − WAPE |  | ≥ 80.0% | now | HLD | HLD p.18 |
| S1 | Units sold a day | units sold ÷ days |  |  | this run | in the code | app/modules/forecasting/service.py |
| S2 | Forecast daily demand | weekday average of the last four weeks, summed over SKUs |  |  | now | in the code | app/modules/forecasting/service.py:113-115 |
| S4 | Reorder points (sum) | ceil(d × L + 1.65 × σ × √L), summed |  |  | now | in the code | app/modules/forecasting/service.py:73 |
| S21 | Requests no farm filled | kg asked for that no farm accepted [design] |  |  | this run | docs only | docs/DESIGN.md 5.1 |


## Network

| Code | Metric | Formula | Build target | HLD target | Window | Kind | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| N6 | Coverage (lookups served) | lookups inside a zone that is serving ÷ all lookups |  | ≥ 85.0% | last hour | in the code | app/modules/network_planning/service.py; HLD p.18 |
| N1 | Turned-away lookups | lookups outside every serving zone |  |  | last hour | in the code | app/modules/serviceability/service.py:186 |
| N2 | Requests for delivery | "deliver here" requests; each counts 5 in planning |  |  | last hour | in the code | app/config.py:141 |
| N4 | Unmet demand | misses + 5 × requests, over all cells |  |  | now | in the code | app/modules/network_planning/service.py |
| N5 | Demand the best new site would gain | greedy choice: the site whose 3 km reach covers the most unmet demand |  |  | now | in the code | app/modules/network_planning/service.py:63-103 |
| N7 | Zone cells | H3 resolution-9 cells owned |  |  | now | in the code | app/modules/serviceability/service.py:81-104 |
| N8 | Hubs open | hubs not closed |  |  | now | in the code | app/modules/serviceability/service.py |


## Platform

| Code | Metric | Formula | Build target | HLD target | Window | Kind | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T3 | Events published | events written to the outbox |  |  | last hour | in the code | app/events.py |
| T6 | Seconds since a hub's last event | now − last event, the longest of the hubs |  |  | now | in the code | app/modules/dashboard/service.py |
| T9 | Requests lost to an outage | lookups and holds that could not reach the server |  |  | last hour | simulator estimate | cases C26, C27 |


## Money

| Code | Metric | Formula | Build target | HLD target | Window | Kind | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X5 | Delivery cost per order (estimate) | (agent pay + vehicle capex ÷ life + upkeep + kWh × tariff) ÷ stops |  |  | last hour | simulator estimate | ASSUMPTION: agent cost per hour; vehicles in engine/rules/vehicles.ts; Rs 7.02/kWh (Chhattisgarh EV tariff 2025-26) |
| X10 | Delivery cost per kg | the same spend ÷ kg delivered |  |  | last hour | simulator estimate | exam A3: "the estimated cost of delivering 1 kg" |
| V1b | Cost per kg, e-scooter | pay, vehicle and electricity for agents riding e-scooters ÷ kg they delivered |  |  | last hour | simulator estimate | engine/rules/vehicles.ts |
| V2b | Cost per kg, battery cart | pay, vehicle and electricity for agents riding battery carts ÷ kg they delivered |  |  | last hour | simulator estimate | engine/rules/vehicles.ts |
| V3b | Cost per kg, electric auto | pay, vehicle and electricity for agents riding electric autos ÷ kg they delivered |  |  | last hour | simulator estimate | engine/rules/vehicles.ts |
| V4b | Cost per kg, bicycle | pay, vehicle and electricity for agents riding bicycles ÷ kg they delivered |  |  | last hour | simulator estimate | engine/rules/vehicles.ts |
| M1 | Street sales | last-day stock sold from a partner's cart |  |  | this run | simulator estimate | engine/sim/street.ts |
| M3 | Profit a hub a day | income − costs, a hub a day (the Accounts tab lists every line) |  |  | this run | simulator estimate | engine/accounts.ts |
| M4 | Profit per order | (income − costs) ÷ paid orders |  |  | this run | simulator estimate | engine/accounts.ts |
| M5 | Gross margin | (income − produce bought) ÷ income |  |  | this run | simulator estimate | engine/accounts.ts |
| M6 | Orders a hub needs a day to break even | costs paid by the hour or day ÷ what each order contributes after its produce, fees and electricity |  |  | this run | simulator estimate | engine/accounts.ts |
| M7 | A rider earns a day | (hourly pay + street commission) ÷ agent-days of 16 h |  |  | this run | simulator estimate | engine/accounts.ts |
| X6 | Revenue | value sold (estimate) |  |  | this run | simulator estimate | simulator |
| X7 | Farmer payout | accepted kg × ask price; demo farms ask 55% of the selling price |  |  | this run | simulator estimate | app/demo_supply.py:64, 92 |
| X8 | Rescue revenue given up | full price − rescue price, over rescue units sold |  |  | this run | simulator estimate | simulator |
| X9 | Wastage value | value written off as expiry or damage |  |  | this run | simulator estimate | simulator |

- **A rider earns a day:** A 16-hour agent-day is the hub's open day, which two shifts would share; the hourly figure is in the Accounts tab.

## Not modelled

- Platform figures measured on staging (request duration, read latency p99 130 ms on `/availability`, ATP cache hit rate, rate-limit refusals) are not simulated. The two platform cases (C26, C27) act through event relay lag and lost requests.
- Stalled picks (P12): a picker who is removed finishes the walk in hand, so no pick stalls.
- Transfers on time, in transit, capped lines and the other packaged-goods figures need the mother hub (milestone M5, not built).
