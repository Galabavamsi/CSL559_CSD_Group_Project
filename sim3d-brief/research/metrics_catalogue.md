# Metrics catalogue: JustInTimeFarm2Home hub (dark store) system

*A spec for a 3D flow simulator: every metric the system computes, shows or names, how each is worked out, and what
moves it. Compiled on 1 December 2026, read-only, from the repository at `main` 0a3211a. Every `file:line` refers
to that commit, relative to the repository root.*

**What each entry gives.** What it measures; the formula as coded (window, filters); unit; target or threshold and
where it is set; the code that computes it; where it is shown; what moves it up or down.

**Status words.**
- **KPI**: one of the 11 figures on the ops KPI board, judged against a target.
- **coded**: computed by the app or by a script.
- **raw**: the fields are stored but nothing aggregates them.
- **docs only**: named in the docs but not computed in code (section 12).
- **not found**: no value, definition or target exists in the code or docs read.

**Conventions the code keeps.**
- KPI window is `KPI_WINDOW_DAYS = 30` (app/config.py:97), rolling back from now.
- Percentile: sort the values and take index `int(q × (n − 1))`, the nearest rank below
  (app/modules/fulfilment/service.py:247-250). The scripts copy this method (scripts/load_test.py:36-39).
- Times are stored in UTC. Calendar dates (use-by, rescue price, expiry, "today") are India's date, UTC + 330 min
  (app/clock.py; app/config.py:149). Sales statistics (forecast, slotting velocity, assortment) count a day from
  midnight UTC (app/modules/forecasting/service.py:23-40), so a "day of sales" runs from 05:30 to 05:30 in India
  (docs/HANDOVER.md:453).
- Anything counted from `fulfilment_jobs` includes orders paid at the hub desk with no customer, which have no
  `orders` row (docs/ARCHITECTURE.md:144-147).
- Staging overrides some defaults: `POOL_MAX_WAIT_MINUTES=0.5`, `DELIVERY_CHECK_SECONDS=10`, `DEMO_AUTOPACK=on`,
  `DEMO_SUPPLY=on`, `OTP_MAX_PER_HOUR=15` (infra/app.yml:178-188). Section 13 lists every parameter.

## Contents

1. Summary: counts, the KPI board, where metrics appear
2. The flow, and how metrics push on each other
3. Customer and shop (C1-C13)
4. Inventory (I1-I15)
5. Inbound and farm intake (F1-F10)
6. Picking and packing (P1-P18)
7. Delivery (D1-D10)
8. Supply: forecast, replenishment, assortment, slotting (S1-S20)
9. Network and serviceability (N1-N9)
10. Platform and system (T1-T13)
11. Experiment and test metrics (X1-X8)
12. Docs only (Y1-Y25), and gaps that neither code nor docs define (Z1-Z15)
13. Parameters that move metrics
14. Every measured value in the docs, by date
15. Discrepancies and surprises

---

## 1. Summary

### 1.1 Counts

| Area | Entries from code (coded or raw) | Of which KPI board | IDs |
| --- | --- | --- | --- |
| Customer and shop | 13 | 0 | C1-C13 |
| Inventory | 15 | 1 | I1-I15 |
| Inbound and farm intake | 10 | 0 | F1-F10 |
| Picking and packing | 18 | 4 | P1-P18 |
| Delivery | 10 | 0 | D1-D10 |
| Supply | 20 | 5 | S1-S20 |
| Network and serviceability | 9 | 0 | N1-N9 |
| Platform and system | 13 | 1 | T1-T13 |
| Experiment and test scripts | 8 | 0 | X1-X8 |
| **Total from code** | **116** | **11** | |
| Docs only | 25 | | Y1-Y25 |
| Gaps (raw fields exist, no metric anywhere) | 15 | | Z1-Z15 |

Section 14 lists the measured values in the docs: 110 table rows, many holding several numbers. They are dated from
19 to 24 November 2026, and a few are undated. No doc records a measurement after 24 November.

The handbook's chapters have other names than the brief gave: metrics is docs/handbook/parts/6-metrics.html, and
the hub's decisions are 4-decisions.html and 2-flow.html. There is no 7-metrics.html or 4-hub.html.

### 1.2 The KPI board: the 11 figures judged against a target

`GET /v1/stores/{store_id}/kpis` (app/modules/dashboard/router.py:30-33) builds the board with `kpi_board`
(app/modules/dashboard/service.py:194-208), and `web/ops.html` shows it (web/ops.js:61-77). Each target is set twice
in code: as text in `KPIS` (app/modules/dashboard/service.py:113-128) and as a test in the `_..._kpis` functions
(dashboard/service.py:155-175; replenishment/service.py:259-264). Only one target comes from config.py:
`RIDER_WAIT_MINUTES`.

| # | Key | Board name | Formula, in short | Target shown | Test in code | Computed by |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `seconds_to_pack_p90` | Order to packed (p90) | p90 of `packed_at - created_at`, over jobs packed in the last 30 d | ≤ 120 s | `v <= 120` (dashboard/service.py:157) | fulfilment/service.py:274-301 |
| 2 | `fill_rate` | Fill rate | units picked ÷ units ordered, over jobs packed in the last 30 d | ≥ 99% of units ordered | `v >= 0.99` (:158) | same |
| 3 | `items_per_picker_hour` | Picker productivity | units picked ÷ picker-hours from claim to pack, with a picker's overlapping orders counted once | ≥ 100 items per picker-hour | `v >= 100` (:159) | same |
| 4 | `seconds_packed_to_handover_p90` | Packed to rider (p90) | p90 of `handed_at - packed_at` | ≤ 300 s (`RIDER_WAIT_MINUTES` × 60) | `v <= 300` (:160-161) | same |
| 5 | `inventory_accuracy` | Inventory accuracy | counted lines that matched ÷ counted lines, over counts submitted in the last 30 d | ≥ 99.5% of counted lines | `v >= 0.995` (:166) | inventory/counts.py:210-221 |
| 6 | `stock_out_rate` | Stock-out rate | carried SKUs with ATP ≤ 0 ÷ carried SKUs, now | ≤ 2% of carried SKUs | `<= 0.02` (replenishment/service.py:259, 304) | replenishment/service.py:299-305 |
| 7 | `days_of_cover` | SKUs with the right days of cover | share of forecast SKUs whose ATP ÷ daily demand is 1-2 d (fresh) or 3-5 d (others) | 100% within | met only if every measured SKU is within (:329) | :308-332 |
| 8 | `wastage_rate` | Wastage | value written off (`expiry`, `damage`) ÷ value sold, last 30 d | ≤ 1% of sales value | `<= 0.01` (:262, 350) | :345-351 |
| 9 | `replenishment_on_time` | Transfers on time | transfer orders received within 1 d of being raised ÷ those received, last 30 d | ≥ 95% within the lead time | `>= 0.95` (:263, 361) | :354-362 |
| 10 | `forecast_wape` | Forecast error (WAPE) | Σ\|actual − forecast\| ÷ Σ actual, backtest of the last 14 days | ≤ 30% | `<= 0.30` (:264, 369) | :365-370, calling forecasting/service.py:175-204 |
| 11 | `outbox_lag_seconds` | Event relay lag | age of the oldest event not yet relayed | ≤ 30 s | `v <= 30` (dashboard/service.py:175) | dashboard/service.py:60-64 |

How a card reads (web/ops.js:61-77):
- "No data yet" when the value is `None`.
- "Not available" when the source function is missing or fails (`_guarded`, dashboard/service.py:182-191).
- Unmet cards sort first, then met, then no data, then not available.

The handbook's own list of these figures has 8 of the 11. It leaves out packed-to-rider, days of cover and transfers
on time (docs/handbook/parts/6-metrics.html:101-112).

### 1.3 Where metrics appear

| Surface | What it shows | Data source |
| --- | --- | --- |
| Ops dashboard `web/ops.html` | "Needs action now": stalled orders, bags waiting too long for a rider, items out of stock. Also the 11 KPI cards, paid orders per hour over 12 h, live events, and a row per store. Refreshes every 15 s and on events (web/ops.js:4, 116-129, 146-176) | `GET /v1/stores/{id}/kpis`, `GET /v1/dashboard/overview`, `GET /v1/events`, WebSocket `/v1/ws/events` |
| Hub desk `web/index.html`, store side | 10 tiles: status, the 4 job states, average pack time, holds, items below reorder point, open transfer orders, relay lag. Also the stock table (on hand, held, ATP, reorder point) and transfer orders (web/app.js:484-526) | `GET /v1/stores/{id}/dashboard`, `/availability`, `/v1/transfer-orders`, `/v1/events` |
| Intake `web/intake.html` | Lot weights and trim; the farm's 30-day rejection rate (web/intake.js:47-49, 87-128) | farms endpoints |
| Picker `web/picker.html` | One line at a time, "n of m scanned" (web/picker.js:39-44) | pick-pack endpoints |
| Network map `web/network.html` | Hub zones; paid orders, turned-away lookups and requests per H3 cell; suggested sites with demand gained; totals (web/network.js:44-105) | `/v1/network-planning/heatmap`, `/suggestions`, `/v1/stores`, `/v1/cities` |
| Phone app (mobile/) | Customer: ETA, "Only N left", rescue deal, bill and savings, `pooled_with`, step times. Farmer: 30-day record, quality-check kg. Agent: bags waiting, trip km, tries left, delivered and not delivered | sections 3, 5, 7 |
| JSON endpoints with no page | fulfilment-metrics, supply-kpis, inventory-accuracy, forecasting backtest and compare, dispatch, attention, stock-audit, near-expiry, cycle counts, assortment recommendations, slotting plan | per entry |
| `GET /metrics` with Prometheus and Grafana | 8 series, 4 alert rules, 11 panels. These run only under `docker compose --profile monitoring`; nothing on AWS scrapes `/metrics` (docs/ARCHITECTURE.md:362-366) | app/metrics.py; monitoring/ |

---

## 2. The flow, and how metrics push on each other

### 2.1 Stages, their events, and the metrics each one moves

| Stage (call) | Events published | Metrics moved |
| --- | --- | --- |
| Farmer lists a lot (`POST /v1/listings`) | `listing.created` | F5 farm-to-hub km, F6 hub room, F7 lots expected |
| Hub weighs, grades and packs (`POST /v1/listings/{id}/intake`) | `listing.received` | F1, F2, F3, F4 |
| Dock, putaway, close (`/v1/goods-receipts/...`) | `stock.changed` (receipt), `goods.received` | F7 lots on dock, F8, F9, I1, I2 |
| Packaged goods: replenishment, transfer order, dispatch, receipt | `transfer_order.created` / `.dispatched`, `replenishment.capped`, `stock.low` | S10-S16 |
| Address check (`GET /v1/serviceability`) | none; a miss row when unserved | C1, C2, N1 |
| Shop (`GET /v1/stores/{id}/shop`) | none | C3, I2 |
| Hold (`POST /v1/reservations`) | `stock.changed` (reserved) | C6, C7, I2 |
| Bill and pay (`GET .../bill`, `POST /v1/orders`) | `order.paid`, `fulfilment.state_changed` (created), possibly `order.line_dropped` | C4, C5, C9, C10, P10 |
| Claim (`GET /v1/pickers/{id}/next-batch`) | `fulfilment.state_changed` (picking) | P17, P10, P11 |
| Scan, empty shelf, substitute | `stock.changed` (not_found), `order.line_dropped`, `order.line_substituted` | P14, P15, P16, I13, I7 |
| Pack (`POST /v1/fulfilment-jobs/{id}/packed`) | `stock.changed` (sale), `fulfilment.state_changed` (packed), `order.ready_for_pickup`, `rider.assigned` | P1-P10, S1 |
| Pool and trip (on pack, agent free, or timer) | `trip.formed` | D1-D4, C11, P13 |
| Bags out (`POST /v1/agent/trip/bags/{order}/load`) | `fulfilment.state_changed` (handed_over), `trip.left` | P6, D5 |
| Door (`.../deliver` or `.../fail`) | `trip.done` (delivered and failed counts) | D6, D7 |
| Timed jobs (app/background.py) | `stock.changed` (expired, expiry), `item.near_expiry`, `store.status_changed`, `stock.low` | C8, I11, I12, S9, P12, D2 |

### 2.2 Causal links as coded: what a hindered metric does downstream

↑ means the metric rises. Each link is a code path, not an inference from names.

| # | Cause | Effect downstream | Mechanism (file:line) |
| --- | --- | --- | --- |
| L1 | More kg turned away at intake | Accepted kg falls, so fewer units are packed, so on hand and ATP fall after putaway. Stock-out rate and failed holds rise. The farm's 30-day rejection rate rises | farms/service.py:299-308, 94-102; inbound/service.py:235; inventory/service.py:464 |
| L2 | More trim (accepted grams that do not fill a pack) | Fewer units. Trim is in neither the ledger nor the wastage KPI | farms/service.py:308; replenishment/service.py:347 |
| L3 | A hub's produce load rises (shelves plus lots already listed) | The hub is passed over, and the lot goes to a farther hub (≤ 60 km, 5 candidates) or is refused with 409. Farm-to-hub km rises | farms/service.py:107-140 |
| L4 | Less than 50% of shelf life left on arrival | The listing is refused (`too_old`), or the receipt line is `rejected`. Units are never stocked | farms/service.py:186-193; inbound/service.py:117-119 |
| L5 | Bins or a zone full | Putaway fails with `bin_full`; units wait on the dock or are sent back at close. Replenishment lines are cut (`capped`) | slotting/service.py:240-258; inbound/service.py:256-308; replenishment/service.py:195-217 |
| L6 | More carts held (10 min each) | `qty_reserved` rises, so ATP falls for everyone else. More holds fail with 409, so `reservations_total{insufficient_stock}` and the failed-hold share rise. The sweep (every 30 s) gives expired holds back | inventory/service.py:163-188, 270-278 |
| L7 | Safety buffer raised | ATP and the shop's count fall, and stock-out rate rises. The replenishment position does not change, because it ignores the buffer | inventory/service.py:59-63; replenishment/service.py:103 |
| L8 | Paid orders pile up (jobs `created` + `picking` > 5) | The hub turns `busy`. Its delivery radius shrinks to 70%, so lookups at the edge become misses and network demand rises. The ETA quote gains 5 min | fulfilment/service.py:86-98; serviceability/service.py:77, 179-187, 234-240 |
| L9 | 4 or more orders waiting | A picker takes 3 orders per walk. Walking per order falls (48% measured), items per picker-hour rise, and order-to-pack falls at peak | pickpack/service.py:87; scripts/compare_picking.py |
| L10 | A picker idle for 5 min | The order is listed as stalled. With nothing in its tote it goes back to the queue (checked every 60 s): order-to-pack rises, and claim-to-pack starts again | fulfilment/service.py:310-360 |
| L11 | Shelf empty, or batch expired, at the scan | `not_found` write-offs cut on hand and ATP, and a cycle count of the bin opens. The line moves to another bin or is dropped. A drop lowers the fill rate and the order total and offers a substitute; an accepted substitute restores the fill rate | pickpack/service.py:280-349; inventory/service.py:697-749; counts.py:227-267; orders/service.py:273-289; inventory/service.py:357-364 |
| L12 | Wrong barcode, too many units, or an expired batch | `scans_total{mismatch}` rises | pickpack/service.py:150-171 |
| L13 | Pack | `commit_sale` cuts on hand and reserved by the same amount, so ATP does not change, and writes a `sale` ledger row. That row feeds daily sales, which drive the forecast, slotting velocity, assortment and the wastage denominator. It also adds an order-to-pack sample, marks the order packed and checks for a trip | inventory/service.py:686-694; pickpack/service.py:352-390; forecasting/service.py:23-40 |
| L14 | Nothing found at pack | Job and order are cancelled. The fill rate counts them as 0 of N units | pickpack/service.py:376; orders/service.py:260-261; fulfilment/service.py:274-291 |
| L15 | Packed orders waiting with an agent free: 4 or more waiting, or the oldest has waited 10 min (0.5 on staging) | A trip forms (at most 6 orders), with planned km. With no agent, bags wait: the "bags waiting too long" list (over 5 min) grows and packed-to-handover p90 rises | delivery/service.py:54-59, 122-148; fulfilment/service.py:363-379 |
| L16 | Agent confirms every bag | `handed_at` is set, giving a packed-to-handover sample. The trip leaves and its orders become `out_for_delivery` | fulfilment/riders.py:65-87; delivery/service.py:268-285 |
| L17 | 5 wrong door codes | The hand-over locks, the stop fails and the order ends `delivery_failed`. The bag is not put back in stock (not built) | delivery/service.py:325-351 |
| L18 | Trip done | The agent is free from now, so the next trip may form at once | delivery/service.py:288-304 |
| L19 | A use-by date passes | The hourly `expiry` write-off cuts on hand: wastage and stock-out rate rise. Until the picker reaches the line, held units can exceed on hand (audit `reserved_over_on_hand`) | inventory/service.py:628-647, 804-844 |
| L20 | A batch is within 1 day of its use-by date | Its units sell at the rescue price (30% off), so an order's `savings` rise. Nothing measures whether that cut wastage | catalogue/service.py:24-31; orders/service.py:53-58, 231-246 |
| L21 | Sales history and a manual forecast run | σ comes from the forecast's own errors and sets the reorder point and target. Replenishment (every 15 min, packaged goods only) raises transfer orders, which count as in transit, then feed transfers-on-time once received. Days of cover uses the forecast. A higher WAPE gives a higher σ, a higher reorder point, more stock, more space pressure and more capped lines | forecasting/service.py:43-80, 164-172; replenishment/service.py:79-121 |
| L22 | Less free space in a zone | The most urgent SKUs (fewest days of cover) are ordered first; the rest are cut | replenishment/service.py:195-217 |
| L23 | Requests for delivery (weighted × 5) plus misses | Unmet demand per cell rises, so suggested sites change. Once an admin opens a hub, zones are rebuilt and misses in those cells stop | network_planning/service.py:36-103; serviceability/service.py:130-176 |
| L24 | The event relay falls behind | Outbox lag rises, the live feed falls behind, the KPI is missed above 30 s and the alert fires | dashboard/service.py:60-64; events.py:58-91 |
| L25 | Any stock write | The hub's ATP cache entry is dropped, so the hit rate falls and availability reads slow down (median 2.7 ms with 92% hits against 10.8 ms without) | app/cache.py:53-102; docs/handbook/parts/6-metrics.html:93 |
| L26 | One address calling open endpoints faster than 20/s (bursts to 40) | 429 refusals | app/rate_limit.py:31-56 |
| L27 | A count difference worth more than ₹500 | The count waits for a manager (`count.needs_approval`); smaller ones apply at once. Inventory accuracy counts both | inventory/counts.py:121-131, 210-221 |
| L28 | Staging's stand-ins | Demo farms top up any produce item with ATP < 6 every 30 min, which holds the stock-out rate down. The demo hub packs orders after 45 s, so order-to-pack sits near 45-55 s (50 s measured) and picker productivity is the code's, not a person's | app/demo_supply.py:187-228; app/demo_hub.py:51-75 |

