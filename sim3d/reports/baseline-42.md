# Baseline, 1 day, seed 42

- Seed 42. Window: day 1 05:00 to day 2 00:00 (0.79 days). Day 0 is the hidden warm-up day; day 1 is Tuesday 1 December 2026.
- Hubs 7, farms 104, items 12.
- Lever log: empty (baseline).

Figures are over the whole window. A state figure (stock-out rate, bags waiting, units on hand) is the mean of its 5-minute readings.

## The KPI board (region, whole window)

| # | KPI | Value | Build target | HLD target | Build / HLD |
| --- | --- | --- | --- | --- | --- |
| 1 | Order to packed (p90) | 96 s | ≤ 120 s | ≤ 300 s | met / met |
| 2 | Fill rate | 100.0% | ≥ 99.0% | ≥ 97.0% | met / met |
| 3 | Picker productivity | 125 /h | ≥ 100 /h | ≥ 80 /h | met / met |
| 4 | Packed to rider (p90) | 10.6 min | ≤ 300 s | — | MISSED / — |
| 5 | Inventory accuracy | 75.0% | ≥ 99.5% | ≥ 99.5% | MISSED / MISSED |
| 6 | Stock-out rate | 2.63% | ≤ 2.00% | ≤ 2.00% | MISSED / MISSED |
| 7 | SKUs with the right days of cover | 45.8% | ≥ 100.0% | — | MISSED / — |
| 8 | Wastage | 0.0% | ≤ 1.00% | — | met / — |
| 9 | Transfers on time | No data | ≥ 95.0% | — | — / — |
| 10 | Forecast error (WAPE) | 27.8% | ≤ 30.0% | ≤ 20.0% | met / MISSED |
| 11 | Event relay lag | 0 s | ≤ 30 s | — | met / — |

## The HLD's targets (region, whole window)

| Metric | Value | HLD target | Verdict |
| --- | --- | --- | --- |
| Spoilage rate (north star) | 0.0% | ≤ 5.00% | met |
| Fill rate, delivered | 98.0% | ≥ 97.0% | met |
| Forecast accuracy | 72.2% | ≥ 80.0% | MISSED |
| Farm-to-door time (median) | 36.8 h | ≤ 36.0 h | MISSED |
| Orders per hub per day | 206 | ≥ 300 | MISSED |
| Pooling factor (orders per trip) | 3.00 | ≥ 4 | MISSED |
| Vehicle load factor | 19.9% | ≥ 80.0% | MISSED |
| Coverage (lookups served) | 90.3% | ≥ 85.0% | met |
| QC rejection rate | 5.08% | ≤ 8.00% | met |
| On-time delivery | 97.0% | ≥ 95.0% | met |
| Inventory days | 0.70 d | ≤ 1.50 d | met |

## Baseline sanity (SIM_SPEC 10.2)

- Stock-out rate after 10:00 (mean of 5-minute readings, 10:00–22:00): 1.76% (target ≤ 2%).
- Pooling factor at peak (18:00–21:00): 3.65 (target ≥ 3).
- Packed to rider p90 off-peak (12:00–16:00): 10.6 min. Expected to miss 300 s: a lone bag waits up to 10 minutes for company.

## Per hub (whole window)