### 2.3 Links the design intends but nothing measures (docs only)

- The rescue price should cut wastage: "Wastage is a number this system is judged on" (docs/DESIGN.md:275-277). No
  metric counts rescued units sold.
- Pooling should give fuller trips, with the deadline capping what waiting costs (docs/DESIGN.md:353-357). With one
  order an hour it saves nothing, and the order rate at which it pays is unmeasured (docs/DESIGN.md:366-368;
  docs/handbook/parts/4-decisions.html:84-85).
- Batch picking should raise throughput at peak but add wait when orders are few. Only the first half was measured
  (docs/history/guide-member-2-fulfilment.md:267-268; docs/history/report/member2-fulfilment.tex:192-206).
- z = 1.65 should mean running out in at most 5% of cycles (app/config.py:83;
  docs/history/guide-member-3-supply.md:79). Not measured.
- A request for delivery should be worth 5 turned-away lookups, but "nothing measures how many requesters go on to
  order" (docs/DESIGN.md:170-181).
- Picking the oldest batch first should give each batch its best chance to sell in time
  (docs/handbook/parts/4-decisions.html:21-26). Not measured.

---

## 3. Customer and shop

### C1. Delivery-time quote (`eta_minutes`), coded
- **Measures:** minutes the shop promises for delivery to an address, before anything is ordered.
- **Formula:** `ceil(PACK_MINUTES + distance_km × MINUTES_PER_KM)`, plus `BUSY_PENALTY_MINUTES` when the hub is `busy`.
  `distance_km` runs from the hub to the centre of the address's H3 cell (resolution 9), and is stored in
  `store_zones`. The constants 2, 3 and 5 are fixed in code, not environment settings.
- **Unit:** whole minutes. **Target:** not found.
- **Code:** app/modules/serviceability/service.py:74-78 (`eta_minutes`), called from `check` :219-233; constants at
  app/config.py:221-223.
- **Shown:** `GET /v1/serviceability` (serviceability/router.py:16-19). The phone shows "{n} min" in the shop header,
  on the location screen and in the cart (mobile/src/app/(customer)/(tabs)/home.tsx:241-245; location.tsx:214;
  cart.tsx:125-127). An order's own `eta_minutes` is always `null` (app/modules/orders/service.py:86).
- **Moves:** up with distance and when the hub is busy (L8); down when a nearer hub opens. The quote leaves out the
  picking queue, the pooling wait and roads.

### C2. Distance to the serving hub, or to the nearest hub, coded
- **Formula:** for a served address, `round(zone.distance_km, 2)`: the haversine distance to the cell's centre,
  worked out when zones are rebuilt (serviceability/service.py:81-104). For an unserved address, the PostGIS distance
  to the nearest open hub, in km to 2 decimals (:42-53, 241-245).
- **Unit:** km. **Thresholds:** a hub serves the cells within its radius: 3.0 km for the seeded Bangalore hubs and
  Bhilai's hubs, 2.0 km for a new Bangalore hub (app/seed.py:30-33, 134). A busy hub serves only within 70% of its
  radius (`BUSY_RADIUS_FACTOR`, app/config.py:213; serviceability/service.py:186).
- **Code:** serviceability/service.py:219-245 (`check`).
- **Shown:** `GET /v1/serviceability`. The phone says "The nearest hub, {name}, is {x} km away"
  (location.tsx:219-222).
- **Moves:** a hub opened or closed; a hub turning busy.

### C3. Rescue offer per item (rescue units, rescue price), coded
- **Measures:** how many units of an item can be bought at the lower price, and that price.
- **Formula:**
  - Rescue units = the smaller of ATP and the free units in batches where `(use_by - today).days <=
    RESCUE_WITHIN_DAYS`. A batch's free units are its quantity less the units promised to unpacked orders.
  - Rescue price = `max(1, round(price × (1 - RESCUE_DISCOUNT)))`.
- **Unit:** units; ₹. **Thresholds:** 1 day and 30% (app/config.py:130-131).
- **Code:** catalogue/service.py:24-31 (`in_rescue`, `rescue_price`) and :34-95 (`shop`; the rescue figure at :87
  and :93).
- **Shown:** `GET /v1/stores/{id}/shop` (catalogue/router.py:12-13). The phone strikes through the usual price, shows a
  "{p}% off" badge and "Rescue deal ... {n} at this price" (mobile/src/components/ProductCard.tsx:82-90;
  app/(customer)/product/[id].tsx:122-127; lib/bill.ts:14-16).
- **Moves:** up as batches reach their last day; down as orders hold, take or buy those units, or as the batch
  expires and is written off.

### C4. Order bill: item total, rescue savings, delivery fee, total, coded
- **Formula:**
  - item total = Σ qty × list price
  - savings = Σ qty × (list price − unit price)
  - delivery fee = 0
  - total = item total − savings + fee (orders/service.py:53-58)
  - Before payment, the lines are what the hub would allocate, oldest batch first, with units in their last day at
    the rescue price (:104-120).
  - After payment, the lines are re-priced from the pick tasks (:231-246). A dropped unit comes off, dearest first
    (:273-289); a substitute is added at the price it was offered at (:292-304).
- **Unit:** ₹. **Guard:** `409 price_changed` when the total is above the customer's `expected_total` + 0.005
  (:145-157).
- **Shown:** `GET /v1/reservations/{id}/bill`, `POST /v1/orders`, `GET /v1/orders` and `/v1/orders/{id}`
  (orders/router.py:28-58). Checkout asks for the bill again every 20 s (mobile/src/api/queries.ts:158-167).
- **Moves:** savings rise with the rescue units allocated; the total falls with drops and rises with substitutes.

### C5. Price-change refusals (`409 price_changed`), raw: not counted
- **Measures:** payments refused because the order would cost more than the total the customer saw.
- **Formula:** refused when `order.total > expected_total + 0.005` (orders/service.py:151). The hold stays held
  (:186-191).
- **Unit:** a count, kept nowhere. There is no counter and no event; the refusal appears only as a 409 in the request
  log and in `http_request_duration_seconds{route="/v1/orders",status="409"}`.
- **Moves:** two customers paying for the same last rescue units within the 10-minute hold.

### C6. Checkout holds by result (`reservations_total{result}`), coded (Prometheus)
- **Formula:**
  - `held` +1 after a new hold commits (inventory/service.py:208).
  - `insufficient_stock` +1 when any line's guarded UPDATE changed no row (:173-178).
  - A retry with the same order id returns the first hold and counts nothing (:156-158).
  - Derived: failed-hold share = rate(`insufficient_stock`) ÷ rate(all) over 5 minutes.
- **Unit:** count; a share. **Threshold:** alert `ReservationFailureSpike` above 0.2 for 5 minutes
  (monitoring/alerts.yml:6-11). The file calls its thresholds "first guesses" (:1-2).
- **Code:** app/metrics.py:9; inventory/service.py:135-209.
- **Shown:** `GET /metrics` (app/monitoring.py:114-128); Grafana "Checkout holds per second, by result"
  (monitoring/grafana/dashboards/darkstore.json, panel 7).
- **Moves:** refusals rise when ATP is low (L6, L7, stock-outs). The counter goes up before the commit, so a
  rolled-back request still counts (docs/ARCHITECTURE.md:336-337).

### C7. Holds in progress (all hubs), and active holds per hub, coded
- **Formula:** the count of `reservations` with status `held`. The gauge counts every hub
  (app/monitoring.py:120-121; app/metrics.py:13); `active_holds` counts one (dashboard/service.py:45-47).
- **Unit:** count. **Target:** none.
- **Shown:** Prometheus `holds_in_progress` (Grafana panel 3); hub desk tile "Holds in progress" (web/app.js:506).
- **Moves:** up with each new hold. Down on payment, release, cancel or expiry: a hold lasts 10 minutes, and expired
  holds are swept every 30 s (app/config.py:66-68).

### C8. Expired holds released, coded (output of a timed job)
- **Formula:** the number of `held` reservations past `expires_at` that this sweep moved to `expired`
  (inventory/service.py:270-278).
- **Unit:** count per sweep.
- **Shown:** `POST /v1/admin/sweep-reservations` (inventory/router.py:134-137) and the hub desk's button
  (web/app.js:607). The timer runs every 30 s (app/background.py:23-26, 84-85). It logs its result, but the
  `darkstore` loggers have no handler, so nothing reaches CloudWatch (docs/HANDOVER.md:447).
- **Moves:** up with abandoned carts.

### C9. Paid orders per hour, coded
- **Formula:** the count of `fulfilment_jobs.created_at` in each UTC clock hour over the last 12 hours
  (dashboard/service.py:230-238; `CHART_HOURS = 12` at :130). One job is made per paid hold, so orders paid at the
  hub desk count too.
- **Unit:** orders per hour.
- **Shown:** `orders_per_hour` on the KPI board, drawn as the "Paid orders per hour" bars (web/ops.js:79-91).
- **Moves:** demand; failed holds; misses.

### C10. Order status timeline, raw
- **Formula:** each guarded status move writes an `order_events` row with its time: placed, confirmed, packed,
  pooled, out_for_delivery, then delivered, cancelled or delivery_failed (orders/service.py:91-99, 219).
- **Unit:** timestamps. No duration (order to door, packed to pooled, ...) is computed from them: see Y1 and Z4.
- **Shown:** `GET /v1/orders/{id}` `history` (orders/service.py:75); the phone's timeline
  (mobile/src/components/OrderStatus.tsx:68, 96-98).

### C11. Orders sharing a trip (`pooled_with`), coded
- **Formula:** the number of stops on the order's trip, minus 1; null before the order is on a trip
  (orders/service.py:84).
- **Unit:** count. **Limit:** a trip takes at most 6 orders (`TRIP_MAX_ORDERS`).
- **Shown:** `GET /v1/orders/{id}`; the phone's "Your bag rides with {n} other orders" (order/[id].tsx:218-227).
- **Moves:** the pooling rule (D2) and the compass direction of the orders waiting (D3).

### C12. Cancelled orders (job count), coded
- **Formula:** the count of `fulfilment_jobs` in state `cancelled`, over all time (dashboard/service.py:21-26, 42-43).
  This covers orders cancelled before packing (fulfilment/service.py:149-194) and orders packed with nothing found
  (pickpack/service.py:376).
- **Unit:** count. No rate is computed (Z2).
- **Shown:** `orders.cancelled` in `GET /v1/stores/{id}/dashboard`. No tile shows it.

### C13. Refund and charge amounts, raw (event payloads)
- **Formula:**
  - `refund_amount` = Σ qty × today's list price. It is carried on `order.line_dropped`
    (fulfilment/service.py:61-73) and on `order.cancelled`, for only the units that cancel released (:187-191).
  - A substitute's `charge_amount` is worked out the same way (pickpack/service.py:261-264).
  - Both use today's list price, not the rescue price paid (fulfilment/service.py:61-65, marked "shortcut").
- **Unit:** ₹. Never added up.
- **Shown:** the live event feed. Payment is a stand-in and no money moves (docs/DESIGN.md:246-250).

**Numbers the phone works out itself.** The cart's estimate and its line split are calculated on the phone
(mobile/src/lib/bill.ts:29-80), as is the "Expected by" time (`placed_at` plus the shop's ETA,
app/(customer)/order/[id].tsx:186-191). The hold countdown is on the phone too (components/HoldCountdown.tsx:56-93).
None of these is a server metric.

---

## 4. Inventory

### I1. Stock level per SKU: on hand, held, safety buffer, reorder point, target, coded
- **Measures:** for each hub and SKU, the units on the books, the units held for carts and paid orders, the units
  hidden from customers, and the reorder settings.
- **Formula:** one `stock_levels` row. On hand = Σ `stock_items.qty` = Σ `stock_ledger.delta` (checked by I10).
  Defaults: buffer 0, reorder point 10, target 40 (app/models.py:281-286).
- **Unit:** units.
- **Code:** only app/modules/inventory/service.py writes it: `receive` :428-467, `adjust` :517-595, `commit_sale`
  :686-694, write-offs :628-647 and :697-749, `reserve` :135-209, `unreserve` :308-315.
- **Shown:** `GET /v1/stores/{id}/availability` (inventory/router.py:72-80); the hub desk stock table
  (web/app.js:517-526); `GET /v1/stores/{id}/stock`, per bin and batch (router :120-124).
- **Moves:**
  - On hand rises with putaway and count gains. It falls with packing (sale), expiry, damage and theft adjustments,
    `not_found` write-offs and count losses.
  - Held rises with holds and substitutes. It falls with packing, release, hold expiry, cancels and dropped lines.

### I2. Available to promise (ATP), coded
- **Formula:** `max(0, on_hand - reserved - safety_buffer)` (inventory/service.py:59-63).
  - The whole-hub list is cached for up to 2 s (`ATP_CACHE_SECONDS`, app/config.py:72; inventory/service.py:71-76,
    99-100).
  - A hold never reads the cache: it is a guarded UPDATE on the database (:163-172).
- **Unit:** units. **Thresholds in the app:** "Only N left" at N ≤ 3 and "Out of stock" at 0
  (mobile/src/components/ProductCard.tsx:23, 76-80).
- **Shown:** availability; the shop's `atp`; the hub desk stock table; the phone.
- **Moves:** up with putaway, released or expired holds, cancels and count gains. Down with holds, write-offs and the
  buffer. Packing leaves it unchanged, because on hand and held fall together (:693).