| KPI | BH-01 | BH-02 | BH-03 | BH-04 | RP-01 | RP-02 | RP-03 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Orders per hub per day | 196 | 215 | 213 | 223 | 240 | 188 | 170 |
| Order to packed (p90) | 96 s | 96 s | 99 s | 96 s | 96 s | 99 s | 95 s |
| Fill rate | 100.0% | 100.0% | 99.8% | 100.0% | 100.0% | 100.0% | 100.0% |
| Packed to rider (p90) | 10.6 min | 10.5 min | 10.7 min | 10.4 min | 10.6 min | 10.5 min | 10.6 min |
| Pooling factor (orders per trip) | 2.88 | 2.99 | 2.96 | 3.10 | 3.43 | 2.85 | 2.79 |
| km per order, pooled | 2.65 km | 2.89 km | 3.05 km | 2.06 km | 3.87 km | 4.01 km | 3.20 km |
| Order to door (median) | 22.8 min | 24.0 min | 24.3 min | 21.5 min | 31.5 min | 26.2 min | 24.1 min |
| On-time delivery | 98.9% | 100.0% | 99.5% | 99.5% | 89.0% | 94.1% | 99.4% |
| Wastage | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| Spoilage rate (north star) | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| QC rejection rate | 2.74% | 13.5% | 3.82% | 3.10% | 2.91% | 5.87% | 3.34% |
| Wanted items not on sale | 43 | 0 | 5 | 0 | 12 | 9 | 11 |
| Turned-away lookups | 50 | 1 | 4 | 0 | 77 | 43 | 3 |

## Every metric (region, whole window)