### I3. SKUs carried, coded
- **Formula:** the number of `stock_levels` rows at the hub (dashboard/service.py:48).
  - A row is created the first time a SKU is stocked or added to the assortment (inventory/service.py:379-383;
    assortment/service.py:34-50).
  - It is removed when the SKU is dropped (:115-140).
- **Shown:** `skus_stocked` in the store dashboard. It is the denominator of the stock-out rate (S7).

### I4. SKUs out of stock, coded
- **Formula:** carried SKUs with ATP ≤ 0. Computed in three places:
  - the store dashboard count (dashboard/service.py:51);
  - the "Needs action" list of names, read from the cached availability list (:226);
  - the city overview's `out_of_stock` (:251).
  - S7 is the same set as a share.
- **Target:** through S7 (≤ 2%).
- **Shown:** `GET /v1/stores/{id}/dashboard`; the ops "Out of stock" tile (web/ops.js:50-59); the "All stores" table
  (:93-98).
- **Moves:** as I2.

### I5. SKUs below reorder point ("low stock"), coded
- **Formula:** carried SKUs with `on_hand - reserved < reorder_point`. This uses physical stock: the buffer is not
  subtracted (dashboard/service.py:37, 52; city overview :251).
- **Threshold:** each SKU's reorder point. It defaults to 10 and is set by a forecast run (S4) or by a manager
  (replenishment/service.py:145-178).
- **Shown:** hub desk tile "Items below reorder point", flagged when above 0 (web/app.js:507); the ops "Low stock"
  column. The hub desk stock table highlights a row on a different test, `atp < reorder_point` (web/app.js:520).
- **Moves:** sales, holds and write-offs push it up; receipts bring it down; so do reorder-point changes.

### I6. Low-stock signal (`stock.low` event), coded
- **Formula:** on a `stock.changed` whose cause is reserved, sale, damage, expiry, theft, count or not_found,
  publish when `on_hand - reserved < reorder_point` (replenishment/service.py:28, 32-59). Two exceptions:
  - not when a manager has stopped reordering the SKU;
  - at most once per SKU since stock last came in, meaning the last positive ledger row that was not a move.
- **Unit:** events, counted by `events_published_total{type="stock.low"}`.
- **Shown:** the live event feed. Nothing handles it (docs/ARCHITECTURE.md:197). It fires for farm produce too, which
  no code reorders.

### I7. Inventory accuracy, KPI
- **Measures:** how often a blind count agrees with the records.
- **Formula:** lines with `counted_qty == system_qty` ÷ all lines.
  - It covers counts with status `submitted` or `approved` and `submitted_at` in the last 30 days; rejected counts
    are left out.
  - `system_qty` is the bin's units at submission, less units already scanned into totes (counts.py:76-88).
- **Unit:** fraction (4 decimals), with `lines_counted`, `lines_matching` and `days`. **Target:** ≥ 99.5%
  (dashboard/service.py:120, 166).
- **Code:** app/modules/inventory/counts.py:210-221.
- **Shown:** `GET /v1/stores/{id}/inventory-accuracy` (inventory/router.py:242-247); the KPI board.
- **Moves:** down when counts find differences (theft, mis-picks, unrecorded damage, units in the wrong bin). An
  empty-shelf report opens a count of that bin by itself (counts.py:227-234), so picking problems feed this KPI. It
  stays None until a count is submitted.

### I8. Cycle-count difference value, coded
- **Formula:** Σ over the count's lines of `|counted - system| × SKU.price` (counts.py:121-122).
- **Unit:** ₹. **Threshold:** up to `COUNT_AUTO_APPROVE_VALUE` (₹500, app/config.py:75) it is applied at once; above
  that it waits for a manager and `count.needs_approval` is published (counts.py:125-129).
- **Shown:** `difference_value` in the count view (counts.py:190-204), at `GET /v1/cycle-counts/{id}` and `GET
  /v1/stores/{id}/cycle-counts` (inventory/router.py:205-239).

### I9. Counts waiting for approval, raw
- **Formula:** cycle counts in status `submitted`, listed by `GET /v1/stores/{id}/cycle-counts?status=submitted`
  (inventory/router.py:234-239); `count.needs_approval` events. Not counted.
- **Moves:** up with large differences (I8); down when a manager approves or rejects (counts.py:161-179).

### I10. Stock audit mismatches, coded
- **Measures:** whether the three records of stock agree.
- **Formula:** per hub and SKU, any of these is a mismatch (inventory/service.py:804-844):
  - `on_hand_vs_bins`: on hand is not Σ stock items;
  - `on_hand_vs_ledger`: on hand is not Σ ledger deltas;
  - `negative_on_hand`;
  - `negative_reserved`;
  - `reserved_over_on_hand`, which is normal for a while after an expiry write-off (:812-813).
- **Unit:** a list. **Target:** empty.
- **Shown:** `GET /v1/admin/stock-audit` returns `{"consistent", "mismatches"}` (inventory/router.py:148-155). Every
  test that moves stock calls it. There is no alert (docs/ARCHITECTURE.md:366).
- **Moves:** only a bug or a direct database write.

### I11. Near-expiry batches, coded
- **Formula:** batches with qty > 0 and today ≤ use-by ≤ today + days, each with `days_left`; the endpoint's default
  is 2 days (inventory/service.py:650-666). The hourly job publishes `item.near_expiry` at most once per batch per UTC
  day, with `NEAR_EXPIRY_DAYS = 2` (:669-683; app/config.py:79; background.py:29-33).
- **Unit:** batches, units, days.
- **Shown:** `GET /v1/stores/{id}/near-expiry?days=` (inventory/router.py:158-162); the live event feed.
- **Moves:** time passing; short-life receipts; sales of those batches.