| Code | Metric | Value | Formula |
| --- | --- | --- | --- |
| P1 | Order to packed (p90) | 96 s | p90 of packed_at − created_at over packed jobs |
| P7 | Fill rate | 100.0% | units picked ÷ units ordered, over packed jobs |
| P8 | Picker productivity | 125 /h | units picked ÷ picker-hours from claim to pack |
| P6 | Packed to rider (p90) | 10.6 min | p90 of handed_at − packed_at (the agent loading the bag) |
| I7 | Inventory accuracy | 75.0% | counted lines that matched ÷ counted lines |
| S7 | Stock-out rate | 2.63% | carried SKUs with ATP ≤ 0 ÷ carried SKUs, now |
| S8 | SKUs with the right days of cover | 45.8% | share of forecast SKUs with ATP ÷ daily demand in 1–2 days (fresh) or 3–5 days (others) |
| S9 | Wastage | 0.0% | value written off as expiry or damage ÷ value sold, at list price |
| S10 | Transfers on time | No data | transfer orders received within 1 day ÷ transfer orders received |
| S5 | Forecast error (WAPE) | 27.8% | Σ|actual − forecast| ÷ Σ actual over the 14-day backtest |
| T5 | Event relay lag | 0 s | age of the oldest event not yet relayed |
| H1 | Spoilage rate (north star) | 0.0% | expired kg ÷ kg received |
| H2 | Fill rate, delivered | 98.0% | items delivered ÷ items ordered, over finished stops |
| H3 | Forecast accuracy | 72.2% | 1 − WAPE |
| H4 | Farm-to-door time (median) | 36.8 h | delivered time − harvest time, median |
| H6 | Orders per hub per day | 206 | paid orders ÷ hubs ÷ days |
| Y2 | Pooling factor (orders per trip) | 3.00 | orders on trips ÷ trips |
| H8 | Vehicle load factor | 19.9% | kg carried ÷ (trips × vehicle payload) |
| N6 | Coverage (lookups served) | 90.3% | lookups inside a zone that is serving ÷ all lookups |
| F4 | QC rejection rate | 5.08% | rejected kg ÷ received kg |
| H11 | On-time delivery | 97.0% | delivered within the promise ÷ delivered |
| H12 | Inventory days | 0.70 d | units on hand ÷ units sold a day |
| C1 | Delivery-time quote (average) | 6.6 min | ceil(2 + 3 × km, + 5 if busy), averaged |
| C2 | Distance to the serving hub (average) | 1.35 km | straight-line km from the address to its hub |
| C3 | Units at the rescue price now | 127 | unpromised units of batches in their last day |
| C4 | Average bill | ₹82 | value sold ÷ orders packed |
| C5 | Price-change refusals | 9 | payments refused because the bill would be dearer than shown (409 price_changed) |
| C6a | Holds made | 1,634 | carts held |
| C6b | Holds refused for lack of stock | 0 | 409 insufficient_stock: nothing is held |
| C7 | Holds in progress | 5.54 | carts held and not yet paid |
| C8 | Expired holds released | 105 | holds the 30-second sweeper released |
| C9 | Paid orders | 1,445 | orders paid in the window |
| C12 | Cancelled orders | 0 | orders cancelled while confirmed |
| C13 | Refunds | ₹12 | value refunded for dropped lines |
| X1 | Wanted items not on sale | 80 | lines a customer wanted while the item had nothing to promise (lost sales) |
| Y5 | Customers refused | 187 | failed holds + misses + price_changed + hold_expired |
| Z1 | Hold conversion | 88.4% | holds paid ÷ holds made |
| Z1b | Hold expiry rate | 6.43% | holds expired ÷ holds made |
| Z2 | Cancellation rate | 0.0% | cancelled orders ÷ paid orders |
| Z10 | Share sold at the rescue price | 6.15% | rescue units sold ÷ units sold |
| A1 | Households using us | No data | households that have not left |
| A2 | People served | No data | people in the households that use us |
| A3 | Household satisfaction (mean) | No data | mean of each household's smoothed experience: 1 on time and complete, 0 a failed delivery |
| A4 | Household loyalty (mean) | No data | mean loyalty, the habit term of the choice logit |
| A5 | Households that left | 0 | weekly chance θ ~ Beta(1.5, 98.5), × (1 + 3 × (1 − satisfaction)) |
| A6 | Households that joined | 0 | Bass: (p + q × A ÷ M) × (M − A) a day per area |
| A7 | Shopping trips lost to another shop | 0 | chose elsewhere by the logit, or went elsewhere after our shop failed them (56% of failures) |
| A8 | Orders from subscriptions | 0.0% | subscription orders ÷ paid orders |
| A9 | Days between a household's orders (median) | No data | time between two paid orders of one household, median |
| I1 | Units on hand | 4,271 | sum of on hand |
| I1b | Units held or promised | 20.10 | sum of reserved |
| I2 | Available to promise | 4,251 | on hand − reserved − safety buffer |
| I3 | SKUs carried | 84 | SKUs a hub carries |
| I4 | SKUs out of stock | 2.21 | carried SKUs with ATP ≤ 0 |
| I5 | SKUs below the reorder point | 78.14 | on hand − held < reorder point |
| I6 | stock.low signals | 59 | times an item fell under its reorder point |
| I8 | Count difference value | ₹612 | |counted − system| × price, summed |
| I9 | Counts waiting for approval | 0.05 | differences over INR 500 awaiting a manager |
| I10 | Phantom units (system − shelf) | 1.93 | units the system counts that are not on the shelf |
| I11 | Near-expiry units | 383 | units of batches within 2 days of use-by |
| I12 | Units written off for expiry | 0 | units past use-by, written off by the hourly job |
| I13a | Write-offs: not found | 52 | units written off at an empty shelf |
| I13b | Write-offs: count | 0 | units written off by a count |
| Z13 | Chilled zone fill | 54.6% | units ÷ capacity in chilled bins |
| Z13b | Ambient zone fill | 11.8% | units ÷ capacity in ambient bins |
| Z9 | Shrinkage rate | 1.32% | not-found, theft and count write-offs ÷ units sold |
| Z12 | Hub produce capacity used | 10.5% | kg on shelves and on the way ÷ capacity_kg |
| F1a | Received from farms | 2078 kg | kg weighed at the dock |
| F1b | Accepted | 1973 kg | received − rejected |
| F3 | Packs made from lots | 3,414 | floor(accepted g ÷ unit g) |
| F2 | Shortfall against the listing | 28.2% | (listed − received) ÷ listed, over lots received |
| F5 | Farm-to-hub distance (average) | 11.16 km | km from farm to hub ÷ lots received |
| F7a | Lots on their way | 67.94 | listings still `listed` |
| F7b | Lots on the dock | 0.67 | lots arrived and not yet fully put away |
| Y11 | Lots taken in | 163 | lots weighed (the code sets no limit per drop window) |
| Y10 | Trim loss | 2.11% | trim kg ÷ received kg |
| Z3 | Dock-to-stock time (p90) | 6.1 min | fully put away − arrived at the dock, p90 |
| Z11 | Farms arriving in their slot | 99.4% | lots weighed inside 06:00–09:00 ÷ lots received |
| F11 | Farmer no-shows | 10 | lots that never came (they keep the hub's capacity: a `listed` lot never expires) |
| F12 | Lots sent on to another hub | 0 | hub shut or cold room down on arrival |
| F13 | Listings refused: too old | 0 | under half the shelf life left at the drop (422 too_old) |
| F14 | Listings refused: no hub with room | 0 | 409 no_hub_with_room |
| Y9 | Requested from farms | 2895 kg | forecast + margin − on shelf − on its way [design, not yet in the app] |
| P2 | Order to packed (median) | 88 s | median of packed_at − created_at |
| P3 | Claim to packed (p90) | 96 s | p90 of packed_at − picking_at |
| P9 | Orders packed | 1,445 | jobs that reached `packed` |
| P10a | Orders waiting for a picker | 0 | jobs `created` |
| P10b | Orders being picked | 1.68 | jobs `picking` |
| P11 | Hubs busy now | 0 | hubs with more than 5 unpacked orders |
| P11b | Busy minutes | 0.0 min | time spent `busy` |
| P13 | Bags late for a rider | 789 | packed bags that waited over 5 minutes |
| P15 | Empty-shelf reports | 1 | "Not on shelf" reports |
| P15b | Units dropped from orders | 1 | units no bin could supply |
| P16 | Substitutes offered | 0 | same category, no dearer, nearest in price |
| P17 | Orders per walk | 1 | orders claimed ÷ walks |
| X4 | Walk steps per order | 23.78 | bin steps walked ÷ orders claimed |
| Z4 | Queue wait (p90) | 0 s | claim time − payment time, p90 |
| Z5 | Pick accuracy | 100.0% | units found ÷ units looked for |
| Z6 | Picker utilisation | 7.06% | time from claim to pack ÷ time on shift |
| D1 | Bags waiting at the hub | 7.01 | packed orders on no trip |
| D2 | Oldest bag has waited | 425 s | now − packed_at of the first in the queue |
| D4 | Planned km per trip | 9.31 km | trip km (straight × 1.7) ÷ trips |
| D5 | Trip duration (median) | 31.7 min | trip done − trip formed, median |
| Z8 | Delivery success rate | 98.1% | stops delivered ÷ stops |
| D6 | Failed deliveries | 28 | stops ended as nobody_home, refused, not_found or a locked code |
| D7 | Door-code tries per stop | 1.00 | codes typed ÷ stops |
| D8 | Agents free now | 21.48 | on duty with no trip |
| D9 | Trips out now | 13.43 | trips `assigned` or `out` |
| D10 | Units per stop | 2.73 | units delivered ÷ stops delivered |
| Y1 | Order to door (median) | 24.6 min | delivered_at − paid_at, median |
| Y1b | Order to door (p90) | 41.3 min | delivered_at − paid_at, p90 |
| Y3 | km per order, pooled | 3.10 km | trip km ÷ orders on trips |
| Y3b | km per order, without pooling | 4.56 km | 2 × straight × 1.7 for each order alone ÷ orders on trips |
| Y3c | km saved by pooling | 32.1% | 1 − pooled km ÷ km with every order alone |
| Y4 | Units wasted | 80 | units written off as expiry or damage + units in bags that came back [design] |
| Z7 | Agent utilisation | 45.9% | time on trips ÷ time on duty |
| X5 | Delivery cost per order (estimate) | ₹38 | (agent pay + vehicle capex ÷ life + upkeep + kWh × tariff) ÷ stops |
| X10 | Delivery cost per kg | ₹23 | the same spend ÷ kg delivered |
| X11 | kg delivered per agent-day | 67 kg | kg delivered ÷ agent-days on duty (16 h) |
| X12 | Agent time spent charging | 0.39% | seconds on charge ÷ seconds on duty |
| X13 | Charges during the day | 44 | times a vehicle went on charge because it could not make the next trip |
| X14 | Trips longer than a full charge | 0 | trips planned longer than the vehicle's range (they still go) |
| X15 | Electricity per order | 0.09 | kWh used ÷ stops made |
| V1a | Trips by e-scooter | 100.0% | trips made by e-scooter ÷ trips |
| V1b | Cost per kg, e-scooter | ₹23 | pay, vehicle and electricity for agents riding e-scooters ÷ kg they delivered |
| V2a | Trips by battery cart | 0.0% | trips made by battery cart ÷ trips |
| V2b | Cost per kg, battery cart | No data | pay, vehicle and electricity for agents riding battery carts ÷ kg they delivered |
| V3a | Trips by electric auto | 0.0% | trips made by electric auto ÷ trips |
| V3b | Cost per kg, electric auto | No data | pay, vehicle and electricity for agents riding electric autos ÷ kg they delivered |
| V4a | Trips by bicycle | 0.0% | trips made by bicycle ÷ trips |
| V4b | Cost per kg, bicycle | No data | pay, vehicle and electricity for agents riding bicycles ÷ kg they delivered |
| M1 | Street sales | ₹0 | last-day stock sold from a partner's cart |
| M2 | Street stock sold | No data | units sold in the street ÷ units taken out |
| M3 | Profit a hub a day | ₹-8,697 | income − costs, a hub a day (the Accounts tab lists every line) |
| M4 | Profit per order | ₹-42 | (income − costs) ÷ paid orders |
| M5 | Gross margin | 51.8% | (income − produce bought) ÷ income |
| M6 | Orders a hub needs a day to break even | 424 | costs paid by the hour or day ÷ what each order contributes after its produce, fees and electricity |
| M7 | A rider earns a day | ₹1,440 | (hourly pay + street commission) ÷ agent-days of 16 h |
| X16 | Lowest charge left now | 17.09 km | the fewest road km any agent has left |
| S1 | Units sold a day | 3,953 | units sold ÷ days |
| S2 | Forecast daily demand | 3,842 | weekday average of the last four weeks, summed over SKUs |
| S4 | Reorder points (sum) | 6,383 | ceil(d × L + 1.65 × σ × √L), summed |
| S21 | Requests no farm filled | 0 kg | kg asked for that no farm accepted [design] |
| N1 | Turned-away lookups | 178 | lookups outside every serving zone |
| N2 | Requests for delivery | 47 | "deliver here" requests; each counts 5 in planning |
| N4 | Unmet demand | 214 | misses + 5 × requests, over all cells |
| N5 | Demand the best new site would gain | 87.98 | greedy choice: the site whose 3 km reach covers the most unmet demand |
| N7 | Zone cells | 1,502 | H3 resolution-9 cells owned |
| N8 | Hubs open | 7 | hubs not closed |
| T3 | Events published | 4,898 | events written to the outbox |
| T6 | Seconds since a hub's last event | 34.4 min | now − last event, the longest of the hubs |
| T9 | Requests lost to an outage | 0 | lookups and holds that could not reach the server |
| X6 | Revenue | ₹1,17,772 | value sold (estimate) |
| X7 | Farmer payout | ₹56,821 | accepted kg × ask price; demo farms ask 55% of the selling price |
| X8 | Rescue revenue given up | ₹1,589 | full price − rescue price, over rescue units sold |
| X9 | Wastage value | ₹0 | value written off as expiry or damage |

## Invariants at the end of the run

- All hold: stock never negative, reserved ≤ on hand, bins within capacity, every unit in one place, ledger equals stock.