### I12. Units written off for expiry, coded (output of a timed job)
- **Formula:** for each batch with a use-by date before today (India's date) and qty > 0, remove its qty less any
  units already in totes. Each batch gets one `expiry` ledger row; the function returns the units removed
  (inventory/service.py:628-647).
- **Unit:** units per run. It runs hourly and at start (`EXPIRY_INTERVAL_SECONDS` 3600, app/config.py:78;
  background.py:88-90), or on `POST /v1/admin/expire-stock` (inventory/router.py:140-145).
- **Feeds:** wastage rate (S9) and stock-out rate (S7).
- **Moves:** up with slow sales of short-life produce and with over-ordering; down with rescue-price sales and
  oldest-first picking.

### I13. Write-offs by ledger reason (shrinkage), raw
- **Measures:** units removed, by reason.
  - `damage`, `theft` and `count` come from manager adjustments (`POST /v1/stock-adjustments`,
    inventory/router.py:105-117).
  - `not_found` comes from empty-shelf reports (inventory/service.py:697-749).
  - `expiry` is I12.
  - `sale` and `move` are not losses.
- **Formula:** ledger rows with `delta < 0`, by reason (the reasons are listed at app/models.py:314). Nothing adds
  them up, except wastage, which takes expiry and damage only (S9).
- **Unit:** units. **Shown:** `GET /v1/stores/{id}/ledger` (inventory/router.py:127-131).

### I14. Days to expiry per batch in a bin, coded
- **Formula:** `(use_by - today).days` for each stock item with qty > 0 (inventory/service.py:850-867).
- **Shown:** `GET /v1/stores/{id}/stock` (inventory/router.py:120-124).

### I15. Bin room and zone load, coded
- **Formula:** room in a bin = its capacity less the units in it (slotting/service.py:103-106).
  - Every hub has 12 ambient bins of 200 units, 4 chilled of 150 and 2 frozen of 100 (serviceability/service.py:25,
    107-119).
  - A putaway or adjustment that would overfill a bin is refused with `bin_full` (slotting/service.py:240-258).
  - Zone room caps reorders (S13).
- **Unit:** units. It appears only inside `bin_full` errors.

---

## 5. Inbound and farm intake

### F1. A lot's quality check: received, rejected, accepted and trim kg, and grade, coded
- **Formula:** weights are kept in whole grams (farms/service.py:257-275, 292-308).
  - Accepted = received − rejected. Grade `reject` turns the whole lot away.
  - Trim = accepted − Σ units × unit grams. Units = accepted ÷ the smallest unit's grams, rounded down, unless the
    receiver chose the packs.
  - What arrives may weigh up to 10% more than was listed (`INTAKE_OVER_TOLERANCE`, app/config.py:150; :293-296).
- **Unit:** kg (3 decimals); grade A, B, C or reject (:24). **Target:** none.
- **Code:** farms/service.py:278-329 (`intake`); `check_view` :164-168.
- **Shown:**
  - `POST /v1/listings/{id}/intake` (farms/router.py:105-115);
  - the farmer's `GET /v1/listings`;
  - the intake page's messages (web/intake.js:87-128);
  - the phone's Received, Accepted and Rejected tiles (mobile/src/app/farmer/index.tsx:267-321). The phone never
    shows trim.
- **Moves:** the lot's quality, the receiver's judgement, and the pack size chosen (for trim).

### F2. Shortfall against the listing, coded
- **Formula:** `max(listed - received, 0)` in kg (farms/service.py:327). Shown only in the intake answer.

### F3. Units packed from a lot, coded
- **Formula:** units per SKU from `_units` (farms/service.py:257-275). They wait on a new goods receipt's dock as batch
  `L<listing>`, with use-by = harvest date + shelf life (:309-316).
- **Shown:** `packed` in the intake answer; the intake page.

### F4. Farm rejection rate over 30 days, coded
- **Formula:** Σ rejected g ÷ Σ received g over the farm's quality checks with `checked_at` in the last 30 days. It
  also returns `delivered_kg_30d` (the received weight) and `rejected_kg_30d` (farms/service.py:94-102). It is None
  until the farm's first delivery.
- **Unit:** fraction (3 decimals). **Target:** not found. The journal calls it HLD 10.9's ranking of farmers
  (docs/journal/2026-11-23-farm-supply.md:23).
- **Shown:**
  - `GET /v1/farms` (`farm_view` :58-64);
  - beside each lot in `GET /v1/stores/{id}/expected-drops` (:237-244);
  - the intake page, as "{n}% turned away in 30 days" (web/intake.js:47-49);
  - the farmer's home screen in the app (mobile/src/app/farmer/index.tsx:174-178).
- **Moves:** F1's rejected kg.

### F5. Farm-to-hub distance, coded
- **Formula:**
  - `hub_distance_km`: the PostGIS distance from the farm to the hub chosen, 1 decimal (farms/service.py:117-136,
    204).
  - `nearest_hub.distance_km`: the farm's nearest open hub within 60 km (:58-64).
- **Unit:** km. **Thresholds:** hubs are searched within `HUB_SEARCH_KM` (60), nearest `HUB_CANDIDATES` (5) first
  (app/config.py:124-125).
- **Shown:** the listing answer (the phone does not read it); the farm view, where the phone shows "Nearest hub ...
  km away".
- **Moves:** L3: full hubs push lots farther away.

### F6. A hub's room for produce, coded
- **Formula:** free grams = `capacity_kg × 1000` − (Σ units on the shelves × unit grams + Σ grams of the lots listed
  for this hub) (farms/service.py:107-114, 132). `capacity_kg` defaults to 5000 (app/models.py:71).
- **Unit:** kg. **Threshold:** the lot must fit. It appears only in the details of `409 no_hub_with_room` ("room for
  X kg only", :133-134).
- **Moves:** up with sales, write-offs and withdrawn listings; down with new listings and putaways.

### F7. Lots expected, and lots on the dock, coded
- **Formula:**
  - Expected: the hub's listings in status `listed`, by drop slot (farms/service.py:237-244).
  - On the dock: lots whose goods receipt is still open (:247-254).
- **Unit:** lists, not counted. **Shown:** `GET /v1/stores/{id}/expected-drops` and `/lots-on-dock`
  (farms/router.py:90-102); the intake page.

### F8. Goods-receipt line quantities, coded
- **Formula:** per receipt line (inbound/service.py:30-41):
  - `scanned`: good units on the dock;
  - `damaged`;
  - `rejected`: shelf life left below `MIN_REMAINING_SHELF_LIFE` (0.5) of the full shelf life (:114-121);
  - `put_away`;
  - `on_dock` = scanned − put away, while the receipt is open;
  - `sent_back` = scanned − put away, once it is closed.
- **Unit:** units. **Shown:** `GET /v1/goods-receipts/{id}` and every receipt step (inbound/router.py:57-134).
- **Moves:** arrival quality, shelf life, room in the bins (L5).

### F9. Receipt reconciliation: ordered against received, coded
- **Formula:** on closing, per SKU (inbound/service.py:256-308):
  - ordered (from the transfer order's lines), received (put away), damaged, rejected and sent back;
  - `shortfalls`: the rows where received < ordered;
  - `goods.received` carries `discrepancies`: the rows where received ≠ ordered.
- **Quirk:** a farm lot has no transfer order, so ordered is 0 and every line counts as a discrepancy.
- **Unit:** units; counts. **Shown:** the close answer; the `goods.received` event.

### F10. Demo-farm lots delivered (staging only), coded
- **Formula:** at each open hub, for each produce item whose units' summed ATP is below `DEMO_SUPPLY_MIN_UNITS` (6),
  one lot goes through intake and putaway. The function returns `{store, item, farm, units}` (app/demo_supply.py:187-228;
  lot sizes at :50-63).
- **Shown:** `POST /v1/admin/demo-supply` (app/main.py:98-103). The timer runs every 30 minutes when `DEMO_SUPPLY` is
  on (background.py:111-114).
- **Moves:** produce ATP. It keeps the stock-out rate low on staging (L28).

---

## 6. Picking and packing

### P1. Order to packed, p90, KPI
- **Measures:** time from payment to a packed bag, for 9 orders in 10.
- **Formula:** jobs with `packed_at` in the last 30 days and state `packed` or `handed_over`. Each gives
  `packed_at - created_at` in seconds; take the p90 by nearest rank below (fulfilment/service.py:279-283, 296,
  247-250).
  - `created_at` is set when `order.paid` creates the job (:20-42).
  - It covers the queue wait, the walk and the scanning.
  - Orders paid at the desk are included. Jobs cancelled at packing are not timed.
- **Unit:** s (1 decimal). **Target:** ≤ 120 s (dashboard/service.py:114, 157).
- **Shown:** `GET /v1/stores/{id}/fulfilment-metrics` (fulfilment/router.py:39-42); the KPI board.
- **Moves:**
  - Up: a backlog larger than the pickers can clear; stalled orders sent back to the queue (L10); short picks and
    substitutes, which add lines; expired batches found at the scan; fewer pickers.
  - Down: batch picking at peak (L9); more pickers; on staging, the demo hub packing at 45 s.

### P2. Order to packed, p50, coded
- **Formula:** as P1 with q = 0.5 (fulfilment/service.py:295). Shown in fulfilment-metrics only.

### P3. Claim to packed, p90, coded
- **Formula:** `packed_at - picking_at` for packed jobs (fulfilment/service.py:284, 297).
  - `picking_at` is cleared when a stalled job is released (:350) and set again by the next claim
    (pickpack/service.py:47).
  - Every order in a batch is packed at the end of the shared walk, so each one's claim-to-pack covers the whole walk.
- **Shown:** fulfilment-metrics.
- **Moves:** walking (bin layout, slotting), lines per order, empty shelves, batch size.

### P4. Average time to pack (mean), coded
- **Formula:** the mean of `packed_at - created_at` over jobs in `packed` or `handed_over` with `packed_at` in the last
  30 days (dashboard/service.py:28-33, 44).
- **Shown:** `GET /v1/stores/{id}/dashboard`; hub desk tile "Average pack time" (web/app.js:505).

### P5. Time to pack, per job, coded
- **Formula:** `packed_at - created_at` (fulfilment/service.py:209-210, 222).
- **Shown:** `GET /v1/fulfilment-jobs/{id}` and the job list (fulfilment/router.py:32-36, 59-64).

### P6. Packed to handover, p90, KPI ("Packed to rider")
- **Measures:** how long packed bags wait at the hub before they leave.
- **Formula:** `handed_at - packed_at` over jobs packed in the last 30 days that have a `handed_at`; p90
  (fulfilment/service.py:285, 298). `handed_at` is set in one of two ways:
  - the hub desk hands the bag to a made-up rider (fulfilment/riders.py:102-140, at :124);
  - a delivery agent confirms the bag into a trip (riders.py:65-87, at :73).
- **Unit:** s. **Target:** ≤ `RIDER_WAIT_MINUTES` × 60 = 300 s (dashboard/service.py:117-119, 160-161;
  app/config.py:108).
- **Shown:** fulfilment-metrics; the KPI board.
- **Moves:**
  - Up: the pooling wait (a trip is due only at 4 orders or 10 minutes); no agent on duty; agents out on trips; bags
    not yet confirmed.
  - Down: more agents; staging's half-minute wait.
  - A bag that never leaves has no `handed_at`, so it never enters this figure; it shows up in P13 instead.

### P7. Fill rate, KPI
- **Measures:** the share of ordered units that were picked.
- **Formula:** for jobs with `packed_at` in the last 30 days, in any state (so a job packed as `cancelled`, with nothing
  found, counts as 0 picked) (fulfilment/service.py:279-291, 299):
  - units picked = Σ `PickTask.qty` with status `picked`;
  - units ordered = Σ `ReservationLine.qty` of the same jobs.
  - A substitute rewrites the reservation line (inventory/service.py:357-364), so its units count as both ordered and
    picked.
  - A dropped unit stays on the reservation line, so it lowers the rate.
- **Unit:** fraction. **Target:** ≥ 99% (dashboard/service.py:115, 158).
- **Shown:** fulfilment-metrics; the KPI board.
- **Moves:**
  - Down: empty shelves with no other bin (L11); units the job could not allocate when it was created
    (fulfilment/service.py:49-56); expired batches with no fresh batch.
  - Up: accepted substitutes; accurate stock (I7); units found in another bin.

### P8. Items per picker-hour, KPI ("Picker productivity")
- **Formula:** units picked (as P7) ÷ picker-hours (fulfilment/service.py:253-271, 292, 300). Picker-hours are, for
  each picker, the union of the `[picking_at, packed_at]` spans of jobs packed in the window: a batch's overlapping
  orders count once.
- **Unit:** units per hour (1 decimal). **Target:** ≥ 100 (dashboard/service.py:116, 159).
- **Shown:** fulfilment-metrics; the KPI board.
- **Moves:**
  - Up: batch picking; shorter walks; more units per order.
  - Down: empty-shelf handling; slow scanning.
  - Idle time between orders is not counted. On staging the demo hub counts as a picker, and its scans take no time.

### P9. Orders packed, coded
- **Formula:** jobs in `packed` or `handed_over` with `packed_at` in the last 30 days (fulfilment/service.py:282, 294).
- **Shown:** fulfilment-metrics.

### P10. Jobs by state: orders waiting, bags waiting, coded
- **Formula:** jobs per state (`created`, `picking`, `packed`, `handed_over`, `cancelled`) over **all time**
  (dashboard/service.py:21-26, 42-43). In the city overview, waiting orders = created + picking, and bags waiting =
  packed (:249-250).
- **Shown:** hub desk tiles "Waiting for a picker", "Being picked", "Packed, awaiting rider" and "Handed to rider"
  (web/app.js:500-504); ops "All stores": Orders waiting, Bags waiting (web/ops.js:93-98).
- **Moves:** payments, claims, packing, handovers. `handed_over` and `cancelled` only ever grow, since there is no
  window.

### P11. Hub busy status, coded
- **Formula:** backlog = the hub's jobs in `created` or `picking`. Status is `busy` when backlog >
  `BUSY_BACKLOG_THRESHOLD` (5), otherwise `open` (fulfilment/service.py:86-98; app/config.py:102).
  - It is worked out again only when a job is created, cancelled or packed.
  - A change publishes `store.status_changed` with the backlog.
- **Unit:** open, busy or closed. **Effects:** the delivery reach shrinks to 70% and the ETA quote gains 5 minutes
  (L8).
- **Shown:**
  - the store dashboard's `status`;
  - the hub desk "Store" tile, flagged when not open (web/app.js:500);
  - the ops table and `GET /v1/stores`;
  - the agent app's hub chooser ("Busy right now").

### P12. Stalled orders, coded
- **Formula:** jobs in `picking` whose last sign of life is older than `PICK_STALL_MINUTES` (5)
  (fulfilment/service.py:307-316). Each comes with `minutes_idle` and `units_in_tote` (:319-328).
  - Last sign of life = `coalesce(last_activity_at, picking_at)`: a claim, a scan, an empty-shelf report, or activity
    on another of the same picker's orders.
  - Every `STALL_CHECK_SECONDS` (60) the timed job sends those with an empty tote back to `created` (:331-360). The
    rest come back as `needs_attention`.
- **Unit:** a list; minutes.
- **Shown:**
  - `GET /v1/stores/{id}/attention` (fulfilment/router.py:45-50);
  - `stalled_orders` in the KPI board's needs_action, drawn as the ops "Stalled orders" tile (web/ops.js:53-54);
  - `POST /v1/admin/recover-stalled`.

### P13. Bags waiting too long for a rider, coded
- **Formula:** jobs in `packed` with `packed_at` older than `RIDER_WAIT_MINUTES` (5), longest wait first, each with
  `minutes_waiting` (fulfilment/service.py:363-379).
- **Unit:** a list; minutes. **Threshold:** 5 min (app/config.py:108).
- **Shown:** attention; the ops tile "Bags waiting too long for a rider", which names the longest wait
  (web/ops.js:55-57).
- **Moves:** up with the pooling wait (10 minutes by default) and with no agents (L15).

### P14. Barcode scans by result (`scans_total{result}`), coded (Prometheus)
- **Formula:**
  - `match` +1 for each accepted scan call (pickpack/service.py:177).
  - `mismatch` +1 for a wrong barcode (:152), an expired batch (:156) or more units than the line needs (:169).
  - A call that scans several units counts once.
- **Unit:** count. No pick-accuracy percentage is derived (Z5).
- **Shown:** `/metrics`; Grafana panel 10.

### P15. Short picks: units picked, moved to another bin, or dropped, coded
- **Formula:** each empty-shelf report returns `picked` (units found), `reallocated` (sent to another bin) and
  `dropped` (no spare stock anywhere) (pickpack/service.py:280-349).
  - A drop publishes `order.line_dropped` with the quantity and the refund.
  - When a job is created, units allocation cannot find become a `short` line at once (fulfilment/service.py:45-58).
- **Unit:** units. Not added up anywhere; `events_published_total{type="order.line_dropped"}` counts the drop events.
- **Shown:** the answer to `POST /v1/pick-tasks/{id}/short` (pickpack/router.py:76-81); the picker page; live events.
- **Moves:** inaccurate stock, unrecorded damage or theft, expired batches.

### P16. Substitutions, coded
- **Formula:**
  - The offer: among SKUs of the same category priced no higher than the missing one, with ATP ≥ the quantity, the
    one nearest in price (pickpack/service.py:183-207).
  - Accepting it holds the substitute, rewrites the reservation line and publishes `order.line_substituted` with
    `charge_amount` (:210-277).
- **Unit:** units and events; not added up.
- **Shown:** `substitute_offer` in the short-pick answer; the substitution answer; live events.

### P17. Orders per walk (batch size), coded
- **Formula:** with `BATCH_PICK_BACKLOG` (4) or more orders waiting, a picker claims up to `BATCH_SIZE` (3), each in its
  own tote (A, B, C); otherwise one (pickpack/service.py:64-95, at :87; app/config.py:111-112).
- **Unit:** orders per walk. **Shown:** `GET /v1/pickers/{id}/next-batch` (pickpack/router.py:59-66), with the totes
  and the route.

### P18. Orders packed by the demo hub (staging only), coded
- **Formula:** jobs left in `created` for longer than `DEMO_AUTOPACK_SECONDS` (45) are handled by "demo-picker"
  (app/demo_hub.py:28-75; app/config.py:173-175):
  - it claims the job and scans each line, reporting it short if the scan fails;
  - it packs into the first free crate slot from S-01 to S-24;
  - it returns the order ids packed. The check runs every 10 s.
- **Shown:** only the timed job's log line, which does not reach CloudWatch (docs/HANDOVER.md:447).
- **Moves:** P1 (about 45-55 s; 50 s measured) and P8 (instant scans).

---

## 7. Delivery

### D1. Bags waiting at the hub, coded
- **Formula:** orders in status `packed` that are on no trip. Each one's wait (`minutes_waiting`) runs from its latest
  `packed` order event to now (delivery/service.py:42-51, 386-388). Only customers' orders pool: a desk order has no
  `orders` row.
- **Unit:** count; minutes.
- **Shown:** `waiting` in `GET /v1/stores/{id}/dispatch` (delivery/router.py:85-89; service :371-395). The agent's
  `waiting_at_hub` in `GET /v1/agent` (:214), shown as "{n} bags are waiting at {hub}"
  (mobile/src/app/agent/index.tsx:134-137).
- **Moves:** up with packing; down when trips form. It grows while no agent is free.

### D2. Pool state: queue length and oldest wait (the trip-due rule), coded
- **Formula:** a trip is due when the queue holds at least `POOL_MIN_ORDERS` (4), or the oldest packed order has
  waited `POOL_MAX_WAIT_MINUTES` (10; 0.5 on staging) (delivery/service.py:54-59).
  - A trip then forms only if an on-duty agent is free (:103-119, 122-148).
  - The rule is checked on packing, when an agent comes on duty or comes free, and every `DELIVERY_CHECK_SECONDS`
    (30; 10 on staging) (background.py:50-55, 103-104).
- **Shown:** dispatch's `rule` (:384-385).

### D3. Orders per trip, coded per trip (docs only as an average, Y2)
- **Formula:** if the waiting orders fit `TRIP_MAX_ORDERS` (6), all of them go. Otherwise the longest-waiting order goes
  with the 5 nearest to it in compass bearing from the hub; of two equally near, the longer wait goes
  (delivery/service.py:62-85).
- **Unit:** orders per trip. **Limit:** 6 (app/config.py:160).
- **Shown:**
  - the `orders` list of `trip.formed` (:143-144);
  - the trip view's stops (:195-202) and dispatch;
  - `pooled_with` (C11);
  - the agent's "Collect {n} bags".
- **Moves:** up with the order rate and a longer pool wait; down with more agents, since trips leave sooner.

### D4. Planned trip kilometres, coded
- **Formula:** the shortest round from the hub through the stops and back, over every order of the stops (at most 720
  for 6 stops). Legs are haversine distances, the total is × `ROAD_FACTOR` (1.7), 2 decimals (delivery/service.py:88-100;
  serviceability/service.py:28-34; app/config.py:163).
- **Unit:** km, an estimate. **Measured:** 5.55 km for the one-stop trip of the end-to-end run on 24 November
  (docs/handbook/parts/6-metrics.html:16).
- **Shown:** `Trip.km`; the `trip.formed` payload; the trip view; dispatch; the agent app's "{x} km planned"
  (mobile/src/features/delivery/StopsOnRoad.tsx:47-49). Km per order is docs only (Y3).
- **Moves:** how spread out the stops are; grouping by direction; where the hub is.

### D5. Trip and stop timestamps, raw
- **Formula:**
  - A trip has `created_at` (formed), `left_at` (last bag confirmed) and `done_at` (last stop ended).
  - A stop has `loaded_at` and `ended_at` (delivery/service.py:276, 279, 291, 295; app/models.py:581-583, 598-599).
  - No duration is computed from them (Z7).
- **Shown:** the trip view (delivery/service.py:195-202).

### D6. Stop outcomes per trip, coded per trip
- **Formula:** `trip.done` carries `delivered` (stops delivered) and `failed` (stops failed) (delivery/service.py:300-303).
  A failure records its reason: `nobody_home`, `refused` or `not_found` (:36, 340-351).
- **Unit:** counts per trip. No delivery success rate is computed (Z8).
- **Shown:** the event feed; the agent's "Trip finished" tiles, Delivered n and Not delivered m
  (mobile/src/features/delivery/TripSummary.tsx:19-20, 31-51).

### D7. Door-code tries, coded
- **Formula:** each wrong code adds 1 to `TripStop.code_tries`; tries left = `max(DOOR_CODE_TRIES - code_tries, 0)`,
  with `DOOR_CODE_TRIES` = 5. From 5 wrong codes on, the hand-over is refused with 409 `code_locked`
  (delivery/service.py:192, 325-334; app/config.py:164).
- **Shown:** `tries_left` in the stop view; the 422 `wrong_code` details; the agent app's "n tries left"
  (StopsOnRoad.tsx:98-102).

### D8. Agents on duty, and minutes free, coded
- **Formula:** on-duty agents at the hub, ordered by `free_since`. `free_minutes` = now − `free_since`, null while on a
  trip (delivery/service.py:379-381, 392-394).
- **Shown:** dispatch's `agents`.

### D9. Open trips, coded
- **Formula:** the hub's trips in status `assigned` or `out`, with each stop's status (delivery/service.py:377,
  389-391).
- **Shown:** dispatch.

### D10. Units per stop, coded
- **Formula:** Σ the order's line quantities (delivery/service.py:187).
- **Shown:** the agent's stop view, "{n} units".

**Not coded for delivery:**
- order-to-door time, orders per trip as an average, and km per order with and without pooling (Y1-Y3);
- a time of arrival for an order (Y7);
- delivery success rate (Z8);
- trip duration and agent utilisation (Z7).

---

## 8. Supply: forecast, replenishment, assortment, slotting

### S1. Daily sales per SKU, coded
- **Formula:** Σ −delta of ledger rows with reason `sale`, per SKU and UTC date, over the `days_back` whole days ending
  yesterday (UTC). Days with no sales are left out (forecasting/service.py:23-40).
- **Unit:** units per day. **Feeds:** forecasts, slotting velocity, assortment.
- **Moves:** only packing writes a `sale` row. Holds and paid but unpacked orders do not count; nor does demand turned
  away by a stock-out.

### S2. Forecast daily demand, coded
- **Formula:** `FORECAST_MODEL` (default `weekday_average`) forecasts today as the mean of the same weekday over the last
  4 weeks, skipping days before the SKU's first sale (forecasting/service.py:103-121; app/config.py:91-92). The two
  alternatives are `moving_average` (the last 7 days) and `exp_smoothing` (α 0.3 over 28 days). `run` stores the
  result in `forecasts` (:43-80).
- **Unit:** units per day (2 decimals).
- **Runs only on request:** `POST /v1/forecasting/run` (forecasting/router.py:13-18), from the hub desk's button
  (web/app.js:599). No timed job runs it.
- **Shown:** `GET /v1/forecasts` (forecasting/router.py:20-25).

### S3. Spread of forecast errors (σ, `daily_std`), coded
- **Formula:** the population standard deviation of (actual − forecast) on the scored days of the last
  `FORECAST_TEST_DAYS` (14) (forecasting/service.py:146-172; app/config.py:94).
  - A scored day has at least 7 days of the SKU's sales before it.
  - With fewer than 7 scored days, the standard deviation of daily sales on the known days stands in.
- **Unit:** units per day. **Shown:** `GET /v1/forecasts`; the answer to a run.

### S4. Reorder point and target stock, coded
- **Formula:** when forecast demand d > 0 (forecasting/service.py:72-74; app/config.py:82-84):
  - reorder point = `ceil(d × L + z × σ × √L)`;
  - target = reorder point + `max(1, ceil(d × COVER_DAYS))`;
  - with L = `LEAD_TIME_DAYS` (1), z = `SERVICE_LEVEL_Z` (1.65) and `COVER_DAYS` = 3.
  - With d = 0 the manual settings stay. A manager may set the reorder point (it must stay below the target) or stop
    reordering (replenishment/service.py:145-178).
- **Unit:** units. **Shown:** `reorder_point` and `target_stock` on availability rows (inventory/service.py:93-94);
  the hub desk stock table.

### S5. Forecast error (WAPE), KPI
- **Formula:** a backtest of the model in use over the last `FORECAST_TEST_DAYS` (14) whole UTC days
  (forecasting/service.py:128-129, 154-161, 175-204):
  - for each carried SKU and each scored day, forecast that day from the days before it;
  - WAPE = Σ|actual − forecast| ÷ Σ actual;
  - None when nothing sold on a scored day. Each SKU's WAPE is returned too.
- **Unit:** fraction (4 decimals). **Target:** ≤ 30% (replenishment/service.py:264; dashboard/service.py:126).
- **Code:** replenishment/service.py:365-370 calls `forecasting.backtest`.
- **Shown:** `GET /v1/forecasting/backtest` (forecasting/router.py:27-36; `test_days` from 1 to 90, any model);
  supply-kpis; the KPI board.
- **Moves:**
  - Volatile demand. The generated history has weekends × 1.35 and festivals × 2: scripts/generate_sales.py:44-46.
  - New SKUs, which are not scored for 7 days.
  - Stock-outs: a day the item was out shows as low sales.
  - The UTC day boundary.

### S6. Forecast model comparison, coded
- **Formula:** the WAPE of each of the three models over the same days. `best` = the lowest that is not None; `in_use`
  = `FORECAST_MODEL` (forecasting/service.py:207-214).
- **Shown:** `GET /v1/forecasting/compare` (forecasting/router.py:39-45). The values measured on 22 November are in
  section 14.

### S7. Stock-out rate, KPI
- **Formula:** carried SKUs (rows of `stock_levels`) with ATP ≤ 0, counting the buffer, ÷ carried SKUs, as of now
  (replenishment/service.py:299-305). It also returns `carried` and the `out_of_stock` list.
- **Unit:** fraction. **Target:** ≤ 2% (:259; dashboard/service.py:121).
- **Shown:** `GET /v1/stores/{id}/supply-kpis` (replenishment/router.py:69-74); the KPI board.
- **Moves:** up with sales, holds and write-offs; down with receipts, replenishment and the demo farms. Carrying more
  SKUs that rarely sell pushes it up too.

### S8. Days of cover, KPI ("SKUs with the right days of cover")
- **Formula:** for each carried SKU with forecast daily demand above 0, days = ATP ÷ demand
  (replenishment/service.py:308-332; targets :260-261; app/config.py:99).
  - A SKU is fresh when its shelf life is at most `FRESH_SHELF_LIFE_DAYS` (7). A fresh SKU is within target at 1-2
    days; any other SKU at 3-5 days.
  - Value = within ÷ measured. The KPI is met only when every measured SKU is within.
  - It also returns `under_1_day`, `over_14_days` and the per-SKU rows.
- **Unit:** fraction. **Target:** 100% within (dashboard/service.py:122-123).
- **Shown:** supply-kpis; the KPI board.
- **Moves:**
  - How ATP compares with the forecast.
  - Stale forecasts: no timer runs them (S2).
  - Replenishment refills every SKU to reorder point + 3 days of demand, fresh ones included. That pulls fresh SKUs
    above the 1-2 day band; the group's report lists it as a limit (docs/history/report/member3-supply.tex:321-322).

### S9. Wastage rate, KPI
- **Formula:** value written off ÷ value sold over the last 30 days (replenishment/service.py:335-351). Both use
  Σ(−delta × today's list price): the numerator over ledger rows with reason `expiry` or `damage`, the denominator over
  rows with reason `sale`.
  - Sales are valued at list price, not at the rescue price actually charged.
  - Left out: `not_found`, `theft` and `count` write-offs, kilograms turned away from farms, and trim.
- **Unit:** fraction, with `written_off_value` and `sold_value` in ₹. **Target:** ≤ 1% of sales value (:262).
- **Shown:** supply-kpis; the KPI board.
- **Moves:** up with expiry write-offs (I12) and damage adjustments; down with more sales, and with rescue-price
  sales indirectly.

### S10. Transfers on time, KPI
- **Formula:** transfer orders received in the last 30 days with `received_at - created_at <= LEAD_TIME_DAYS` (1 day),
  ÷ all transfer orders received in that window (replenishment/service.py:354-362). `received_at` is set when that
  transfer order's goods receipt closes (inbound/service.py:287-294).
- **Unit:** fraction. **Target:** ≥ 95% (:263).
- **Shown:** supply-kpis; the KPI board.
- **Moves:** delays in dispatch (by hand: `POST /v1/transfer-orders/{id}/dispatch`) and in receiving. A produce-only
  hub never has a transfer order, because replenishment skips farm produce (replenishment/service.py:101-102). There
  the KPI stays at None.

### S11. Stock position, coded
- **Formula:** on hand − held + in transit (replenishment/service.py:103). The buffer is not subtracted. Replenishment
  triggers when position < reorder point.

### S12. Units in transit, coded
- **Formula:** Σ(`qty_ordered - qty_received`) per SKU over the hub's transfer orders in `created` or `dispatched`
  (replenishment/service.py:62-70). Units leave transit as they are put away (inbound/service.py:238-242).
- **Shown:** the transfer order lines (`order_view`, replenishment/service.py:245-253); the details of a refused
  assortment drop.

### S13. Free space per zone, coded
- **Formula:** per storage zone, Σ bin capacity − Σ units stored − units in transit for SKUs of that zone
  (replenishment/service.py:181-192). It shows only through cut lines (S15).

### S14. Reorder quantity, coded
- **Formula:** the SKUs that qualify are carried, not farm produce, not stopped, and have position < reorder point.
  For each, qty = (target − position), rounded up to whole cases (replenishment/service.py:73-76, 98-107). The lines
  are then fitted into the zone's space (S15).
- **Unit:** units.
- **Runs:**
  - every `REPLENISHMENT_INTERVAL_MINUTES` (15) for every open hub (background.py:43-47, 97-100);
  - or on `POST /v1/replenishment/run` (replenishment/router.py:30-36).
- **Shown:** transfer order lines (`GET /v1/transfer-orders`, router :55-59); the hub desk list "#id: n items, u
  units" (web/app.js:529-540).

### S15. Lines cut to fit (`capped`), coded
- **Formula:** the wanted lines are sorted by urgency: ATP ÷ forecast demand, lowest first (infinite with no
  forecast), then the faster seller, then the name (replenishment/service.py:195-217). Each line goes in whole if the
  zone has room, otherwise cut to the whole cases that fit. Each cut is recorded as `{sku, zone, wanted, ordered}`.
- **Shown:** the run's answer; the `replenishment.capped` event (:109-110); the counts in `transfer_order.created`
  (:118-119).

### S16. Open transfer orders, coded
- **Formula:** the count of transfer orders in `created` or `dispatched` (dashboard/service.py:53-55).
- **Shown:** hub desk tile "Open transfer orders" (web/app.js:508).

### S17. Assortment: SKUs to add, coded
- **Formula:** SKUs this hub does not carry that sold at another hub in the last 30 whole UTC days
  (assortment/service.py:59-84; `SALES_DAYS` = 30 at :20).
  - `daily_demand`: the mean, over the hubs selling it, of units ÷ 30.
  - `stores_selling`.
  - `fits`: true when the SKU's zone has `room_for` > 0.
- **Shown:** `GET /v1/stores/{id}/assortment/recommendations` (assortment/router.py:49-53).

### S18. Assortment: SKUs to drop (dead stock), coded
- **Formula:** carried SKUs with stock on hand now, stock on hand at the start of the 30-day window (read from the
  ledger), and no sales since (assortment/service.py:85-92, 96-101).
- **Shown:** as S17.

### S19. Assortment: room per zone, coded
- **Formula:** per zone, bins − SKUs carried = `room_for` (assortment/service.py:104-112). **Shown:** as S17.

### S20. SKU velocity and the slotting plan, coded
- **Formula:**
  - Velocity = units sold over the last 14 whole days ÷ 14 (slotting/service.py:21-25; `VELOCITY_DAYS` at :18).
  - The plan: in each zone, the fastest seller gets the bin nearest the packing desk (lowest `walk_seq`), the next one
    the next bin, and so on; it lists the moves (:48-93).
  - Applying it returns the batches moved and skipped (:198-237).
- **Unit:** units per day; counts of moves.
- **Shown:** `GET /v1/slotting/plan`, with `units_per_day` (slotting/router.py:28-37); `POST /v1/slotting/apply`
  (:40-55).
- **Moves:** walking distance (X5).

---

## 9. Network and serviceability

### N1. Turned-away lookups (serviceability misses), coded
- **Formula:** each `GET /v1/serviceability` for a point no hub serves now adds a `serviceability_misses` row: its H3
  cell and the time (serviceability/service.py:219-240). The same person looking again counts again, and so does a
  lookup refused only because a hub is busy. Misses are counted per cell over the last `days`, default 30
  (network_planning/service.py:27-28).
- **Unit:** count per H3 cell (resolution 9, about 0.1 km²).
- **Shown:** `misses` in the heatmap (network_planning/router.py:27-30); the network map's red cells and its "Turned
  away" total (web/network.js:72, 89-93).
- **Moves:** up with addresses outside every zone, busy hubs (L8) and closed hubs; down when a hub opens.

### N2. Requests for delivery, and neighbours who asked, coded
- **Formula:** one `service_requests` row per customer and H3 cell, accepted only where no hub serves now (otherwise
  409 `already_served`) (serviceability/service.py:190-216; app/config.py:142). `others_nearby` = distinct other
  customers who asked within `SERVICE_REQUEST_NEARBY_RINGS` (3 rings, about 1 km). The heatmap counts requests per cell
  over `days` (network_planning/service.py:31-33).
- **Shown:** the answer to `POST /v1/service-requests` (serviceability/router.py:28-33); the app's "{n} neighbours have
  asked too" (mobile/src/app/(customer)/location.tsx:223-230); the network map's "Asked for delivery" total and cell
  tooltips (web/network.js:48, 91).

### N3. Paid orders per H3 cell, coded
- **Formula:** holds that carry an H3 cell, with status `confirmed` or `fulfilled`, created in the last `days`
  (default 30), counted per cell (network_planning/service.py:45-50). The hub desk and the phone send the cell with the
  hold (web/app.js:114; mobile/src/api/http.ts:667). Cancelled orders do not count.
- **Shown:** `orders` in the heatmap; the network map's blue cells and its "Paid orders" total (web/network.js:71,
  89-93).

### N4. Unmet demand per cell, coded
- **Formula:** misses + `SERVICE_REQUEST_WEIGHT` (5) × requests, per cell, over `days` (network_planning/service.py:36-42;
  app/config.py:141). It is not shown itself; it drives N5.

### N5. Suggested hub sites, and the demand each gains, coded
- **Formula:** greedy maximum coverage of unmet demand (network_planning/service.py:63-103; app/config.py:216-218).
  - Candidates: the 300 busiest unmet cells that lie in no zone and are not in `NO_GO_CELLS`.
  - Each round picks the candidate whose `NEW_SITE_RADIUS_KM` (3 km) covers the most demand still unmet; ties go to the
    smallest demand-weighted distance. That demand is then removed.
  - Up to k sites (default 3), each with its `demand_gained`.
- **Unit:** weighted count: lookups + 5 × requests.
- **Shown:** `GET /v1/network-planning/suggestions?k=&days=` (network_planning/router.py:33-37). The network map draws
  dashed rings labelled "Site n: +N customers" and a list with "Open a hub here" (web/network.js:73-87).
- **Moves:** N1 and N2; opening a hub, after which its cells lie in a zone and are excluded.

### N6. Share of given demand points covered, coded
- **Formula:** Σ orders at points within the nearest open hub's radius ÷ Σ orders. Also returned: `suggested_site`, the
  order-weighted centre of the uncovered points, with `orders_gained` (network_planning/service.py:106-135).
- **Unit:** fraction (3 decimals). **Shown:** `POST /v1/network-planning/coverage` (router :22-24). It is the older
  planning check, and no page uses it.

### N7. Zone size (cells per hub), coded
- **Formula:** rebuilding zones gives each H3 cell whose centre lies within a hub's radius to the nearest such hub,
  and returns the total number of cells (serviceability/service.py:81-104). Opening a hub returns its own
  `zone_cells` (:171, 176).
- **Unit:** cells. A 3 km zone is about 270 cells (app/config.py:209-210).
- **Shown:** `POST /v1/admin/rebuild-zones` (serviceability/router.py:36-40); the answer to `POST /v1/admin/stores`;
  the network page's message (web/network.js:130-131).

### N8. Hubs per city, coded
- **Formula:** stores per city (serviceability/service.py:257-261).
- **Shown:** `GET /v1/cities` (serviceability/router.py:76-78); the network page's "(n hubs)" (web/network.js:63).

### N9. Network map totals, coded (in the page)
- **Formula:** sums over the heatmap's cells of orders, misses and requests, plus the number of cells with any demand
  (web/network.js:89-93).
- **Shown:** the totals panel on network.html.

---

## 10. Platform and system

### T1. HTTP request duration (`http_request_duration_seconds`), coded (Prometheus histogram)
- **Formula:** one observation per request, with Prometheus's default buckets (app/monitoring.py:60-82, at :77;
  app/metrics.py:7-8). Labels:
  - `method`: an unusual method is labelled "other";
  - `route`: the route template, not the raw path; "other" when no route matched, which includes the 429s the rate
    limiter answers before routing;
  - `status`.
- **Derived:** requests per second; read p99 per route (T2); 429 and 5xx rates (Grafana panels 1, 2, 5, 6, 8).
- **Unit:** seconds.
- **Shown:** `GET /metrics` (monitoring.py:114-128). Anyone can read it unless `METRICS_TOKEN` is set
  (app/config.py:200), and staging does not set it. Grafana runs locally only.
- **Moves:**
  - database load and locks (a statement gives up after 15 s, app/db.py:20, 90);
  - cache hits (L25);
  - concurrency: 10 database connections plus 40 overflow (app/config.py:51-52);
  - cold containers, the likely cause of staging's slow tail (docs/handbook/parts/6-metrics.html:53-54).

### T2. Read latency p99, coded (derived)
- **Formula:** in Prometheus, `histogram_quantile(0.99, ...)` over GET requests by route, in 5-minute windows for the
  alert and 1-minute windows on Grafana panel 6. In the load test, the p99 of client-side timings per endpoint
  (scripts/load_test.py:99-111).
- **Target:** ≤ 100 ms. Set in three places:
  - the alert `SlowReads`, `> 0.1` for 5 minutes (monitoring/alerts.yml:20-25);
  - `READ_TARGET_MS = 100`, with its verdict (scripts/load_test.py:31, 145-148);
  - docs/ARCHITECTURE.md:359.
- **Measured:** 130 ms for the availability read on 23 November: missed (section 14).

### T3. Events published, by type (`events_published_total{type}`), coded
- **Formula:** +1 for each `events.publish`, before the commit (app/events.py:94-99, at :97; app/metrics.py:10). The
  event types and their publishers are in docs/ARCHITECTURE.md:194-211.
- **Shown:** `/metrics`; Grafana panel 9. The events themselves: `GET /v1/events` (dashboard/router.py:36-40) and the
  WebSocket.

### T4. ATP cache lookups, hit or miss (`atp_cache_lookups_total{result}`), coded
- **Formula:** counts whole-hub availability reads only. A hit is a cached list younger than `ATP_CACHE_SECONDS`
  (2 s); anything else is a miss (inventory/service.py:71-76; app/metrics.py:12; app/cache.py:29-50).
  - Hit rate = hit ÷ (hit + miss), as the benchmark works it out (scripts/bench_availability.py:197-217).
- **Shown:** `/metrics`; no Grafana panel.
- **Moves:** stock writes (L25); how often the list is read.

### T5. Event relay lag (`outbox_lag_seconds`), KPI
- **Formula:** now − `ts` of the oldest `event_log` row not yet published, or 0 when none is waiting
  (dashboard/service.py:60-64). The relay sends up to `RELAY_BATCH_SIZE` (100) events every `RELAY_INTERVAL_SECONDS`
  (0.2), and stops at the first sink failure (app/events.py:58-91; app/config.py:117-118).
- **Unit:** s (1 decimal). **Target:** ≤ 30 s, set in three places:
  - the KPI (dashboard/service.py:127, 175);
  - the alert `EventLag`, above 30 for 1 minute (monitoring/alerts.yml:13-18);
  - the hub desk tile, flagged above 30 (web/app.js:509).
- **Shown:** the KPI board; the store dashboard; the hub desk tile; the `/metrics` gauge (monitoring.py:122); Grafana
  panel 4.
- **Moves:** up when the relay loop fails, a sink raises, events arrive faster than about 500 a second, or the database
  is slow.

### T6. Seconds since a hub's last event (`store_seconds_since_last_event{store_id}`), coded
- **Formula:** at scrape time, now − the latest `event_log.ts` for each store (monitoring.py:123-127;
  app/metrics.py:15-16).
- **Threshold:** alert `StoreOffline`, critical, above 900 s (monitoring/alerts.yml:27-31). It ignores opening hours
  (docs/ARCHITECTURE.md:365).
- **Shown:** `/metrics`; Grafana panel 11.

### T7. Per-request log line, coded
- **Formula:** one JSON line per request: method, route, status, ms (1 decimal) and `request_id`
  (monitoring.py:60-82, the log call at :78-79). The id is the caller's `X-Request-ID` when it is at most 64
  characters from `[A-Za-z0-9._-]`; otherwise a new one (:31, 62-63).
- **Shown:** stderr, which on staging goes to the CloudWatch log group `/farm2home/staging/api`
  (docs/HANDOVER.md:293).

### T8. Audit log of staff calls, coded
- **Formula:** one `audit_entries` row per call made with a staff token, refusals included: who (username, role, hub),
  the method, route and path, the status and the request id (monitoring.py:84-100).
- **Shown:** `GET /v1/audit`, admin only (monitoring.py:102-111). Not added up.

### T9. Rate-limit refusals (429), coded
- **Formula:** a token bucket per client address (app/rate_limit.py:24-56; app/config.py:203-204):
  - it refills `RATE_LIMIT_PER_SECOND` (20) tokens a second, up to `RATE_LIMIT_BURST` (40);
  - a call to an open path with less than one token left gets 429 and `Retry-After`;
  - 10,000 clients are remembered.
- **Counted as:** `http_request_duration_seconds{status="429", route="other"}` (app/rate_limit.py:9-13); Grafana
  panel 8.
- **Related limits:**
  - staging's web firewall blocks an address above 3,000 requests in 5 minutes (infra/app.yml:36-39, 311-315);
  - sign-in codes: one a minute and 5 an hour per address, 15 an hour on staging (app/config.py:185-188).

### T10. Results of the timed jobs, coded
- **Outputs** (app/background.py:23-67):
  - holds released (C8);
  - units written off and batches flagged as near expiry (I11, I12);
  - stalled orders released or needing attention (P12);
  - trips formed (D2);
  - hubs where replenishment ordered or cut something (S14, S15);
  - demo lots (F10) and orders packed by the demo hub (P18).
- **Shown:** an INFO line, "name: result", on the logger `darkstore.background` (background.py:20, 70-81). That logger
  has no handler, so the lines are never written; failures are logged as exceptions (docs/HANDOVER.md:447). The
  intervals are in section 13.

### T11. Live-feed delivery, coded
- **Formula:** each WebSocket viewer has a queue of `LIVE_QUEUE_SIZE` (100) events; when it is full, new events are
  skipped (dashboard/service.py:77, 92-97). A ping goes every `LIVE_PING_SECONDS` (20) (dashboard/router.py:60-69;
  app/config.py:120). Delivery is at least once.
- **Measured:** never. The "within a second" in the docs is a description, not a measurement (Y17).

### T12. Health, the smoke test and the test suite, coded (process)
- **Health:** `GET /health` answers `{"status":"ok"}` (app/main.py:86-88). The load balancer checks it every 15 s
  (infra/app.yml:245-249).
- **Smoke test:** `infra/smoke.sh`, pass or fail, 12 steps (docs/journal/2026-11-24-the-app-on-the-servers-orders-and-a-map-key.md:65).
- **Test suite:** pass count on CodeBuild: 800 on 24 November (section 14).

### T13. Staging infrastructure figures (CloudWatch), outside the app's code
- **What exists:** the load balancer's requests, 2xx/4xx/5xx counts and response time; container CPU and memory
  (Container Insights); RDS CPU and connections, with Performance Insights kept 7 days; and four web-firewall metrics,
  farm2home-staging plus -rate, -reputation, -common and -bad-inputs (infra/app.yml:300-352; infra/README.md:104-113).
- **Used:** read by hand once, for the handbook's 24-hour table (docs/handbook/parts/6-metrics.html:34-56). No target.

---

## 11. Experiment and test metrics (scripts)

### X1. Load test (scripts/load_test.py)
- **Mix:** 45% availability reads, 45% serviceability reads, 10% one-unit holds. A hold is then paid when its roll is
  ≥ 0.98 (one hold in five) and released otherwise (:52-69).
- **Defaults:** 8 workers, 60 s, store 1 (:114-121).
- **Output, per endpoint:** requests, per second, 409s (`out_of_stock`), 429s (`limited`), 5xx (`errors`), p50 and p99
  in ms (:99-111). The verdict compares the worst read p99 with `READ_TARGET_MS` (100) (:31, 145-148). Any 429 makes
  the run fail.
- **Measured:** 21 November (SQLite, a laptop) and 23 November (PostgreSQL, the development server). See section 14.

### X2. Checkout race (scripts/load_checkout.py)
- **Setup:** reset the data, then set one SKU (Basmati rice) to exactly `units` (50) with no buffer. `buyers` (200)
  threads each hold 1 unit at the same moment (:51-103).
- **Output:** held (201), refused (409 `insufficient_stock`), other answers, on hand / held / ATP afterwards, audit
  mismatches, and p50/p99 in ms (:106-138).
- **Passes when:** held = min(units, buyers), every other buyer is refused, and the audit is empty.

### X3. ATP cache benchmark (scripts/bench_availability.py)
- **Method:** 2,000 whole-hub availability reads in-process on a throwaway database, with a hold and release every
  13th read. Run once with the cache off and once with it on (2 s).
- **Output:** median ms, p99 ms, hit rate (:197-217, 220-231).

### X4. Walking with and without batch picking (scripts/compare_picking.py)
- **Method:** the same N (30) random paid orders, each 1-3 items of 1-2 units, all waiting at store 1. One picker
  clears the queue twice: once one order per walk (next-task), once 3 per walk while 4 or more wait (next-batch).
- **Distance:** a walk costs 2 × the furthest `walk_seq` among its pending tasks (:29-32).
- **Output:** walks, distance, and saving = 1 − batched ÷ single (:72-99).

### X5. Walking before and after slotting (scripts/compare_slotting.py)
- **Method:** 60 days of generated sales, then N (200) random orders of 1-3 SKUs, each SKU as likely as its share of
  sales.
- **Distance:** a walk is 2 × the furthest `walk_seq` of the bins first-expiry-first picking would use.
- **Output:** the average walk before and after applying the plan, for all orders and for orders of ambient items only;
  saving = 1 − after ÷ before (:155-204).

### X6. Scripted pickers (scripts/simulate_orders.py)
- **Method:** N (100) random paid orders and P (1) pickers working through the real API in-process. Each picker walks
  at `--step` (0.05) s per `walk_seq` step, and scanning takes no time.
- **Output:** fulfilment-metrics, then the stock audit (:59-125).
- **Reporting:** the report never judges the time-based KPIs ("n/a (compressed time)"); it judges the fill rate only
  (:28-38).

### X7. H3 zone lookup against the distance check (test)
- **Method:** 1,000 random points over Bangalore; count the share where `check` disagrees with "nearest hub within
  3 km".
- **Pass:** under 5%, and every disagreement within one cell width of a zone border
  (tests/test_serviceability.py:94-112). No value is recorded in the docs.

### X8. Edge-node outage experiment (test)
- **Link down:** the calls succeed, the events queue up, and three relay passes send nothing. When the link is back,
  everything is delivered once, oldest first.
- **Crash after sending:** every event arrives twice and is kept once (tests/test_edge_node.py; docs/EDGE_NODE.md:125-136).
- The doc reports 7 queued events; the test asserts only 3 or more (tests/test_edge_node.py:53).

---

## 12. Docs only, and gaps

### 12.1 Docs only: named or defined in the docs, not computed in code

| ID | Metric | What the docs say | Source | Nearest coded proxy |
| --- | --- | --- | --- | --- |
| Y1 | Minutes from order to door | To be reported by a "simulated day"; not built; "Not measured" | docs/DESIGN.md:571-583; docs/handbook/parts/6-metrics.html:117-118; docs/HANDOVER.md:471 | Raw order events C10 |
| Y2 | Orders per trip at volume | Same simulated day | same | D3 (per trip), C11 |
| Y3 | Kilometres per order, with and without pooling | Same | same | D4 trip km |
| Y4 | Units wasted in a day | Same | docs/DESIGN.md:576 | S9 (value, not units), I12 |
| Y5 | How often a customer was refused | Same | docs/DESIGN.md:576 | C6 failed holds, N1 misses |
| Y6 | The order rate at which pooling starts to pay | "has not been measured" | docs/DESIGN.md:366-368; docs/handbook/parts/4-decisions.html:84-85 | none |
| Y7 | Time of arrival for an order; the agent's position every 15 s | Designed, not built | docs/DESIGN.md:462-470, 496-497; docs/HANDOVER.md:92-93 | C1 shop ETA. An order's `eta_minutes` is always null (orders/service.py:86) |
| Y8 | Requesters who go on to order | "nothing measures how many requesters go on to order" | docs/DESIGN.md:180-181 | N2 |
| Y9 | A hub's request quantity to farms | Expected sales tomorrow + margin − on the shelf − on the way, turned into kg; not built | docs/DESIGN.md:519-537 | S2 |
| Y10 | Trim loss tracked beside spoilage | Proposed | docs/journal/2026-11-23-fixed-packs.md:41-42 | `trim_g` per lot (F1) |
| Y11 | Intake slot capacity per morning window | "not limited" | docs/journal/2026-11-23-farm-supply.md:64-65 | none |
| Y12 | Hourly forecast | The HLD counts in hours, the prototype in days; not built | docs/history/guide-member-3-supply.md:200-204; docs/history/report/member3-supply.tex:312-313 | S2 (daily) |
| Y13 | Gradient-boosted forecast | Mentioned only | docs/history/guide-member-3-supply.md:202-204 | S6 |
| Y14 | SKU affinity (pairs bought together) | Mentioned only | docs/history/guide-member-3-supply.md:297-298; docs/history/report/member3-supply.tex:327-328 | none |
| Y15 | Truck slots (one delivery window a day) | Mentioned only | docs/history/guide-member-3-supply.md:373 | none |
| Y16 | Weight check at packing | Mentioned only | docs/history/guide-member-2-fulfilment.md:367 | none |
| Y17 | Live-feed latency within a second | Stated as behaviour; no method | docs/history/guide-member-4-platform.md:301; docs/history/report/member4-platform.tex:146-147; docs/DEMO_SCRIPT.md:121-122 | T5 relay lag |
| Y18 | Alert when the cache and the database disagree | "not wired up" | docs/history/guide-member-4-platform.md:355; docs/history/report/member4-platform.tex:226 | I10 audit (a call, not an alert) |
| Y19 | Peak stock reads, about 10,000 a second; reads to writes about 13 to 1 | HLD 3 estimates | docs/history/guide-member-1-inventory.md:335-336 | X3 uses 13:1 as its input |
| Y20 | Relay catch-up of about 500 events a second | Worked out from the settings | docs/EDGE_NODE.md:98-100 | T5 |
| Y21 | Mark a hub closed when it has been silent | Edge-node design; not built | docs/EDGE_NODE.md:55-60, 145 | T6 gauge and alert |
| Y22 | SES bounce and complaint rates | Not tracked | docs/journal/2026-11-23-accounts-and-email-codes.md:82-83 | none |
| Y23 | Cost of a CI run | "has not been measured" | docs/journal/2026-11-23-ci-moves-to-aws.md:86 | none |
| Y24 | AWS spend against budget | Budget alerts at 50%, 80% and 100% (forecast); outside the code | docs/journal/2026-11-23-aws-groundwork.md:21-23 | none |
| Y25 | Newsvendor order quantity | Considered and not taken | docs/DESIGN.md:533-535 | S4 |

### 12.2 Gaps: neither coded nor defined in the docs, though the raw fields exist

These are not catalogue entries: nothing in the system computes them. They are listed because a simulator may want to
show them, and the fields to compute them already exist.

| ID | Measure | Raw fields available |
| --- | --- | --- |
| Z1 | Hold-to-payment conversion; hold expiry rate | `reservations.status` (held, confirmed, fulfilled, released, expired, cancelled), `created_at`, `expires_at` |
| Z2 | Cancellation rate | `orders.status`, `order_events`; `fulfilment_jobs.state` |
| Z3 | Dock-to-stock time | `quality_checks.checked_at`; `stock_ledger.ts` of `receipt` rows; `goods_receipts.created_at`, `closed_at` |
| Z4 | Queue wait from payment to claim, on its own | `fulfilment_jobs.created_at`, `picking_at` (the difference between P1 and P3) |
| Z5 | Pick accuracy % | `scans_total{match,mismatch}` (P14) |
| Z6 | Picker utilisation and idle time | `picking_at`, `packed_at`, `last_activity_at` per picker |
| Z7 | Trip duration, loading time, agent utilisation | `trips.created_at`, `left_at`, `done_at`; `agent_profiles.free_since` |
| Z8 | Delivery success rate | `trip_stops.status`, `failed_reason`; `trip.done` counts |
| Z9 | Shrinkage rate (not found + theft, as a share of sales) | `stock_ledger` reasons |
| Z10 | Share of units sold at the rescue price | `order_lines.unit_price` < `list_price` |
| Z11 | Farms arriving within their drop slot | `listings.drop_from`, `drop_until`; `quality_checks.checked_at` |
| Z12 | Hub produce capacity used, as a percentage | `used_capacity_g` ÷ `capacity_kg` (F6) |
| Z13 | Bin and zone fill, as a percentage | bin capacity against Σ `stock_items.qty` (I15) |
| Z14 | Server error rate as a KPI | the `status` label of T1 |
| Z15 | Uptime / SLO | `/health`, load balancer health checks |

---

## 13. Parameters that move metrics

Defaults are read from the environment in app/config.py unless another file is named. The staging column is filled
only where infra/app.yml:158-188 sets a different value.

### 13.1 Stock and holds

| Parameter | Default | Staging | Set at | Moves |
| --- | --- | --- | --- | --- |
| `RESERVATION_TTL_MINUTES` (how long a hold lasts) | 10 | | :66 | C6-C8, I2 |
| `SWEEP_INTERVAL_SECONDS` (expired holds) | 30 | | :68 | C7, C8 |
| `ATP_CACHE_SECONDS` | 2 | | :72 | T1, T4, X3 |
| Safety buffer per SKU | 0. The seed gives milk at DS-01 a buffer of 2 | | app/models.py:283; app/seed.py:160; `PUT /v1/stores/{id}/stock-settings/{sku}` | I2, S7 |
| `COUNT_AUTO_APPROVE_VALUE` | ₹500 | | :75 | I7-I9 |
| `EXPIRY_INTERVAL_SECONDS` (also runs at start) | 3600 | | :78 | I12, S9 |
| `NEAR_EXPIRY_DAYS` | 2 | | :79 | I11 |
| Bins per hub and their capacity | ambient 12 × 200, chilled 4 × 150, frozen 2 × 100 units | | serviceability/service.py:25, 107-119 | I15, F8, S13 |
| Hub capacity for produce | 5,000 kg | | app/models.py:71 | F5, F6 |

### 13.2 Supply

| Parameter | Default | Staging | Set at | Moves |
| --- | --- | --- | --- | --- |
| `LEAD_TIME_DAYS` | 1 | | :82 | S4, S10 |
| `SERVICE_LEVEL_Z` | 1.65 | | :83 | S4 |
| `COVER_DAYS` | 3 | | :84 | S4, S8 |
| `REPLENISHMENT_INTERVAL_MINUTES` | 15 | 15 | :86; infra/app.yml:179 | S14-S16 |
| Reorder point and target for a SKU first stocked or added | 10, 40 | | app/models.py:284-285 | I5, I6, S11 |
| Case size | 1; the seed sets some (`CASE_SIZES`) | | app/models.py:109; app/seed.py:71, 121 | S14 |
| `FORECAST_MODEL` | `weekday_average` | | :91 | S2, S5 |
| `FORECAST_WINDOW_DAYS` (moving average) | 7 | | :92 | S2 |
| `FORECAST_TEST_DAYS` | 14 | | :94 | S3, S5 |
| Model internals | warm-up 7 days; smoothing α 0.3 over 28 days; weekday average over 4 weeks | | forecasting/service.py:88, 108, 113, 151 | S2, S3, S5 |
| `KPI_WINDOW_DAYS` | 30 | | :97 | P1-P9, I7, S9, S10 |
| `FRESH_SHELF_LIFE_DAYS` | 7 | | :99 | S8 |
| `MIN_REMAINING_SHELF_LIFE` | 0.5 | | :88 | F8; refusing a listing |
| Sales windows | assortment 30 days; slotting 14 days | | assortment/service.py:20; slotting/service.py:18 | S17-S20 |

### 13.3 Picking

| Parameter | Default | Staging | Set at | Moves |
| --- | --- | --- | --- | --- |
| `BUSY_BACKLOG_THRESHOLD` | 5 | | :102 | P11, C1, N1 |
| `PICK_STALL_MINUTES` | 5 | | :105 | P12 |
| `STALL_CHECK_SECONDS` | 60 | | :106 | P12 |
| `RIDER_WAIT_MINUTES` | 5 | | :108 | P6 target, P13 |
| `BATCH_PICK_BACKLOG`, `BATCH_SIZE` | 4, 3 | | :111-112 | P17, P1, P8 |
| `DEMO_AUTOPACK`, after `DEMO_AUTOPACK_SECONDS`, checked every `DEMO_AUTOPACK_CHECK_SECONDS` | off, 45, 10 | on, 45, 10 | :173-175; infra/app.yml:187 | P18, P1, P8 |

### 13.4 Delivery

| Parameter | Default | Staging | Set at | Moves |
| --- | --- | --- | --- | --- |
| `POOL_MIN_ORDERS` | 4 | | :158 | D2, D3, P6, P13 |
| `POOL_MAX_WAIT_MINUTES` | 10 | **0.5** | :159; infra/app.yml:185 | D2, P6, P13 |
| `TRIP_MAX_ORDERS` (1 to 8 allowed) | 6 | | :160-162 | D3, D4 |
| `ROAD_FACTOR` | 1.7 | | :163 | D4 |
| `DOOR_CODE_TRIES` | 5 | | :164 | D7 |
| `DELIVERY_CHECK_SECONDS` | 30 | **10** | :165; infra/app.yml:186 | D2 |
| `AGENT_SELF_SIGNUP` | off | on | :168; infra/app.yml:184 | D8 |

### 13.5 Farm intake

| Parameter | Default | Staging | Set at | Moves |
| --- | --- | --- | --- | --- |
| `HUB_SEARCH_KM`, `HUB_CANDIDATES` | 60, 5 | | :124-125 | F5, F6 |
| `FARM_LOCATION_MAX_ACCURACY_M` | 50 | | :127 | registering a farm |
| `LISTING_MAX_KG`, `LISTING_MAX_DAYS_AHEAD` | 2000, 7 | | :144-145 | listing a lot |
| `INTAKE_START_HOUR`, `INTAKE_HOURS` | 6, 3 (06:00-09:00 India) | | :147-148; farms/service.py:143-149 | drop slots |
| `INTAKE_OVER_TOLERANCE` | 0.1 | | :150 | F1 |
| `DEMO_SUPPLY`, every `DEMO_SUPPLY_INTERVAL_MINUTES`, below `DEMO_SUPPLY_MIN_UNITS` | off, 30, 6 | on, 30, 6 | :180-182; infra/app.yml:183 | F10, S7 |

### 13.6 Customer and network

| Parameter | Default | Staging | Set at | Moves |
| --- | --- | --- | --- | --- |
| `RESCUE_WITHIN_DAYS`, `RESCUE_DISCOUNT` | 1, 0.3 | | :130-131 | C3, C4 |
| `H3_RESOLUTION` | 9 | | :211 | C2, N1-N7 |
| `BUSY_RADIUS_FACTOR` | 0.7 | | :213 | C2, N1 |
| Hub radius | 3.0 km for the seeded hubs and Bhilai's; 2.0 km for a new Bangalore hub | | app/seed.py:30-33, 134; app/models.py:67 | C2, N7 |
| `HUB_MIN_GAP_KM` | 0.5 | | :137 | opening a hub |
| `SERVICE_REQUEST_WEIGHT`, `SERVICE_REQUEST_NEARBY_RINGS` | 5, 3 | | :141-142 | N2, N4, N5 |
| Site suggestion: `NEW_SITE_RADIUS_KM`, `NO_GO_CELLS`, k, days, candidates | 3.0, none, 3, 30, 300 | | :216-218; network_planning/router.py:29, 35; network_planning/service.py:20 | N5 |
| `PACK_MINUTES`, `MINUTES_PER_KM`, `BUSY_PENALTY_MINUTES` (fixed in code) | 2, 3, 5 | | :221-223 | C1 |

### 13.7 Platform

| Parameter | Default | Staging | Set at | Moves |
| --- | --- | --- | --- | --- |
| `RELAY_INTERVAL_SECONDS`, `RELAY_BATCH_SIZE` | 0.2, 100 | | :117-118 | T5 |
| `LIVE_PING_SECONDS`; the live queue size | 20; 100 | | :120; dashboard/service.py:77 | T11 |
| `RATE_LIMIT_PER_SECOND`, `RATE_LIMIT_BURST` | 20, 40 | | :203-204 | T9 |
| `METRICS_TOKEN` | empty, so `/metrics` is open | not set | :200 | T1-T6 |
| Database pool; lock wait | 10 + 40 overflow; 15 s | | :51-52; app/db.py:20 | T1 |
| Sign-in codes: life, tries, resend wait, per hour | 10 min, 5, 60 s, 5 | 15 per hour | :185-188; infra/app.yml:188 | T9 |
| Token lives | staff 30 min; app user 60 min; refresh 30 days | | :57, 190-191 | |
| Hours on the paid-orders chart | 12 | | dashboard/service.py:130 | C9 |
| Prometheus scrape and evaluation | 5 s, 15 s (local only) | | monitoring/prometheus.yml:3-5 | T1-T6 |
| Alert thresholds | failed holds > 20% for 5 min; relay lag > 30 s for 1 min; read p99 > 0.1 s for 5 min; silence > 900 s | | monitoring/alerts.yml:6-31 | C6, T5, T2, T6 |
| Staging container | 1 copy, 0.5 vCPU, 1 GB; firewall at 3,000 requests per 5 min per address | | infra/app.yml:24-39 | T1, T9 |

### 13.8 Demand inputs used by the demo history

The demo history comes from scripts/generate_sales.py:38-48:
- base demand per category per day: milk, curd, eggs and paneer 20; bakery 12; rice, flour, sugar and oil 4; frozen 2;
  everything else 3;
- Saturdays and Sundays × 1.35; two festival days, 14 and 42 days back, × 2.0;
- shop hours 07:00-23:59 in India, with 19:00-20:59 four times as busy;
- Poisson draws, 60 days, seed 42.

Turned-away lookups come from scripts/generate_demand.py, which draws clusters of lookups around chosen centres:
- Bangalore: 60, 40, 50 and 15 lookups;
- Bhilai: a cluster inside BH-01's zone, and Risali and Kumhari outside every zone.

Demo farm lots (app/demo_supply.py:50-64): each item has kg brought, kg turned away, a grade and an age in days. For
example, tomato is 12 kg, 0.5 kg turned away, grade A, picked the same day; spinach is 4 kg, 0.1 kg, grade A, a day
old. A demo farm asks 55% of the shop price per kg.

---

## 14. Every measured value in the docs, by date

Values are quoted as written. The sources were all read. Doc paths are relative to the repository root; journal files
are under docs/journal/.

### 14.1 19 November 2026: the group report, member 2

The section is not dated; its wrapper is (docs/history/report/member2-standalone.tex:18). Source:
docs/history/report/member2-fulfilment.tex.

| Value | What | Method | Lines |
| --- | --- | --- | --- |
| 30 walks and 622 bin-steps one order at a time; 12 walks and 322 steps in batches of up to 3; **48% less** (46-49% on other seeds) | Walking at peak | compare_picking.py, 30 random paid orders; a walk costs twice the furthest bin it visits | 146-148 |
| Walks 100 / 34 / 34 | Timing run: one order per walk with 1 picker / batches with 1 picker / batches with 3 pickers | simulate_orders.py: 100 orders, 0.05 s per step, seed 7, compressed time | 150-170 |
| Time to clear the queue 113 / 55 / 19 s | same | same | 163 |
| Order to packed p90 103.3 / 49.6 / 17.0 s (target ≤ 120 s, "not a pass" under compressed time) | same | same | 164, 171-172 |
| Order to packed p50 58.1 / 28.6 / 9.9 s | same | same | 165 |
| Claim to packed p90 1.8 / 1.9 / 1.9 s | same | same | 166 |
| Fill rate 100% / 100% / 100% (target ≥ 99%; "only because no shelf is ever empty") | same | same | 167, 184 |
| Items per picker-hour 8,905 / 18,149 / 18,278 (target ≥ 100; "describes the code, not people") | same | same | 168, 180-181 |
| Stock audit clean after every run | same | same | 151-152 |

### 14.2 21 November 2026: the group reports, members 1 and 4

Member 1 measured on branch m1/postgres-audit-load-test (on top of 7c95078), on one laptop
(docs/history/report/member1-inventory.tex:5). Member 4 measured on main at b39692e, with SQLite on one laptop
(docs/history/report/member4-platform.tex:4).

| Value | What | Method | Source |
| --- | --- | --- | --- |
| 313 tests pass on SQLite and on PostgreSQL 16 | Test suite | | member1-inventory.tex:89-90 |
| SQLite (WAL): 50 held, 150 refused, 0 errors, 0 audit mismatches; p50 883 ms, p99 1,998 ms | Checkout race | 200 buyers for 50 units, five runs: the counts were the same every time, the times are the median of the five; app and database on one laptop | member1-inventory.tex:124-136 |
| PostgreSQL 16: 50, 150, 0, 0; p50 1,337 ms, p99 1,478 ms | same | same | same |
| SQLite, cache off: median 7.64 ms, p99 10.45 ms, hit rate 0% | Cache benchmark | 2,000 whole-store reads in process, a hold every 13th read | member1-inventory.tex:173-182 |
| SQLite, cache on (2 s): 3.93 ms, 8.78 ms, 92% | same | same | same |
| PostgreSQL, cache off: 12.26 ms, 15.85 ms, 0% | same | same | same |
| PostgreSQL, cache on: 3.85 ms, 13.74 ms, 92% | same | same | same |
| 27 units in the totals but 28 in the bins after 100 orders, caught by the audit | A lost update, before its fix (run date not stated) | two packers taking from one bin | member1-inventory.tex:149-154 |
| Requests waited 30 to 60 s and many failed; nothing oversold | A stall under 200 buyers, before its fix (date not stated) | 15 database connections for 40 threads | member1-inventory.tex:155-158 |
| 291 tests | Test suite | | member4-platform.tex:192 |
| Availability: 8,494 calls, 141.6/s, p50 18.2 ms, **p99 89.9 ms** (met the 100 ms target) | Load test | 8 clients, 60 s, rate limit off | member4-platform.tex:234-256 |
| Serviceability: 8,640 calls, 144.0/s, 10.7 ms, 26.1 ms | same | same | same |
| Hold: 1,918 calls, 32.0/s, 22.0 ms, 142.9 ms | same | same | same |
| Payment: 313 calls, 5.2/s, 36.5 ms, 121.7 ms | same | same | same |
| Release: 1,416 calls, 23.6/s, 18.1 ms, 142.8 ms | same | same | same |
| No 5xx; 189 holds refused for lack of stock | same | same | member4-platform.tex:236-237, 253-254 |
| Outbox lag stayed at 0.2 s, one relay pass | same | same | member4-platform.tex:237 |
| The cache served 51% of availability reads | same | about one stock write to every two reads | member4-platform.tex:258-262 |
| next-task p99 250-500 ms | "an earlier load test" (date not stated) | SQLite lets one writer in at a time | member4-platform.tex:263-265 |
| 63 operations on 61 paths; 17 event types | API size | counted from the code | member4-platform.tex:101, 141 |
| 7 events queued; all 7 arrived in order, once each. After a crash the batch arrived twice and each event was kept once | Edge-node outage | tests/test_edge_node.py | member4-platform.tex:283-286 |

### 14.3 22 November 2026: the group report, member 3

Measured on main at 8c83ed9, on throwaway SQLite databases, with generated sales (seed 42). Source:
docs/history/report/member3-supply.tex, header at :7-8.

| Value | What | Lines |
| --- | --- | --- |
| Milk forecast 32.25 a day: the mean of the last four Sundays, one of them a festival day | Weekday-average forecast | 146-148 |
| σ 6.5; reorder point 43; target 140 | Reorder settings | 148-149 |
| 140 − 30 = 110, rounded up to 10 cases of 12: 120 | Order quantity | 149-150 |
| Bread "4 left: 9 cases of 10"; the chilled lines needed 362 of the 510 free chilled units; nothing was cut | The same transfer order | 150-151 |
| A second run straight after ordered nothing | Stock in transit counted | 151-152 |
| WAPE, moving average: 34.4% (store 1, 14 d), 36.1% (store 2, 14 d), 30.7% (store 1, 28 d), 32.4% (store 2, 28 d) | `GET /v1/forecasting/compare` | 196-207 |
| WAPE, weekday average: 29.3%, 29.2%, 28.9%, 27.8% | same | same |
| WAPE, exponential smoothing: 35.9%, 39.2%, 32.4%, 34.3% | same | same |
| Ten other seeds, 40 cases: weekday 26.0-32.3%, moving average 30.5-39.1%, smoothing 32.1-41.1%. The weekday average was within 30% in 28 of the 40 | same | 211-214 |
| 200 orders (seed 7): all orders 24.6 → 24.3 bin-steps, 1%; ambient only (49 orders) 11.2 → 9.6, 15% | Slotting; 13 batches moved, none skipped | 236-249 |
| 5,000 orders: all 24.1 → 23.9, 1%; ambient only (1,317 orders) 10.6 → 9.9, 6% | same | same |
| Order seeds 1-10: all orders −1% to 2%; ambient −9% to 15% | same | 253-255 |
| Milk, curd and paneer sell 22-24 a day each, 47% of units; 3,683 of 5,000 orders include a chilled or frozen item | Sales and order mix | 258-260 |
| Eggs 24.9 a day, bread 14.8; the other ambient items 3-5 a day | Velocities | 261-264 |

### 14.4 23 November 2026

| Value | What | Method | Source |
| --- | --- | --- | --- |
| 610 tests passed in 4 min 28 s (default durability); 2 min 9 s with `fsync`, `synchronous_commit` and `full_page_writes` off; under 3 min on GitHub's CI | Test suite | dev server, PostgreSQL 16 with PostGIS 3.4, 4 vCPU | 2026-11-23-postgresql-postgis-only.md:64-69, 85-88 |
| 32 account tests; 30 farm-supply tests; 23 new hub tests | Test counts | | 2026-11-23-accounts-and-email-codes.md:57-59; 2026-11-23-farm-supply.md:53-57; 2026-11-23-bhilai-hubs-intake-and-a-real-phone.md:81 |
| 679 passed in 3 min 59 s; the whole run 5 min 20 s | First test run on AWS | CodeBuild | 2026-11-23-ci-moves-to-aws.md:45-48 |
| 679 passed in 3 min 40 s; **9 minutes** from commit to running, smoke test passed | Deploy through the test gate | | 2026-11-23-ci-moves-to-aws.md:67-69; docs/handbook/parts/6-metrics.html:83 |
| 5 s | Asking again for a commit already tested | | 2026-11-23-ci-moves-to-aws.md:64 |
| 3 s | GitHub Actions runs failing (account locked) | | 2026-11-23-ci-moves-to-aws.md:7-12 |
| TLS 1.3 and HTTP/2; TLS 1.1 refused; 301 redirect; built-in password 401; no token 401; a script tag and a missing user agent 403 each; WebSocket 101; 40 calls at once all succeeded | Staging smoke test | from outside the network | 2026-11-23-staging-on-aws.md:79-87 |
| 74 s; 80 of 80 parallel calls succeeded afterwards | Forced change of the RDS master password | | 2026-11-23-staging-on-aws.md:91-92; 6-metrics.html:85 |
| RDS 20:20:34 to 20:21:08 UTC. The probe saw 2 failed calls (20:20:35, 20:20:44) and success again from 20:20:49: "2 failed calls in 14 s". 2 connection errors in the log; the container was not restarted | Forced database failover | probe about once a second | 2026-11-23-staging-on-aws.md:93-97; 6-metrics.html:84 |
| SES recorded one send | Sign-in code to the SES mailbox simulator | staging | 2026-11-23-accounts-and-email-codes.md:60-62 |
| Per day, USD: database with standby 4.01 (0.167/h); 50 GB storage 0.44; NAT 1.34; load balancer 0.57; container 0.62; three IPv4 addresses 0.36; firewall 0.30; three secrets 0.04. Staging about 7.70. Dev server 5.21 (0.2121/h). About 13 a day in all; the database is about half of staging | Price list | AWS Price List API, Mumbai, on demand | 2026-11-23-staging-on-aws.md:113-131; infra/README.md:233-251 (database and storage together as 4.45); docs/HANDOVER.md:271, 297 |
| "about 0.20 USD an hour" (dev server); 0.50 USD a month (hosted zone) | Prices with no source given | | 2026-11-23-aws-groundwork.md:44-45 |
| "What can this hub deliver now?" (the `/availability` read): 83/s, p50 24 ms, **p99 130 ms**: target 100 ms, **missed** | Load test | dev server (4 vCPU, 16 GB) running the app, PostgreSQL and the load generator; 8 clients, 60 s; load_test.py | 6-metrics.html:64-76; docs/DEMO_SCRIPT.md:263-266 |
| Which hub serves this address: 85/s, 24 ms, 56 ms | same | same | same |
| Hold: 18.5/s, 45 ms, 73 ms; 78 of 1,110 refused for lack of stock | same | same | same |
| Pay: 2.9/s, 80 ms, 140 ms | same | same | same |
| Release: 14.3/s, 44 ms, 77 ms | same | same | same |
| About 200 calls a second; no server error | same | same | 6-metrics.html:76 |
| 48% less walking (30 walks, 622 steps → 12 walks, 322 steps) | Batch picking | throwaway copy of the demo hub | 6-metrics.html:91 |
| 1% overall; 8% for orders of ambient items only | Slotting | 200 random orders, 14 days of sales | 6-metrics.html:92 |
| Median 10.8 → 2.7 ms; p99 15.3 → 13.3 ms; 92% hits | Cache | 2,000 reads in process, a hold every 13 reads | 6-metrics.html:93 |
| 100 of 100 packed; fill rate 100%; stock audit clean | A rush | 3 scripted pickers, batch picking, 0.05 s per bin-step | 6-metrics.html:94 |
| 20.4 kg arrived, 0.3 kg turned away, 20 packs of 1 kg, 0.1 kg trim | An onion lot | scripted | 6-metrics.html:123-124 |
| Risali 3.4 km from BH-01 Civic Centre; Raipur 30 km east of Bhilai's centre | Distances | "from the tests" | 2026-11-23-bhilai-hubs-intake-and-a-real-phone.md:30-31, 37 |
| 228 cells; a Risali address refused before was then served from 0.7 km | "BH-04 Risali" opened from the map | dev server | 2026-11-23-bhilai-hubs-intake-and-a-real-phone.md:84-86 |
| 34 tables in `tiger`; 26 in `public` | A fresh PostGIS container | | 2026-11-23-ci-tiger-search-path.md:37, 57 |
| 5 runs; 7 clips, 33 screenshots, a 3 min 29 s video | Demo recording | dev server | 2026-11-23-recording-the-demo.md:70 (docs/handbook/README.md:7 gives 3 min 31 s) |

### 14.5 Staging over 24 hours, 23 November 05:24 UTC to 24 November 05:24 UTC

Read from CloudWatch (docs/handbook/parts/6-metrics.html:34-56). "A demo's light traffic, not a load test."

| Value |
| --- |
| 428 requests through the load balancer |
| 364 successful (2xx); 56 refused (4xx); no server errors (5xx). The doc notes that 8 requests are unaccounted for |
| Response time at the load balancer: median 7.5 ms; p90 270 ms; p99 706 ms |
| One container: CPU average 1.8%, peak 33%; memory average 12.5%, peak 14% |
| Database (PostgreSQL 16.15, db.t4g.medium, two zones): CPU average 5%, peak 9%; connections average 6, peak 17 |

### 14.6 24 November 2026

| Value | What | Method | Source |
| --- | --- | --- | --- |
| **800 tests** passed in about 5 min | Test suite | CodeBuild | 6-metrics.html:14; docs/HANDOVER.md:65, 100 |
| 9 recorded passes, none failed | End-to-end run | Playwright on the dev server, empty database | 6-metrics.html:15 |
| 6 states, placed to delivered; 1 trip, 1 stop, **planned at 5.55 km** (the agent sees "5.6 km planned") | The run's order | read from the run's database | 6-metrics.html:16; 5-pictures.html:88, 103 |
| About a minute from placed to delivered | same | a script played picker and agent | 5-pictures.html:16 |
| 40 kg of tomatoes at ₹18 a kg; nearest hub with room 14.6 km away (BH-01); slot 06:00-09:00; 39.5 kg arrived; 1.5 kg turned away; grade A; 38 kg accepted = 76 packs of 500 g; trim 0 kg; batch L1; use by 29 Nov (harvest 24 Nov + 5 days); bin C-01-01 | The run's lot | | 2-flow.html:9-15; 5-pictures.html:35-36, 50, 55 |
| 2 packs, ₹48; crate slot S-01; door code 5791; trip done, 1 delivered and 0 failed | The run's order | | 2-flow.html:21-23; 5-pictures.html:10-15, 88-89, 104-105 |
| About 18 m | The phone's GPS accuracy at farm registration | | 5-pictures.html:34 |
| **50 s** from payment to packed | An order with nobody at the hub | one test order on staging; auto-pack after 45 s, checked every 10 s | 6-metrics.html:17; 2026-11-24-an-app-on-the-phone-and-a-demo-by-one-person.md:66-67 |
| 71 lots across 6 hubs; asked again, none; audit consistent | The demo farms' first delivery | the end-to-end run's database | 6-metrics.html:18 |
| 36.8 MB; built in 11 min 24 s | Android APK | first build on the dev server, including the SDK download | 6-metrics.html:19; 8-try.html:11 (the journal says "eleven minutes": 2026-11-24-an-app-on-the-phone-and-a-demo-by-one-person.md:18) |
| 0.66 km | IIT Bhilai to its hub (BH-04), to the centre of the customer's cell | asked of staging | 6-metrics.html:20; 4-decisions.html:159 |
| Passes | Smoke test from outside | after the deploy | 6-metrics.html:21 |
| Spinach ₹15, not ₹22 (tag "32%"); milk ₹20, not ₹28; "Only 1 left" on ice cream | The Bangalore shop (DS-01) | screenshot; prices set by the 30% rule | 5-pictures.html:25-26 |
| Supela and Risali found within about 1 km; Patan found as a locality; "Street 12, Sector 6" came back as a crossing in Sector 4; the Civic Centre point is a named building 8 m away; "Nehru Nag" gave Bhilai's Nehru Nagar as the 4th of 4 suggestions | Amazon Location, place search | the AWS CLI with the project's login | docs/DESIGN.md:76-82; 6-metrics.html:27-28 |
| Hub to Supela 2.6 km, 6.6 min by car; a farm 14.6 km away to the hub 19.5 km, 32 min by scooter; 25 of 25 cells of a 5 × 5 matrix answered; best order of 4 stops and back 21.9 km, 47 min | Amazon Location, routes | same | docs/DESIGN.md:83-86; 6-metrics.html:30-31 |
| Road 1.6 to 1.9 times the straight line over five points; hub to Nehru Nagar 3.1 km straight, 5.8 km by road | Why trips use 1.7 | same | docs/DESIGN.md:92-94; 6-metrics.html:29 |
| Tiles 200 with the key; 403 without it or with a wrong one; place search and static map 403 with the key | Map-tiles key | | docs/DESIGN.md:120-124; 2026-11-24-the-app-on-the-servers-orders-and-a-map-key.md:66-68 |
| 736 tests passed before the deploy of 95644a5; the shop lists 16 items, 1 at the rescue price; order endpoints 401 without login; 12-step smoke test passes | Deploy check | AWS; dev server | 2026-11-24-the-app-on-the-servers-orders-and-a-map-key.md:63-65 |
| 24 order tests and 10 shop tests; 8 bill tests | Test counts | | 2026-11-24-orders-on-the-server.md:83-91; 2026-11-24-the-app-on-the-servers-orders-and-a-map-key.md:70-71 |
| 13 tests failed | After migration 0007 was edited once it had run | dev server's test database | 2026-11-24-orders-on-the-server.md:75-79; CONTRIBUTING.md:117-119 |
| 77 passed (the run fell at 01:43 IST) | New and changed tests | dev server | 2026-11-24-stocked-shops-iit-bhilai-and-asking-for-delivery.md:52-54, 61-63 |
| 25 delivery tests; whole suite 793 | Test counts | dev server and AWS | 2026-11-24-an-order-reaches-a-door.md:65-66 |
| 7 demo-hub tests; whole suite 800 on AWS | Test counts | | 2026-11-24-an-app-on-the-phone-and-a-demo-by-one-person.md:64-65 |
| 8 checks passed, 3 browsers at once | Staff sign-in box | dev server | 2026-11-24-a-sign-in-box-and-a-repository-to-hand-over.md:35-38 |
| About 40 refused logins from 12:11 IST | Staging request log | | 2026-11-24-a-sign-in-box-and-a-repository-to-hand-over.md:26-29 |
| A batch dated the 23rd on sale, at the rescue price, at 01:00 IST on the 24th | The UTC clock fault | staging | 2026-11-24-stocked-shops-iit-bhilai-and-asking-for-delivery.md:51-52 |
| 21.2444 N, 81.3176 E; 4 km from the Nehru Nagar hub | The IIT Bhilai campus | Amazon Location search | 2026-11-24-stocked-shops-iit-bhilai-and-asking-for-delivery.md:37-40; docs/DESIGN.md:614-618 |
| About 2.6 GB | Java 17, Android SDK and NDK | | 2026-11-24-an-app-on-the-phone-and-a-demo-by-one-person.md:29-30 |

### 14.7 Not dated in the doc

| Value | What | Source |
| --- | --- | --- |
| 130 ms availability p99 on "a four-CPU server" | The 23 November load test | docs/DEMO_SCRIPT.md:263-266 |
| "48% less walking over 30 orders" | Batch picking | docs/DEMO_SCRIPT.md:194-195 |
| Twenty buyers race for the last unit; one wins | A test | docs/DEMO_SCRIPT.md:112; README.md:51-52; docs/handbook/parts/4-decisions.html:19 |
| 3 of 3 calls succeed; 7 events queue; 3 relay passes send nothing; all 7 arrive once, in order. After a crash each event arrives twice and is kept once | Edge-node outage experiment | docs/EDGE_NODE.md:130-133 |
| Tests about 5 min; staging deploy about 15 min; end-to-end recording about 10 min (9 passes); APK about 11 min the first time; RDS about 20 min to create | Durations | infra/README.md:36-37, 62, 189-190, 215 |
| A Grafana screenshot from a load test of the SQLite build on 18 November; the text gives no figures | Monitoring | docs/ARCHITECTURE.md:368-372 |

---

## 15. Discrepancies and surprises

1. **The 130 ms miss was not the shop's read.** The handbook calls it "the shop's read ('what can this hub deliver
   now?')" (6-metrics.html:6, 70). The load test calls `GET /v1/stores/{id}/availability` (scripts/load_test.py:55),
   and DEMO_SCRIPT.md:263-266 says "availability". The shop endpoint (`/shop`, which adds batch joins) came on
   24 November and has never been load-tested (6-metrics.html:76-77). The 21 November SQLite run on a laptop met the
   target (p99 89.9 ms); 23 November, on PostgreSQL, missed it.
2. **No delivery KPI is computed.** The design judges itself on order-to-door minutes, orders per trip and km per
   order with and without pooling (docs/DESIGN.md:575-576). All three are docs only. The KPI nearest delivery is
   packed-to-handover p90, with a 300 s target (`RIDER_WAIT_MINUTES`). The default pooling wait is 600 s, so a lone
   order is late by design: it misses that target and appears in "Bags waiting too long" after 5 min
   (dashboard/service.py:117-119; app/config.py:108, 159). Staging's 30 s wait hides this.
3. **`handed_at` means two different moments.** It is the made-up rider collecting at the desk (riders.py:124), or a
   delivery agent confirming a bag into a trip (riders.py:73). Packed-to-handover mixes both. Every packed job is
   still given a made-up rider (riders.py:23-30).
4. **Forecasts run only when someone presses the button.** No timed job calls `forecasting.run`. So days of cover
   (S8), reorder points (S4) and replenishment urgency (S15) use whatever forecast was last stored. WAPE (S5) is
   worked out live from the ledger.
5. **The supply KPIs barely apply to produce hubs.** Replenishment skips farm produce
   (replenishment/service.py:101-102), so a Bhilai hub never has a transfer order and "Transfers on time" stays at No
   data. Wastage counts only `expiry` and `damage`, at list price. It leaves out `not_found` and theft write-offs,
   farm rejections, and trim (replenishment/service.py:345-351).
6. **Three different "low stock" tests.**
   - The dashboard's "below reorder point" and `stock.low` use on hand − held (dashboard/service.py:37;
     replenishment/service.py:43).
   - The hub desk's stock table highlights `atp < reorder_point`, so it counts the buffer (web/app.js:520).
   - "Out of stock" and the stock-out rate use ATP ≤ 0, buffer included.
   - `stock.low` fires for produce, which nothing reorders.
7. **Store dashboard counts are all-time** (dashboard/service.py:21-26), while its average pack time uses the 30-day
   window.
8. **Fill rate forgives substitutes.** A substitution rewrites the reservation line, so the substitute's units count
   as both ordered and picked. Units dropped when the job is created still count as ordered (fulfilment/service.py:286-291;
   inventory/service.py:357-364).
9. **Picker productivity cannot be compared with a person's.** Idle time between orders is not counted, the demo hub
   counts as a picker on staging, and the simulation gave 8,905 to 18,278 items an hour
   (docs/history/report/member2-fulfilment.tex:168).
10. **The ETA quote leaves out most of the wait.** It is 2 + 3 × km (+5 when busy), fixed in code: no picking queue,
    no pooling wait, no roads. An order's `eta_minutes` is always null. The app still shows "Expected by", from the
    shop's estimate, until its first refresh (mobile/src/api/http.ts:685-687).
11. **Misses are inflated.** Every repeated lookup adds another miss, and so does a lookup refused only because a hub
    is busy (serviceability/service.py:186, 234-240). Planning demand therefore rises during rushes.
12. **`goods.received` reports every farm-lot line as a discrepancy.** A farm lot has no transfer order, so "ordered"
    is 0 (inbound/service.py:300-302).
13. **The monitoring exists but is not watched.** Nothing on AWS scrapes `/metrics`, it is open on staging, and the
    timed jobs' results are never written to the log (docs/ARCHITECTURE.md:362-366; docs/HANDOVER.md:447, 452).
    Counters go up before the commit, so rolled-back work is counted (docs/ARCHITECTURE.md:336-337).
14. **The handbook lists 8 KPIs; the code shows 11** (6-metrics.html:101-112 against dashboard/service.py:113-128).
15. **Sales statistics use the UTC day** (05:30 to 05:30 in India) (docs/HANDOVER.md:453).
16. **Bangalore's seeded hubs serve 3 km, not 2.** Both were seeded with `radius_km=3.0` (app/seed.py:134). The
    handbook says a Bangalore hub serves 2 km (docs/handbook/parts/2-flow.html:43); that applies only to a new hub
    opened there.
17. **Small mismatches in the docs.**
    - The dev server's 0.2121 USD an hour × 24 is 5.09, not the 5.21 a day written (infra/README.md:247).
    - The demo video is 3 min 29 s in the journal and 3 min 31 s in the handbook README.
    - The edge-node test asserts 3 or more queued events, while the doc reports 7 (tests/test_edge_node.py:53).
    - The agent screen says a trip leaves after "ten minutes", where staging uses half a minute
      (mobile/src/app/agent/index.tsx:216-218).
18. **No measurement covers the system as rebuilt.** There is no load test of orders, the shop or delivery, and no
    trip with several stops end to end. Every picking and riding speed is scripted (6-metrics.html:116-125).

