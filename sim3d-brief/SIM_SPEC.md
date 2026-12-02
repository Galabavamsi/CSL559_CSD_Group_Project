# Farm2Home 3D warehouse simulator: specification

What the simulator must model and show. It goes with `FABLE_PROMPT.md`, which says how to build it.

Collected on 1 December 2026 from the team repository at `main` `0a3211a`, the HLD
(`handout/JustInTimeFarm2Home_HLD_Micro_Warehousing_261124_115823.pdf`, 21 pages) and the handbook
(`docs/handbook/`). The detailed notes, with every value cited as `file:line`, are in `research/`:

| File | What it holds |
| --- | --- |
| `research/workflows_and_actors.md` | Actors, every flow step by step, state machines, timed jobs, events, failure branches |
| `research/metrics_catalogue.md` | Every metric and KPI with its formula, target and code |
| `research/parameters_geography_code.md` | Every setting, the algorithms, seed data, coordinates, reusable code, API endpoints |
| `research/hld_and_handbook.md` | The HLD's targets, sizing, flows A–E, failure modes; the handbook's measured numbers |

**Labels used below.**
- **[code]** means the rule is in the repository; **[HLD p.N]** means it comes from the design document.
- **[design, not built]** is in `docs/DESIGN.md` but not in the code.
- **[ASSUMPTION]** is a value the simulator must choose. It goes into the parameters file and gets a slider.

Where the code and the documents differ, follow the code, and show the HLD's target beside the build's.

---

## 1. The system in one page

**What it is.** JustInTimeFarm2Home moves produce **from farms, through a small local hub (a micro-warehouse), to
homes, in pooled deliveries**. Farmers list lots; each lot goes to the nearest hub that has room and the right cold
zone. At the dock, kilograms become packs. Customers hold a cart for 10 minutes and pay. Pickers walk the shelves in
order and pack the bag. When 4 bags wait, or the oldest has waited 10 minutes, an agent takes up to 6 of them on one
trip and hands each over against a four-digit door code.

The older dark-store prototype in the same code adds **packaged groceries**, reordered from a **mother hub**
(warehouse) by transfer orders and trucks. Both supply chains share the same hub, shelves, pickers and agents.

**Spoilage is the north-star metric** (HLD p.18): micro-warehousing exists to cut it.

**Where the simulator runs it.** Durg, Bhilai and Raipur (section 7).
- The code already has four hubs: BH-01 Civic Centre, BH-02 Nehru Nagar, BH-03 Durg and BH-04 IIT Bhilai.
- Raipur is new. The code knows only the cities Bhilai and Bangalore, and refuses a hub in Raipur as
  `outside_city`.

**Scale** (HLD p.11–12, pilot):

| Quantity | Value |
| --- | --- |
| Hubs | 8 |
| Orders per hub per day | 300 |
| Basket | 6 items, 4 kg |
| Farms | About 100, on the outskirts |
| Lots a day | About 150, of about 70 kg |
| Hub hours | Open 06:00–22:00 |
| Order peaks | 06:00–11:00 and 17:00–23:00 |
| Busiest hour | 12% of the day |
| Festival day | About 2× |
| Design peak | About 4× an average hour |
| Staffing per hub at peak | 4 packers, 2 QC stations, 5 agents |
| Staging | Shelves for about 40 bags |

**The loop.**

```text
 FARMER --lists lot--> HUB chosen (<= 60 km, nearest 5 tried, right zone, room) --drop slot 06:00-09:00-->
 DOCK: weigh, grade A/B/C/reject, kg -> whole packs (+ trim), batch L<id>, use-by = harvest + shelf life
   --putaway bin by bin--> SHELVES (18 bins, walk order; sellable at once)          ATP = on hand - held - buffer
 CUSTOMER: address -> H3 cell -> hub (or miss / "ask for delivery") -> shop -> HOLD 10 min (all or nothing)
   -> PAY -> order confirmed + pick job + pick tasks (FEFO: earliest use-by, nearest bin)
 PICKER: claim oldest job (3 at once when >= 4 wait) -> walk bins in order -> scan -> [empty shelf: move bin /
   drop + substitute + blind count] -> PACK into crate slot: sale written, on hand down
 DISPATCH: free agent AND (>= 4 packed waiting OR oldest waited 10 min) -> trip of <= 6 (oldest + nearest by
   compass bearing), stops in the shortest order (all permutations), km = straight x 1.7, agent free longest
 AGENT: load every bag -> out for delivery -> door code (5 tries) -> delivered | failed -> back to hub, free
 BACKGROUND: holds swept 30 s | expiry hourly, near-expiry 2 days, rescue 30% off on the last day | stalls 60 s |
   trips 30 s | restock 15 min (groceries from the mother hub) | [design] nightly stock requests to farms
 NETWORK: turned-away lookups + 5 x requests -> suggested sites -> open a hub -> zones rebuilt
```

---

## 2. Actors and how they connect

### 2.1 People

| Actor | Their screen in the app | What they do in the simulator | Metrics they move most |
| --- | --- | --- | --- |
| **Farmer** | Phone app | Registers a farm, lists lots (kg, harvest date, price per kg), drives to the hub in the drop slot. [design, not built] Answers the hub's stock requests | Supply kg, QC rejection, no-shows, farm-to-door time, spoilage |
| **Receiver** (hub dock, "QC station") | `web/intake.html` | Weighs and grades each lot, turns kg into packs, puts away bin by bin, closes the receipt; also counts bins | Dock-to-stock time, lots waiting, accepted kg, trim |
| **Picker / packer** | `web/picker.html` | Claims the next order or a batch of 3, walks the bins in order, scans, reports an empty shelf, packs the bag into a crate slot | Order-to-packed time, picker productivity, fill rate, short picks |
| **Hub manager** | Hub desk, `/docs` | Cancels paid orders, adjusts stock, sets safety buffers and reorder settings, runs replenishment and forecasts, applies slotting, approves big count differences, dispatches trucks | Inventory accuracy, days of cover, wastage, stock-outs |
| **Customer** | Phone app | Picks an address, or asks for delivery where nobody delivers. Shops, holds a cart, pays, tracks the order, cancels, gives the door code | Orders, conversion, cancellations, coverage, on-time delivery |
| **Delivery agent** | Phone app | Chooses a hub, goes on duty, takes a trip, checks the bags out, rides, hands over with the code or reports a failure | Packed-to-rider time, pooling, km per order, on-time, failures |
| **Ops / admin** (platform team) | `web/ops.html`, `web/network.html` | Watches the KPIs and the demand map, opens new hubs where demand is unmet | Coverage, hubs open |

### 2.2 System actors

| Actor | What it does | Source |
| --- | --- | --- |
| Timed jobs | Release expired holds (30 s); expiry write-off and near-expiry flags (1 h); stalled picks back to the queue (60 s); trips due by waiting (30 s); grocery replenishment (15 min); demo farms (30 min); demo autopacker (10 s) | `app/background.py` |
| Event bus | `publish` writes an outbox row and runs the subscribed handlers inside the same transaction; a relay pushes events to the hub screens every 0.2 s | `app/events.py` |
| Mother hub (warehouse) | Receives transfer orders for packaged groceries. Truck dispatch is a manager's button and arrival is a goods receipt: **no travel is modelled** in the code | `app/modules/replenishment`, `app/modules/inbound` |
| Demo farms / demo hub | Staging's stand-ins: farms top up any item under 6 units every 30 min; the server packs any order unclaimed for 45 s | `app/demo_supply.py`, `app/demo_hub.py` |
| Made-up riders `R-11..R-15` | The old desk's external riders; the delivery agent replaces them when loading a bag | `app/modules/fulfilment/riders.py` |

### 2.3 Who affects whom (the couplings the 3D view must make visible)

- **Farmers → receivers.** A listing reserves the hub's free kg (`capacity_kg` 5000), and the lot arrives in the
  drop slot. Lots that come late or all at once queue at the dock.
- **Receivers → customers.** Each putaway raises on-hand and ATP at once, so items appear in the shop.
- **Customers → customers.** A hold lowers ATP for everyone. An item can vanish from other shops, or their holds
  fail with `409 insufficient_stock`. Expired holds give the units back.
- **Customers → pickers.** Paying creates a pick job.
  - More than 5 unpacked jobs make the hub **busy**: its zone shrinks to 70% of the radius, and the quoted ETA gets
    5 minutes more.
  - At 4 or more waiting, pickers batch 3 orders.
- **Pickers → agents.** Packing commits the sale and can form a trip in the same moment. Bags wait in crate slots
  when no agent is free; after 5 minutes they are listed as late.
- **Agents → hub.** An agent who ends a trip is free again, and waiting bags may leave at once. A failed stop brings
  the bag back. The hub has no step for it yet [design, not built].
- **Pickers → inventory.** An empty shelf writes off the missing units and the bin's other unpromised units. It
  moves the line to another bin or drops it, offers a substitute, and opens a blind count of the bin.
- **Time → everyone.** The hourly expiry job writes off batches past their use-by.
  - Batches in their last day sell at the rescue price, 30% off.
  - Batches within 2 days raise `item.near_expiry`.
- **Customers → network.** A lookup outside every zone is saved as a miss; a "request delivery here" counts 5. The
  planner suggests sites, admin opens a hub, and the zones are rebuilt.
- **Hub manager → everything.** Safety buffers hide units from customers. Forecasts set reorder points.
  Slotting moves stock between bins, which changes the walks.

### 2.4 The physical hub (every hub is built the same) [code]

| Bins | Codes | Zone | `walk_seq` (1 = nearest the packing desk) | Capacity |
| --- | --- | --- | --- | --- |
| 12 | `A-01-01` … `A-03-04` (3 racks × 4 shelves) | ambient | 1–12 | 200 units each |
| 4 | `C-01-01` … `C-01-04` | chilled | 13–16 | 150 each |
| 2 | `F-01-01`, `F-01-02` | frozen | 17–18 | 100 each |

The hub also has a dock, which is not a database place: units scanned but not yet put away. It has a packing desk,
crate slots `S-01…` for packed bags (the demo uses 24), and totes A, B and C for batch picks. Its `capacity_kg` is
5000: kg on the shelves plus lots on their way.

**Zones for produce.** Nine of the 12 produce items need chilled bins, so a hub's chilled zone (600 units) is the
real bottleneck. Onion, potato and banana are ambient.

---

## 3. Flows and state machines

The step-by-step details are in `research/workflows_and_actors.md` §5: each step's endpoint, function, error codes
and events. This section is the summary the engine must follow.

### 3.1 Flow A: farm supply [code]

1. **Register the farm.** The GPS fix must be at most 50 m rough.
2. **List a lot.** The item, up to 2000 kg, and a harvest date at most 7 days ahead. The lot is refused as
   `too_old` if, at drop, less than half its shelf life would remain.
3. **Choose the hub.** Open hubs within **60 km**, the nearest **5** by distance, first that has bins of the item's
   temperature zone and room:

   ```text
   capacity_kg × 1000 − (stock grams + grams of lots on their way) ≥ lot grams
   ```

   With none, the listing is refused `409 no_hub_with_room`.
4. **Drop slot.** The next **06:00–09:00 India time** window that has not started and is not before harvest.
   - The code never expires a listing and never checks the slot at intake.
   - The simulator adds farmer arrival behaviour [HLD p.16]: arrives within ±20 min of the slot, misses 5% of drops.
5. **Intake (receiver).**
   - Received weight may be at most listed × 1.1. The receiver chooses the grade A / B / C / reject (`reject` turns
     away everything).
   - Accepted = received − rejected. Units = floor(accepted g ÷ unit grams) of the item's unit, or of the packs given.
   - Trim = accepted − units × grams. Trim leaves stock and is kept only on the quality check.
   - The batch is `L<listing id>`, with use-by = harvest + shelf life.
   - The units go "on the dock" on a goods receipt (`listing.received`).
6. **Putaway**, portion by portion. Each portion locks its bin, checks room, adds stock (**sellable at once**), and
   checks for overfill. Bin order is the item's home bin, then bins already holding it, then the zone by (load,
   walk_seq). Close the receipt (`goods.received`).
7. **Farm rejection rate**, over 30 days = rejected kg ÷ received kg. [HLD p.10] Farms are ranked by
   distance × (1 + rejection rate) when asked for stock.

### 3.2 Flow B: customer order [code]

1. **Address → H3 resolution-9 cell → the hub that owns the cell** (nearer hub wins inside its radius; a busy hub
   serves only cells within 0.7 × radius; a closed hub none).
   - Unserved: the lookup is saved as a **miss**, and the answer names the nearest hub and its distance.
   - The customer may **ask for delivery** (`POST /v1/service-requests`). It counts 5 in planning and reports how
     many others asked within about 1 km.
2. **Quote the ETA**: ceil(2 + 3 × km to the cell centre, + 5 if busy) minutes. This is the code's only time model.
3. **The shop:** items with ATP > 0, with the next batch's grade, harvest date, farm and use-by. A batch in its last
   day shows the **rescue price**: 30% off, at least ₹1.
4. **Hold** the whole cart for **10 minutes**. One conditional update per line,
   `on_hand − reserved − buffer ≥ qty`; any failing line refuses all with `409 insufficient_stock`.
5. **Pay** (a stand-in) before the hold ends, or the hold is `expired` (sweeper every 30 s) and the payment refused
   `409 hold_expired`.
   - Payment writes the order (`confirmed`), the pick job (`created`) and the pick tasks.
   - The order is priced by the batches FEFO will take. A bill dearer than shown is refused `409 price_changed`.
6. **Cancel** is allowed while the order is `confirmed`: there is no "picking" status for the customer. Cancelling
   gives the holds back.

### 3.3 Flow C: picking and packing [code]

1. **Pick tasks** are allocated FEFO: stock with qty > 0 and use-by ≥ today, by (use-by, walk_seq), minus units
   already promised. Lines with no stock are born `short`, and their units come off the order.
2. **Claim** the oldest `created` job.
   - When **≥ 4 jobs wait**, a picker takes **3 at once** (totes A, B, C) on one route sorted by (walk_seq, tote).
   - Measured: batching saves **48%** of walking (622 → 322 bin-steps for 30 orders).
3. **Walk and scan.** The repository's walking model is 2 × the furthest walk_seq per walk. A wrong item is not
   counted. An expired batch is refused at the scan.
4. **Empty shelf** ("Not on shelf"): the found units stay, and the rest are written off.
   - The line is re-allocated to other bins, or dropped: the hold is freed, `order.line_dropped` fires, and the units
     are refunded.
   - A **substitute** of the same category, never dearer, is offered.
   - The bin's other unpromised units are written off, and a blind count opens.
5. **Pack** into a crate slot.
   - The sale is committed: on hand −qty, reserved −qty, ledger `sale`. The job is `packed`, or `cancelled` if
     nothing was picked.
   - The order becomes `packed`, and trip forming runs at once.
6. **Busy hub:** more than 5 jobs `created` or `picking` sets `busy`, otherwise `open`.
7. **Stall:** a picking job idle for 5 minutes goes back to the queue if its tote is empty; otherwise it is flagged
   for a person.
8. **Late bags:** a packed bag waiting more than 5 minutes is listed as "waiting for rider".

### 3.4 Flow D: delivery and pooling [code]

1. **Queue:** packed orders not on a trip, by (packed_at, id).
2. **Due** when **≥ 4** orders wait, or the oldest has waited **10 minutes** (30 s on staging), **and** an agent at
   that hub is on duty and free.
3. **Load:** the queue if it holds ≤ 6 orders. Otherwise the oldest order plus the 5 others closest to it in compass
   bearing from the hub (ties: the longer wait first).
4. **Route:** every permutation of the stops is tried, and the shortest round hub → stops → hub (haversine) is kept.
   Trip km = that × **1.7**.
5. **Agent:** the one on duty at the hub who has been **free longest**.
   - Orders become `pooled`, and the customer sees the door code (`trip.formed`).
   - Trips form inside packing, when an agent goes on duty, when a trip ends, and on the 30 s timer.
6. **Load every bag.** The trip goes `out` and the orders `out_for_delivery` (`trip.left`). No delivery is allowed
   before every bag is out.
7. **At each door:**
   - The right code means `delivered`. A wrong code is counted; at **5** the stop locks and only "fail" remains.
   - A **fail** (`nobody_home`, `refused`, `not_found`) gives `delivery_failed`, and the bag rides back. A failed
     delivery's units stay sold.
   - **[design, not built]** The hub puts the bag back or writes it off, and can release a locked code
     (DESIGN §4.7). Simulate it and label it.
8. The last stop ends the trip `done`. The agent is free again, and trip forming runs at once.

**Door code [code]:** HMAC-SHA256 of `"door-code:" + order_id`; the first 4 bytes mod 10000, four digits. Never
stored.

### 3.5 Flow E: hubs ask farms for stock [design, not built: DESIGN §5.1, HLD flow D]

1. Each evening, per hub and item:

   ```text
   request kg = (forecast for tomorrow + margin − on shelf − on its way) in units × pack size
   ```

   A request is posted if the result is above a floor.
2. Farmers within **60 km** see open requests; each accepts with probability **0.8** [HLD p.16].
3. An accepted request becomes a listing with a reserved drop slot, and Flow A takes over.
4. HLD formulas the simulator may use (p.9–11):
   - Forecast: exponential smoothing with a weekday factor, α ≈ 0.3.
   - Reorder point: ROP = d̄L + zσ√L, with z = 1.65.
   - Newsvendor quantity: Q* where F(Q*) = Cu ÷ (Cu + Co).
   - Request = max(0, Q* − in-date stock).
   - Ranking: farms by distance × (1 + rejection rate), and several farms per request.

### 3.6 Flow F: packaged goods from the mother hub [code, travel not built]

1. **Forecast** daily demand per SKU. Models: `moving_average` (7 days), `weekday_average` (same weekday, last 4
   weeks; the **default**), `exp_smoothing` (α 0.3 over 28 days). They are scored by WAPE over 14 backtest days.
2. **Reorder levels:**

   ```text
   safety = 1.65 × σ × √L     (L = 1 day)
   ROP    = ceil(d × L + safety)
   target = ROP + max(1, ceil(3 × d))
   ```

   Produce is never reordered from the mother hub.
3. **Replenishment run** (every 15 min):

   ```text
   position = on hand − reserved + in transit
   ```

   - Below the ROP, order up to the target in **whole cases**.
   - Each zone is capped by its free bin space, filling the most urgent first (ATP ÷ daily demand). Cut lines raise
     `replenishment.capped`.
   - One transfer order per run: `created` → `dispatched` → `received`.
4. **Truck travel** is not in the code. The simulator drives the truck from the mother hub (section 7) and receives
   it at the dock, with the dock rule: refuse a batch with < 50% shelf life left. Then putaway.
5. **On-time transfers:** received − created ≤ 1 day.

### 3.7 Flow G: keeping stock honest [code]

- **Expiry job (hourly):** write off batches past their use-by, by India's date. Batches within 2 days raise
  `item.near_expiry`, once per batch per day.
- **Rescue price:** a batch with ≤ 1 day left sells at 30% off. FEFO picks it first, and the order is priced per
  batch.
- **Cycle counts:**
  - A not-found count opens on every empty shelf; manual counts can be added.
  - A difference worth ≤ ₹500 applies at once; a bigger one waits for a manager who did not count it.
  - HLD: count fast movers daily, others weekly.
- **Adjustments** (damage, expiry, theft, count) need a reason.
- **Slotting** (on a manager's request): velocity = units sold over 14 days ÷ 14. Home bins go to the fastest
  sellers, nearest first. Measured: 1% less walking overall, 8% for ambient-only orders.
- **Safety buffer:** hides units from customers but not from picking or replenishment.

### 3.8 Flow H: growing the network [code]

```text
unmet[cell] = misses in the last 30 days + 5 × customers who asked there
```

- Candidates are unserved cells (minus no-go cells), the 300 busiest.
- Greedy choice, k times: the site whose 3 km reach covers the most unmet demand.
- Opening a hub needs a site within the city's built-up radius, ≥ 0.5 km from every hub, and a unique name.
- An opened hub gets 18 bins and 4 staff logins, the zones are rebuilt, and `store.opened` fires.

### 3.9 State machines (exact names) [code]

| Thing | States |
| --- | --- |
| Listing | `listed` → `received` or `cancelled` |
| Goods receipt | `open` → `closed` or `cancelled` |
| Hold | `held` → `confirmed` → `fulfilled`; `held` → `released` or `expired`; `confirmed` → `cancelled` |
| Pick job | `created` → `picking` → `packed` → `handed_over`; `created`/`picking` → `cancelled`; `picking` → `created` (stall) |
| Pick task | `pending` → `picked` / `short` / `reallocated` / `cancelled`; `short` → `substituted` |
| Order | `confirmed` → `packed` → `pooled` → `out_for_delivery` → `delivered` or `delivery_failed`; `confirmed` → `cancelled` (the timeline also writes `placed`) |
| Trip | `assigned` → `out` → `done` |
| Trip stop | `waiting` → `loaded` → `delivered` or `failed` (0–5 code tries) |
| Agent | off duty → free (`free_since`) → busy → free |
| Transfer order | `created` → `dispatched` → `received` |
| Cycle count | `open` → `submitted` → `approved` or `rejected` |
| Hub | `open` ⇄ `busy`; `closed` exists but no code sets it (the simulator's "hub closure" lever sets it) |
| HLD order lifecycle (p.7) | Placed → Confirmed → Packed → Pooled → Out for delivery → Delivered → Completed; Delivery failed → Pooled (re-pooled) |

### 3.10 Events (names to use in the ticker) [code]

`order.paid`, `fulfilment.state_changed`, `order.ready_for_pickup`, `rider.assigned`, `trip.formed`, `trip.left`,
`trip.done`, `stock.changed` (with a cause), `stock.low`, `item.near_expiry`, `order.line_dropped`,
`order.line_substituted`, `order.cancelled`, `listing.created`, `listing.received`, `goods.received`,
`transfer_order.created`, `transfer_order.dispatched`, `replenishment.capped`, `reordering.changed`,
`forecast.updated`, `store.opened`, `store.status_changed`, `count.needs_approval`.
[design] adds `stock_request.created`. Who publishes and who listens: `research/workflows_and_actors.md` §7.

---

## 4. Metric catalogue

The full catalogue is `research/metrics_catalogue.md`.
- **What it holds:** 116 metrics computed in the code, by area, with IDs C, I, F, P, D, S, N, T and X; 25 that only
  the docs name (IDs Y); and 15 gaps where the raw fields exist but nothing computes a metric (IDs Z).
- **What each entry gives:** its formula as coded, the window, the target, `file:line`, the page that shows it, and
  what moves it.

The simulator shows **all of them**:
- **The KPI board (4.1)** and the **HLD targets (4.2)** as tiles with targets.
- **The flow metrics (4.3)** in each stage's panel and on hover in 3D.
- **The docs-only and gap metrics (4.4, 4.5)**, which the simulator computes itself. Most of them are what the
  professor asked to see.

**Windows.** The code's KPIs use a 30-day window (`KPI_WINDOW_DAYS`); the forecast uses a 14-day backtest. In the
simulator, compute each KPI over the run so far and over a rolling window you can set (default: the last simulated
hour for flow KPIs, the run for stock KPIs). Label the window on every tile.

### 4.1 The KPI board: the 11 figures the ops page judges [code]

`GET /v1/stores/{id}/kpis`, built in `app/modules/dashboard/service.py:113-208`, shown by `web/ops.js:61-77`.

| # | Board name | Formula | Target | Code |
| --- | --- | --- | --- | --- |
| 1 | Order to packed (p90) | p90 of `packed_at − created_at` over packed jobs | ≤ 120 s | `fulfilment/service.py:274-301` |
| 2 | Fill rate | units picked ÷ units ordered, over packed jobs (a job cancelled at pack counts 0 of N) | ≥ 99% | same |
| 3 | Picker productivity | units picked ÷ picker-hours from claim to pack, a picker's overlapping orders counted once | ≥ 100 items per picker-hour | same |
| 4 | Packed to rider (p90) | p90 of `handed_at − packed_at` (the agent loading the bag) | ≤ 300 s (`RIDER_WAIT_MINUTES` × 60) | same |
| 5 | Inventory accuracy | counted lines that matched ÷ counted lines | ≥ 99.5% | `inventory/counts.py:210-221` |
| 6 | Stock-out rate | carried SKUs with ATP ≤ 0 ÷ carried SKUs, now | ≤ 2% | `replenishment/service.py:299-305` |
| 7 | SKUs with the right days of cover | share of forecast SKUs with ATP ÷ daily demand in 1–2 days (fresh, shelf life ≤ 7 d) or 3–5 days (others) | 100% | `replenishment/service.py:308-332` |
| 8 | Wastage | value written off as `expiry` or `damage` ÷ value sold | ≤ 1% of sales value | `replenishment/service.py:345-351` |
| 9 | Transfers on time | transfer orders received within 1 day of being raised ÷ those received | ≥ 95% | `replenishment/service.py:354-362` |
| 10 | Forecast error (WAPE) | Σ\|actual − forecast\| ÷ Σ actual over the 14-day backtest | ≤ 30% | `forecasting/service.py:175-204` |
| 11 | Event relay lag | age of the oldest event not yet relayed | ≤ 30 s | `dashboard/service.py:60-64` |

**Facts about these KPIs the demo should use:**
- **Two targets pull against each other.** "Packed to rider ≤ 300 s" conflicts with the pooling rule: a lone order
  waits up to 10 minutes for company, so it misses that target by design. Show this as the **pooling trade-off**:
  a fuller trip means fewer km per order but a longer wait.
- **Some supply KPIs show "No data" for produce.** Days of cover and WAPE need a forecast, and forecasts run only
  when a manager presses the button (the simulator runs them nightly; say so). Transfers on time counts packaged
  goods only, because produce is never reordered from the mother hub.
- **Wastage leaves out a lot.** It ignores not-found and theft write-offs, farm rejections and trim. The simulator
  also shows the HLD's **spoilage** (4.2) and the **shrinkage** and **trim** gap metrics (4.5), so nothing is hidden.

### 4.2 The HLD's metric targets (HLD §17, p.18) [HLD]

Show these beside the board. Where both exist, show both targets.

| Metric | Formula | HLD target | Build's nearest |
| --- | --- | --- | --- |
| **Spoilage rate** (north star) | expired kg ÷ kg received | < 5% | Wastage ≤ 1% of value |
| Fill rate | items delivered ÷ items ordered | ≥ 97% | Fill rate ≥ 99% (picked ÷ ordered) |
| Forecast accuracy | 1 − WAPE, per hub, item and day | ≥ 80% | WAPE ≤ 30% |
| Farm-to-door time | delivered time − harvest time | < 36 h | none (simulator) |
| Order prep time | packed time − confirmed time | < 5 min | Order to packed p90 ≤ 120 s |
| Orders per hub per day | daily orders ÷ hubs | 300 (pilot) | none |
| Pooling factor | orders ÷ delivery batches (trips) | ≥ 4 at peak | none (simulator) |
| Vehicle load factor | kg carried ÷ vehicle capacity | ≥ 80% | none (simulator; capacity is an assumption) |
| Hub coverage | orders within R of a hub ÷ all orders | ≥ 85% | Network coverage share (N6) |
| QC rejection rate | rejected kg ÷ delivered kg, per farm | < 8% | Farm rejection rate (F4) |
| On-time delivery | delivered within promise ÷ delivered | ≥ 95% | none (simulator; promise is an assumption) |
| Inventory days | average stock ÷ daily sales | ≤ 1.5 days | Days of cover |
| Inventory accuracy | system kg matching the shelf in counts | ≥ 99.5% | same, by counted lines |
| Stock-out rate | top items at zero ATP during open hours | ≤ 2% | same, all carried SKUs |
| Picker productivity | items per picker-hour | ≥ 80 | ≥ 100 |
| Catalog API latency | p95 response time | < 300 ms | p99 100 ms (measured 130 ms on `/availability`) |

### 4.3 Flow metrics by stage [code]

Show each in its stage's panel and on hover in 3D. IDs refer to `research/metrics_catalogue.md` §3–§11, which has
the formulas.

| Stage | Metrics |
| --- | --- |
| **Customer and shop** | C1 ETA quote (2 + 3 × km, +5 busy). C2 distance to the serving or nearest hub. C3 rescue units and price. C4 bill: items, rescue savings, fee 0, total. C5 price-change refusals. C6 holds by result (ok / insufficient_stock / expired…). C7 holds in progress, per hub. C8 expired holds released. C9 paid orders per hour. C10 order status timeline. C11 orders sharing a trip. C12 cancelled orders. C13 refunds and charges |
| **Inventory** | I1 on hand, held, buffer, reorder point, target. I2 ATP. I3 SKUs carried. I4 SKUs out of stock. I5 SKUs below the reorder point. I6 `stock.low` signals. I7 inventory accuracy. I8 count difference value. I9 counts waiting for approval. I10 stock-audit mismatches. I11 near-expiry batches. I12 units written off for expiry. I13 write-offs by reason (expiry, damage, not_found, theft, count). I14 days to expiry per batch per bin. I15 bin room and zone load |
| **Farm and intake** | F1 per lot: received, rejected, accepted and trim kg, and grade. F2 shortfall against the listing. F3 units packed from a lot. F4 farm rejection rate over 30 days. F5 farm-to-hub km. F6 a hub's room for produce (kg). F7 lots expected and lots on the dock. F8 receipt line quantities. F9 receipt reconciliation. F10 demo-farm lots |
| **Picking and packing** | P1 order to packed p90. P2 p50. P3 claim to packed p90. P4 mean pack time. P5 per job. P6 packed to rider p90. P7 fill rate. P8 items per picker-hour. P9 orders packed. P10 jobs by state (waiting, picking, bags waiting). P11 busy status. P12 stalled orders. P13 bags late for a rider. P14 scans by result. P15 short picks (picked / moved / dropped). P16 substitutions. P17 orders per walk. P18 demo-hub packs |
| **Delivery** | D1 bags waiting. D2 pool state (queue length, oldest wait). D3 orders per trip. D4 planned trip km. D5 trip and stop times. D6 stop outcomes. D7 door-code tries. D8 agents on duty, minutes free. D9 open trips. D10 units per stop |
| **Supply** | S1 daily sales. S2 forecast daily demand. S3 σ. S4 reorder point and target. S5 WAPE. S6 model comparison. S7 stock-out rate. S8 days of cover. S9 wastage. S10 transfers on time. S11 position. S12 in transit. S13 free space per zone. S14 reorder quantity. S15 capped lines. S16 open transfer orders. S17–S19 assortment (add, drop, room). S20 velocity and slotting plan |
| **Network** | N1 turned-away lookups. N2 requests for delivery, and neighbours who asked. N3 paid orders per H3 cell. N4 unmet demand per cell. N5 suggested sites and demand gained. N6 share of demand covered. N7 cells per hub. N8 hubs per city. N9 map totals |
| **Platform** | T1 request duration. T2 read latency p99. T3 events by type. T4 ATP cache hits. T5 relay lag. T6 seconds since a hub's last event. T9 rate-limit refusals. T10 timed-job results. The simulator models these only through levers (C26, C27); show the measured reference values from 4.6 |

### 4.4 Docs-only metrics the simulator must compute (the "simulated day" the project never built)

| ID | Metric | Simulator definition |
| --- | --- | --- |
| Y1 | **Minutes from order to door** | delivered_at − paid_at, p50 and p90, per hub and city |
| Y2 | **Orders per trip** (pooling factor) | average and distribution, per hour |
| Y3 | **km per order, with and without pooling** | trip km ÷ orders on the trip, against a twin with every order on its own trip (km = 2 × straight × 1.7) |
| Y4 | **Units wasted in a day** | units written off as expiry or damage, plus bags returned and written off [design] |
| Y5 | **Customers refused** | failed holds + misses + `price_changed` + `hold_expired`, per hour |
| Y6 | **The order rate at which pooling pays** | sweep the demand rate in headless runs and find where km per order falls below the no-pooling twin by a set margin. Report it (DESIGN §8 asks for this) |
| Y7 | **ETA and agent position** | each agent's position along its legs; an ETA per stop |
| Y8 | **Requesters who go on to order** | after a hub opens in C16 |
| Y9 | **Request quantity to farms** | Flow E |
| Y10 | **Trim loss** | trim kg ÷ received kg, beside spoilage |
| Y11 | **Intake slot load** | lots per drop window per hub (the code sets no limit; show the queue) |
| Y25 | **Newsvendor quantity** | optional alternative lever for Flow E |

### 4.5 Gap metrics to add (the raw fields exist in the code)

| ID | Metric | Definition |
| --- | --- | --- |
| Z1 | Hold conversion, hold expiry rate | holds paid ÷ holds made; holds expired ÷ holds made |
| Z2 | Cancellation rate | cancelled ÷ paid orders |
| Z3 | Dock-to-stock time | putaway time − weigh time, per lot |
| Z4 | Queue wait | claim time − payment time |
| Z5 | Pick accuracy | matching scans ÷ all scans |
| Z6 | Picker utilisation | busy time ÷ shift time; idle time |
| Z7 | Trip duration, loading time, agent utilisation | trip time ÷ on-duty time |
| Z8 | Delivery success rate | delivered stops ÷ stops, with failure reasons |
| Z9 | Shrinkage rate | (not found + theft) write-offs ÷ units sold |
| Z10 | Share sold at the rescue price | rescue units ÷ units sold |
| Z11 | Farms arriving in their slot | lots weighed inside 06:00–09:00 ÷ lots |
| Z12 | Hub produce capacity used | used kg ÷ `capacity_kg` |
| Z13 | Bin and zone fill | units ÷ capacity, per bin and zone |

Add these simulator-only figures, all labelled as estimates:
- **Spoilage, the HLD way** (expired kg ÷ kg received).
- **Farm-to-door hours** (delivered − harvest).
- **Vehicle load factor** (kg ÷ 25 kg).
- **Revenue.**
- **Farmer payout** (the demo farms ask 55% of the selling price per kg).
- **Rescue revenue given up.**
- **Wastage value.**
- **Delivery cost per order**, with the agent's cost per hour as an ASSUMPTION.

### 4.6 Measured reference values (for sanity, from `research/metrics_catalogue.md` §14 and the handbook)

**Picking, packing and delivery**
- Batch picking: 48% less walking (622 → 322 bin-steps, 30 orders).
- Slotting: 1% less walking overall, 8% for ambient-only orders.
- Demo hub: payment to packed in 50 s.
- A rush with 3 scripted pickers: 100 of 100 packed, fill rate 100%, audit clean.
- The recorded order: one trip, one stop, 5.55 km planned.
- The best order for four stops and back: 21.9 km, 47 min.
- Roads are 1.6–1.9× the straight line.

**Load and the platform**
- Load test, one machine:
  - availability: 83/s, median 24 ms, p99 130 ms;
  - serviceability: 85/s, p99 56 ms;
  - holds: 18.5/s, 78 of 1,110 refused for lack of stock;
  - pay: 2.9/s, p99 140 ms.
- ATP cache: median 10.8 → 2.7 ms at 92% hits.
- Database failover: 2 failed calls in 14 s.
- Password rotation: 80 of 80 calls succeeded.

**Places, farms and the forecast**
- IIT Bhilai to BH-04: 0.66 km.
- Demo farms' first round: 71 lots across 6 hubs.
- One real onion lot: 20.4 kg arrived, 0.3 kg rejected, 20 packs of 1 kg, 0.1 kg trim.
- Forecast WAPE on generated sales:
  - weekday average 29.3% / 29.2%;
  - moving average 34.4–36.1%;
  - smoothing 35.9–39.2%.

**Not measured anywhere** (the simulator's job): pooling at volume, order-to-door minutes, a trip of several stops end
to end, real picking and riding speeds, and trim and rejection on real lots.

---

## 5. Cause and effect: the metric graph

The engine makes every effect **emerge from the rules**: nothing is scripted. This graph is for explaining:

- the causal-graph panel;
- "why is this red?";
- the acceptance tests in section 10.

`+` means "raises", `−` means "lowers"; the delay is how long the effect takes to show.

### 5.1 Nodes

- **Levers (inputs):**
  - supply kg offered; farmer no-show rate and lateness; produce grade mix; harvest age at drop;
  - receivers per hub; pickers per hub and their speed; batch picking on/off; slotting quality;
  - cold-room uptime; hub capacity;
  - shrinkage (unseen loss); demand rate; demand location; payment success; cart abandonment;
  - agents on duty; riding speed; failed-delivery rate; the pooling rule;
  - forecast bias; mother-hub lead time; hub closed; IT outage; safety buffer; rescue discount.
- **States:**
  - lots on the way and on the dock; on hand by zone; reserved; ATP; batch age profile;
  - backlog of jobs; hub status (busy) and served radius;
  - bags waiting; free agents; trips out;
  - forecast, ROP and target; in transit; unmet demand cells.
- **KPIs:** section 4.

### 5.2 Edges

| From | To | Sign | Delay | Mechanism |
| --- | --- | --- | --- | --- |
| Supply kg offered | On hand | + | Next drop window | Lots → intake → putaway (Flow A) |
| No-shows / lateness | Dock queue timing, on hand at 09:00 | − | Hours | Late lots arrive after the morning peak starts |
| Grade mix worse | QC rejection rate | + | At intake | `reject` and rejected kg |
| QC rejection rate | Accepted kg, on hand | − | At intake | accepted = received − rejected |
| Harvest age at drop | Remaining shelf life | − | At intake | use-by = harvest + shelf life; refused below 50% |
| Remaining shelf life | Near-expiry, rescue share, wastage | + | Days | Expiry job, rescue rule |
| Receivers per hub | Dock-to-stock time | − | Minutes | Weighing, grading and putaway service time |
| Dock-to-stock time | Morning stock-outs | + | Minutes to hours | Units are not sellable until put away |
| On hand | ATP | + | Immediate | ATP = on hand − reserved − buffer |
| Reserved (holds) | ATP | − | Immediate | Conditional update on holding |
| Unpaid or abandoned holds | ATP | − | Up to 10 min | Units locked until released or expired |
| ATP = 0 | Stock-out rate, hold refusals | + | Immediate | Item hidden; `409 insufficient_stock` |
| Hold refusals | Orders (lost sales) | − | Immediate | Customer leaves [ASSUMPTION: fraction who retry] |
| Demand rate | Holds, orders, backlog | + | Minutes | Arrivals |
| Backlog ≥ 4 | Walking per order | − | Immediate | Batch picking, 3 orders a walk |
| Pickers and speed | Order-to-packed time | − | Minutes | Service time and the queue |
| Backlog > 5 | Hub busy | + | Immediate | `refresh_store_load` |
| Hub busy | Served radius | − (×0.7) | Immediate | Cells beyond 0.7R are unserved |
| Served radius | Misses, coverage | +, − | Immediate | Lookups outside the zone |
| Served radius | New orders | − | Minutes | Demand shed, a balancing loop |
| Hub busy | Quoted ETA | +5 min | Immediate | `eta_minutes` |
| Shrinkage | Empty-shelf events | + | Hours | System count > shelf count |
| Empty-shelf events | Fill rate, refunds, substitutes, write-offs, counts | −, +, +, +, + | Immediate | `report_short` |
| Counts with differences | Inventory accuracy | − | When counted | Counted lines not matching |
| Packed orders waiting | Trips due | + | Immediate | ≥ 4 waiting |
| Free agents | Packed-to-rider time | − | Minutes | No agent, no trip |
| Riding speed | Trip duration | − | Minutes | Road km ÷ speed + door time |
| Trip duration | Free agents | − | Trip length | Agents return later, a reinforcing loop |
| Orders per hour | Pooling factor | + | Minutes | Trips fill to 6 before the 10 min timeout |
| Pooling factor | km per order | − | Immediate | Shared rounds |
| Pooling factor | Wait before leaving | + | Minutes | Orders wait for the 4th order |
| Failed deliveries | Fill rate (delivered ÷ ordered), wastage | −, + | Trip end | The bag comes back [design] |
| Cold-room down | Chilled capacity, chilled shelf life | − | Hours | [ASSUMPTION] chilled stock ages faster; no chilled room → lots routed to other hubs |
| Hub capacity used up | Lots routed farther | + | At listing | Hub choice skips full hubs |
| Lots routed farther | Farm-to-door time, farmer km | + | Next day | Farther drops |
| Stock-outs | Recorded sales | − | Days | Sales, not demand, feed the forecast |
| Recorded sales | Forecast, ROP, target | + | Next forecast run | A reinforcing loop: censored demand |
| Forecast too high | Overstock → near-expiry → wastage | + | Days | Days of cover above target |
| Forecast too low | Stock-outs | + | Days | Under-ordering |
| Mother-hub lead time | In transit, grocery stock-outs, transfers on time | +, +, − | Days | Transfer orders arrive late |
| Hub closed | Neighbours' load, misses | +, + | Immediate | Zones rebuilt without it; nearer hubs within their own radius only |
| Misses + 5 × requests | Suggested sites | + | Planner run | Flow H |
| Opening a hub | Coverage, misses | +, − | Immediate | Zones rebuilt |
| IT outage | New holds and orders, scans, relay lag | −, −, + | Immediate | Nothing reaches the server; holds expire; a surge after |
| Safety buffer | ATP shown, stock-outs | −, + | Immediate | Units hidden from customers |
| Rescue discount | Sales of last-day batches, wastage, revenue per unit | +, −, − | Hours | [ASSUMPTION] price response |

### 5.3 Feedback loops to point out in the demo

1. **Busy shrink** (balancing): backlog → busy → zone to 70% → fewer new orders → backlog falls. Turned-away
   customers show up as misses.
2. **Batching** (balancing): backlog ≥ 4 → batches of 3 → about half the walking → queue clears.
3. **Censored demand** (reinforcing): stock-outs → fewer recorded sales → lower forecast → lower ROP and farm
   requests → more stock-outs.
4. **Agent spiral** (reinforcing): fewer free agents → bags pile up → bigger, longer trips → agents return later.
5. **Freshness** (reinforcing): overstock → older batches → rescue prices and write-offs → wastage.
6. **Network growth** (slow balancing): misses → suggested site → new hub → coverage up.

---

## 6. Cases: hindering one metric and watching the rest

Each case is a **lever** with a default intensity and duration, a slider and a preset. "Expected" gives the
direction a correct engine must show. Section 10 makes these the acceptance tests, all at seed 42.

### 6.1 Supply side (farmers)

| # | Case | Lever (default) | What happens | Expected effects |
| --- | --- | --- | --- | --- |
| C1 | Farmer no-shows | No-show 5% → 30% for 2 days | Fewer lots arrive in the 06:00–09:00 window | On hand ↓, ATP ↓, stock-out rate ↑, hold refusals ↑, orders ↓, picker productivity ↓ (idle), pooling factor ↓ (trips leave on the 10-min timeout), km per order ↑. After the next forecast, censored demand ↓ |
| C2 | Harvest failure (weather) | Supply kg offered −50% for 2 days | Same as C1, plus requests to farms unmet [design] | As C1. Spoilage % may fall (less stock to spoil). Farm-to-door unchanged |
| C3 | Late farmers | Arrival delay +90 min (mean) | Lots reach the dock after the morning peak starts | Dock queue ↑ at 09:00–11:00, dock-to-stock ↑, **morning** stock-outs ↑, morning orders ↓, then recovery by afternoon |
| C4 | Bad batch (heat wave) | Rejection 3% → 25%; more grade C | Less accepted kg per lot | QC rejection rate ↑ (above 8% HLD), accepted kg ↓, stock-outs ↑. Farmer ranking changes [design] |
| C5 | Old produce at drop | Harvest age +2 days | More `too_old` refusals; shorter use-by | Near-expiry ↑, rescue share ↑, revenue per unit ↓, wastage ↑, farm-to-door time ↑ |

### 6.2 Inside the hub

| # | Case | Lever (default) | What happens | Expected effects |
| --- | --- | --- | --- | --- |
| C6 | Receiver shortage | QC stations 2 → 1 at half speed | Lots wait at the dock | Lots on dock ↑, dock-to-stock ↑, morning stock-outs ↑. **Chilled produce waiting outside the cold room ages faster** [ASSUMPTION], so wastage ↑ |
| C7 | Picker shortage | Pickers 4 → 1 at one hub, peak hours | The queue grows past 4 (batching starts), then past 5 (**busy**) | Order-to-packed p90 ↑ past 120 s; busy time ↑; served radius 0.7R; misses ↑, coverage ↓; quoted ETA +5; trips leave fuller (pooling ↑) but on-time ↓; stalls possible |
| C8 | Batch picking off | `BATCH_PICK_BACKLOG` → ∞ | Every walk takes one order | Walk steps per order ↑ (about 2× at peak); order-to-packed ↑; same chain as C7, weaker |
| C9 | Poor slotting | Home bins random instead of by velocity | Longer walks for fast movers | Walk steps ↑ by a few % (measured: 1% overall, 8% ambient-only); small order-to-packed ↑. Shows that slotting matters less than batching |
| C10 | Cold-room failure | Chilled zone down 6 h at one hub | Chilled bins unusable for new stock; chilled stock ages [ASSUMPTION ×4] | Near-expiry ↑, rescue share ↑, expiry write-offs ↑, **wastage ↑ past 1%**, stock-outs of chilled items ↑ (9 of 12 produce items). New chilled lots routed to the next hub within 60 km: that hub fills, farmer km ↑. Fill rate ↓ for orders already allocated to spoiled stock |
| C11 | Hub full | `capacity_kg` 5000 → 1500 | Hub choice passes it over | `no_hub_with_room` ↑, lots routed farther, farm-to-door ↑, the neighbour's stock ↑, this hub's stock-outs ↑ |
| C12 | Phantom stock (shrinkage, theft) | 2% of units per day vanish unseen | The system count is above the shelf count | Empty-shelf events ↑, **fill rate ↓**, refunds ↑, substitutes ↑, not-found counts ↑, **inventory accuracy ↓** below 99.5%, write-offs ↑, customers see items they cannot get |
| C13 | Hub closed (outage) | BH-01 closed for 3 h | Its cells go to nearer hubs only within their own radius | Misses ↑ (cells out of every radius), coverage ↓, neighbours' backlog ↑ and maybe busy, causing a cascade. Its open orders wait. When it reopens: surge, then recovery |

### 6.3 Demand side (customers)

| # | Case | Lever (default) | What happens | Expected effects |
| --- | --- | --- | --- | --- |
| C14 | Festival rush | Day ×2, peak hour ×4 | More holds and orders | ATP falls fast, stock-outs ↑, hold refusals ↑, backlog ↑, batching on, busy, misses ↑. Pooling factor ↑ and km per order ↓ (good), but packed-to-rider ↑ and on-time ↓ if agents are few |
| C15 | Demand slump | Demand ×0.4 | Fewer orders | Trips leave on the 10-min timeout with 1–2 orders: pooling ↓, km per order ↑, vehicle load ↓, agent utilisation ↓. Stock ages: near-expiry, rescue and **wastage ↑**. The forecast falls a week later |
| C16 | New neighbourhood | Demand ×5 in Risali and Kumhari (outside every zone) | Lookups there are misses and requests | Misses and requests ↑ → the planner suggests a site at Risali → **open the hub live** → zones rebuilt, coverage ↑, misses ↓. Shows Flow H |
| C17 | Payment outage | Payments fail for 30 min | Holds sit unpaid, then expire after 10 min | Phantom stock-outs: units locked in dead holds, ATP ↓, hold refusals ↑, conversion ↓, then recovery. Orders lost, no stock lost |
| C18 | Cart abandonment | 30% of holds never paid | Units locked up to 10 min each | ATP understated, stock-outs ↑ at peaks, conversion ↓ |

### 6.4 Delivery side (agents)

| # | Case | Lever (default) | What happens | Expected effects |
| --- | --- | --- | --- | --- |
| C19 | Agent shortage | Agents on duty 5 → 2 at one hub | Packed bags wait for a free agent | Bags waiting ↑ (staging fills toward 40), **packed-to-rider p90 ↑ past 300 s**, "waiting for rider" ↑, trips fuller (pooling ↑, km per order ↓), order-to-door ↑, on-time ↓ |
| C20 | Monsoon evening | Riding speed ×0.5; failed deliveries +5 points | Trips take twice as long | Agents return late, so a C19-like chain follows: on-time ↓, failed ↑, bags come back [design], farmers late next morning if it lasts (C3) |
| C21 | Door problems | Nobody home 15%; wrong codes up | More failed stops and code locks | Delivery success ↓, fill rate (delivered ÷ ordered) ↓, bags returned ↑, wasted agent time ↑, wastage ↑ for chilled bags |
| C22 | Pooling rule change | `POOL_MIN_ORDERS` 4 → 8 and max wait 10 → 30 min (or the reverse) | Trips wait longer and fill more | Pooling factor ↑, km per order ↓, but order-to-door ↑ and on-time ↓. The reverse: fast but costly. Shows the trade-off the HLD calls "the pooling knob" |

### 6.5 Planning and packaged goods

| # | Case | Lever (default) | What happens | Expected effects |
| --- | --- | --- | --- | --- |
| C23 | Forecast too high | +40% bias | ROP and target too high; too many requests to farms [design] | Days of cover ↑ above target, bins fuller (replenishment capped), near-expiry ↑, **wastage ↑** |
| C24 | Forecast too low | −40% bias | Too little ordered | Stock-outs ↑, censored demand loop, fill rate stays (holds protect it) but orders ↓ |
| C25 | Truck delay | Mother-hub lead time 1 → 3 days | Transfer orders arrive late | In transit ↑, **transfers on time ↓** below 95%, grocery stock-outs ↑ |

### 6.6 Platform

| # | Case | Lever (default) | What happens | Expected effects |
| --- | --- | --- | --- | --- |
| C26 | IT outage | API unreachable for 20 min | Customers cannot hold or pay; staff cannot scan | New orders ≈ 0, holds expire, pickers idle, event relay lag ↑ past 30 s (dashboards stale). Then a surge: backlog ↑, busy, a C14-like spike |
| C27 | Database failover | A blip: 2 failed calls in 14 s (measured) | A few requests fail and are retried | Almost nothing changes. Shows resilience |

### 6.7 "Stress this metric": which lever a KPI tile applies

| Metric clicked | Lever applied | Case |
| --- | --- | --- |
| Order-to-packed p90 | Pickers −75% at the busiest hub | C7 |
| Picker productivity | Picking speed ×0.5 | C7 variant |
| Packed-to-rider p90 | Agents −60% | C19 |
| Fill rate | Shrinkage 2%/day | C12 |
| Inventory accuracy | Shrinkage 2%/day | C12 |
| Stock-out rate | Supply −50% | C2 |
| Wastage / spoilage | Cold-room failure (or demand slump, or forecast +40%) | C10 / C15 / C23 |
| Days of cover | Forecast +40% | C23 |
| Forecast error (WAPE) | Unforecast festival day | C14 |
| QC rejection rate | Bad batch | C4 |
| Farm-to-door time | Old produce + hub full | C5 + C11 |
| Dock-to-stock time | Receiver shortage | C6 |
| Pooling factor / km per order / vehicle load | Demand slump | C15 |
| On-time delivery | Monsoon evening | C20 |
| Delivery success | Door problems | C21 |
| Coverage / misses | Hub closed | C13 |
| Orders per hub | Demand slump | C15 |
| Hold conversion | Payment outage | C17 |
| Transfers on time | Truck delay | C25 |
| Event relay lag | IT outage | C26 |

Presets combine cases: "Diwali evening in the rain" (C14 + C20), "bad morning" (C1 + C6), "hot day" (C4 + C10).

---

## 7. Geography: Durg, Bhilai, Raipur

### 7.1 Cities

| City | Centre (lat, lng) | Built-up radius | Hub radius | Source |
| --- | --- | --- | --- | --- |
| Bhilai | 21.1938, 81.3509 | 8 km | 3 km | [code] `app/seed.py:32`, tier 2 |
| Durg | 21.1904, 81.2849 (Durg Station Road) | 5 km | 3 km | Centre from the code's hub BH-03 and the app's preset area; radius [ASSUMPTION]. The code treats Durg as part of Bhilai: BH-03 is 6.85 km from Bhilai's centre |
| Raipur | 21.2514, 81.6296 | 10 km | 3 km | Centre from `tests/test_open_hub.py:19` (29.6 km east of Bhilai's centre); radius [ASSUMPTION]. The code refuses it as `outside_city` until a third city exists |

### 7.2 Hubs

| Code | Name | Lat, lng | Source |
| --- | --- | --- | --- |
| BH-01 | Civic Centre | 21.1938, 81.3509 | [code] |
| BH-02 | Nehru Nagar | 21.2090, 81.3260 | [code] |
| BH-03 | Durg | 21.1904, 81.2849 | [code]; the Durg hub |
| BH-04 | IIT Bhilai | 21.2400, 81.3170 | [code]; 0.5 km from the campus at Kutelabhata; the demo hub |
| RP-01…RP-03 | Raipur | Chosen by the simulator's own placement step | See below |
| (live) | Risali | Chosen by the planner in case C16 | Opened during the demo |

- Placement for RP-01 to RP-03 (Flow H's greedy rule, seed 42) runs on Raipur's demand clusters (7.4). The sites
  are then frozen in `data/region.json`.
- Name them after the nearest locality only if you can check it on OpenStreetMap; otherwise "Raipur North /
  Central / South".
- Keep every hub ≥ 0.5 km from the others.
- **Mother hub** (warehouse for packaged goods): **Kumhari, 21.266, 81.519** [ASSUMPTION]. It is a point the app
  already knows (a preset area in no hub's zone), on the NH-53 corridor between Bhilai and Raipur.
- Starting with 7 hubs and opening Risali live gives the HLD's pilot size of 8.

Bhilai hub-to-hub distances [derived]:

| Pair | km |
| --- | --- |
| BH-01 – BH-02 | 3.09 |
| BH-01 – BH-03 | 6.85 |
| BH-01 – BH-04 | 6.22 |
| BH-02 – BH-03 | 4.74 |
| BH-02 – BH-04 | 3.57 |
| BH-03 – BH-04 | 6.44 |

### 7.3 Farms

- **The code's demo farms:** Patan Road Farm (21.105, 81.420), Utai Vegetable Growers (21.118, 81.381), Dhamdha
  Orchard (21.330, 81.335), Ahiwara Greens (21.300, 81.405).
- **About 100 more,** generated in a ring 10–60 km out [HLD p.15–16: "points in a ring outside the city"], seeded,
  with more to the east and south-east of Raipur [ASSUMPTION].
- **Each farm** grows 2–4 of the 12 items, with a capacity in kg per day [ASSUMPTION]. The HLD's lot is about
  70 kg; the demo farms' lot shapes are in `app/demo_supply.py:50-63`.
- **Optional ranking:** a rejection history per farm, for the distance × (1 + r) ranking.

### 7.4 Customers and demand

| Group | Points |
| --- | --- |
| The app's preset places [code] | IIT Bhilai (21.2444, 81.3176), Civic Centre (21.1938, 81.3509), Supela (21.207, 81.344), Nehru Nagar (21.209, 81.326), Smriti Nagar (21.219, 81.318), Durg Station Road (21.1904, 81.2849), Risali (21.165, 81.34; **unserved**), Kumhari (21.266, 81.519; **unserved**) |
| Demand clusters [code] `scripts/generate_demand.py:30-44` | Gaussian scatter around BH-01 (21.197, 81.348, σ 1.0 km, weight 40), Risali (21.160, 81.338, σ 0.5 km, 35), Kumhari (21.266, 81.519, σ 0.5 km, 12) |
| Raipur [ASSUMPTION] | A central cluster (σ 1.5 km) plus three around it 3–4 km out, together about 1.5× Bhilai's demand. Durg: a cluster at Durg Station Road (σ 1 km) |

- **Arrivals** [HLD p.11, p.16]: Poisson per hour per cell, with a two-peak day (06:00–11:00 and 17:00–23:00; the
  busiest hour 12%). Weekend ×1.35 [code `generate_sales.py`]. Festival ×2.

### 7.5 Zones and distances

- **Zones:** H3 resolution 9 (edge about 0.2 km, about 0.105 km² a cell).
  - Each hub claims the cells whose centre is within its radius, out to rings = ceil(radius ÷ edge) + 1; the nearer
    hub wins.
  - A lone 3 km hub has about 257 cells. In Bhilai: BH-01 209, BH-02 159, BH-03 247, BH-04 220 [derived].
  - Use `h3-js`, same rules.
  - Heat layer: resolution 7 for the region and 8 for pooling [HLD p.9].
- **Distances:**
  - Haversine (R = 6371 km); trip km = straight × 1.7 [code].
  - Bhilai's roads measured 1.6–1.9× straight. The railway splits areas that lie in one direction from a hub.
- **Speeds** [derived from `docs/DESIGN.md:83-95`]:
  - In town: 23.6–28 km/h on road km.
  - Scooter from a farm: 36.6 km/h, at 1.34× the straight line.
  - The four-stop round measured 21.9 km in 47 min.

### 7.6 Drawing the map

- **Projection:** equirectangular around (21.22, 81.45). x = Δlng × cos(21.22°) × 111.32 km; z = −Δlat × 110.57 km.
- **Extent:** the cities span about 36 km east–west; farms go to 60 km out.
- **Offline base:**
  - a stylised ground;
  - discs for the built-up areas;
  - a polyline for the NH-53 corridor Durg → Bhilai → Kumhari → Raipur through the city centres;
  - labels.
- **Optional online layer:** OpenStreetMap raster tiles draped on the ground, with "© OpenStreetMap contributors",
  cached, and never required. The project's network map already uses Leaflet + OSM tiles (`web/network.js:22-25`).

---

## 8. Parameters

### 8.1 From the code (the simulator's defaults)

All settings with lines: `research/parameters_geography_code.md` §1. The ones the engine needs:

| Setting | Value | Setting | Value |
| --- | --- | --- | --- |
| Hold time | 10 min | Hold sweep | 30 s |
| Expiry job | 1 h | Near-expiry flag | 2 days |
| Rescue | ≤ 1 day left, 30% off | Min shelf life at dock / listing | 50% |
| Batch picking at | ≥ 4 waiting | Batch size | 3 |
| Busy when backlog | > 5 | Busy radius | 0.7 × R |
| ETA quote | 2 + 3 × km (+5 busy) | Stall | 5 min (check 60 s) |
| Late bag | 5 min | Trip due | ≥ 4 orders or 10 min |
| Trip size | ≤ 6 (≤ 8 allowed) | Road factor | 1.7 |
| Door code tries | 5 | Trip timer | 30 s |
| Hub search | 60 km, 5 candidates | Intake window | 06:00–09:00 India time |
| Over-weight tolerance | 10% | Largest lot | 2000 kg, ≤ 7 days ahead |
| Hub capacity | 5000 kg | Bins | 200 / 150 / 100 units by zone |
| Forecast | weekday average (4 weeks) | Backtest | 14 days, WAPE |
| Service level z | 1.65 | Lead time | 1 day |
| Cover | 3 days | Replenishment | every 15 min, whole cases, space-capped |
| Count auto-approve | ≤ ₹500 | KPI window | 30 days |
| Fresh means shelf life | ≤ 7 days | New hub | ≥ 0.5 km from others, radius 3 km |
| Request weight | 5 | Rings counted for requests | 3 (about 1 km) |
| Demo farm share of price | 0.55 | Demo top-up | < 6 units, every 30 min |

### 8.2 From the HLD (behaviour and targets)

- **Farmers:** accept a stock request 80% of the time, miss a drop 5%, arrive within ±20 min of the slot (p.16).
- **Orders:**
  - two peaks, busiest hour 12%, festival ×2, design peak 4× (p.11);
  - 6 items, 4 kg per order; 300 orders per hub per day (p.12).
- **Service times:**
  - packing 4 min per order;
  - QC 5 min per lot;
  - delivery batches of 8 stops × 5 min + 25 min riding (p.11–12).

  The build is faster: its target is order-to-packed ≤ 120 s.
- **Time compression:** one simulated day in 24 minutes (60×) (p.16).
- **Shelf lives:** spinach about 2 days, tomato about 5, onion about 30 (p.15); the code's values are in §3.4 of the
  workflows research.

### 8.3 The simulator's own assumptions (defaults; all sliders)

| Assumption | Default | Range | Basis |
| --- | --- | --- | --- |
| Pickers / receivers / agents per hub | 4 / 2 / 5 | 0–10 | HLD peak staffing |
| Staff hours | 06:00–22:00 | — | HLD opening hours |
| Walk time per walk_seq step | 2 s | 0.5–6 s | Small room; the repo uses "2 × furthest walk_seq" per walk |
| Scan time per unit | 3 s | 1–10 s | ASSUMPTION |
| Pack time per order | 20 s (+10 s per extra tote) | 5–240 s | Set so the baseline p90 is near 120 s; HLD's 4 min is the slow end |
| Claim time | 3 s | — | ASSUMPTION |
| Weigh and grade a lot | 3 min + 1 min per 10 kg | 1–10 min | HLD: QC 5 min per lot |
| Putaway per bin portion | 15 s | 5–60 s | ASSUMPTION |
| Basket | 1–3 lines, 1–2 units each (about 4 units, 2–3 kg) | — | `scripts/simulate_orders.py`; HLD 6 items, 4 kg |
| Item popularity | Tomato, onion, potato high; leafy greens and herbs medium; fruit medium | — | ASSUMPTION; groceries from `generate_sales.py` |
| Time to pay | 90% pay within 1–6 min; 5% release; 5% let it expire | — | ASSUMPTION |
| Customer retry after refusal | 30% retry once | 0–100% | ASSUMPTION |
| Riding speed on road km | 25 km/h | 8–40 | Measured 23.6–28 km/h |
| Time at each door | 3 min | 1–10 | HLD 5 min per stop, including the walk |
| Load a bag at the hub | 15 s | — | ASSUMPTION |
| Failed delivery | 3% (2% nobody home, 0.5% refused, 0.5% not found) | 0–30% | ASSUMPTION |
| Wrong door code per try | 2% | — | ASSUMPTION |
| Vehicle capacity | 25 kg (scooter), 6 orders | — | ASSUMPTION; 6 is the code's trip cap |
| Farmer speed | 36.6 km/h at 1.34× straight | — | Measured scooter run, DESIGN 1.2 |
| Truck | Leaves the mother hub 05:00, 35 km/h, 1.34× straight, 20 min to unload | — | ASSUMPTION |
| Shrinkage | 0.2% of units a day vanish unseen | 0–5% | ASSUMPTION; drives empty shelves and counts |
| Cold-room failure effect | Chilled stock ages 4× while down; no new chilled putaway | — | ASSUMPTION |
| Rescue price response | +50% chance an item is bought while rescue-priced | 0–200% | ASSUMPTION |
| On-time promise | Delivered within 120 min of payment | 30–180 min | HLD's 2-hour slot; the build has no slots |
| Staging shelves | 40 bags per hub | — | HLD; packing stops when full [ASSUMPTION] |
| Farms | 100, each 2–4 items, 40–200 kg a day | — | HLD about 100 farms, about 70 kg lots |

---

## 9. Reusing the code base

### 9.1 Data to export (with `ast`, no imports, no database)

| What | Where |
| --- | --- |
| Every setting | `app/config.py` |
| Cities, hubs, SKUs, case sizes, produce items and their units | `app/seed.py:30-39, 43-96, 107-112` |
| Bin layout and capacities | `app/modules/serviceability/service.py:25, 107-119` |
| Demo farms and lot shapes | `app/demo_supply.py:34-64` |
| Preset places | `mobile/src/features/location/presetAreas.ts:13-32` |
| Demand clusters | `scripts/generate_demand.py:30-44` |
| Sales shape (Poisson, weekday, festival, evening peak) | `scripts/generate_sales.py:35-82` |

### 9.2 Pure functions to port to TypeScript (keep the names; test against the same inputs)

| Function | Source |
| --- | --- |
| `distance_km`, `eta_minutes` | `app/modules/serviceability/service.py:28-34, 74-78` |
| Zone build | `app/modules/serviceability/service.py:81-104` |
| `due`, `bearing`, `one_load`, `route` | `app/modules/delivery/service.py:54-100` |
| `door_code` | `app/modules/orders/service.py:61-66` |
| `in_rescue`, `rescue_price` | `app/modules/catalogue/service.py:24-31` |
| Forecast models and WAPE | `app/modules/forecasting/service.py:103-129` |
| ROP and target | `app/modules/forecasting/service.py:73-74` |
| `_whole_cases` and the space cap | `app/modules/replenishment/service.py:73-76, 195-217` |
| `_offer_for` (substitutes) | `app/modules/pickpack/service.py:201-207` |
| `next_drop_slot`, the kg-to-units arithmetic | `app/modules/farms/service.py:143-149, 257-275` |
| `suggest_sites` | `app/modules/network_planning/service.py:63-103` |
| `draw_history` | `scripts/generate_sales.py:52-82` |
| Allocation (FEFO) | `app/modules/inventory/service.py:767-798` |
| Batch claim | `app/modules/pickpack/service.py:64-95` |
| Busy rule | `app/modules/fulfilment/service.py:86-98` |
| Hold | `app/modules/inventory/service.py:135-209` |

### 9.3 Tests to mirror

Pooling and routing: `tests/test_delivery.py:117-260`. Zones and opening a hub: `tests/test_open_hub.py`. Requests
weighting: `tests/test_service_requests.py:85`. The demo farm lot (tomato → 23 units of 500 g):
`tests/test_demo_supply.py:79`.

### 9.4 Actor templates

| Actor | Template |
| --- | --- |
| Picker loop and walking model | `scripts/simulate_orders.py:59-84` |
| Autopacker | `app/demo_hub.py:51-75` |
| Farm top-ups | `app/demo_supply.py:112-153` |
| Receiver call sequence | `scripts/hub_intake.py:39-78` |
| Walk cost | `scripts/compare_picking.py:29-32` |
| Velocity-weighted orders | `scripts/compare_slotting.py:27-37` |
| End-to-end storyline and timings | `scripts/record_demo.py` |

### 9.5 Live mode (optional)

- **Read:**
  - topology: `GET /v1/cities`, `/v1/stores`;
  - KPIs: `/v1/stores/{id}/kpis`, `/v1/dashboard/overview`, `/v1/stores/{id}/supply-kpis`,
    `/v1/stores/{id}/fulfilment-metrics`;
  - flow: `/v1/stores/{id}/dispatch`, `/v1/fulfilment-jobs?store_id=`, `/v1/stores/{id}/stock`;
  - network: `/v1/network-planning/heatmap`.
- **Subscribe:** `WS /v1/ws/events?store_id=N`, with the staff token as the first message.
- **Not exposed:** zone cells, agent positions, stop coordinates on staff endpoints.
- Full list: `research/parameters_geography_code.md` §6.

### 9.6 Look and feel

- **Colours:** `mobile/src/theme`.
- **Produce photos:** `mobile/assets/produce`. Eleven need credit (`mobile/ASSETS.md`); show a credits screen.
- **Network map:** H3 drawing in `web/network.js:44-80`.
- **Hub desk layout** for ideas: `web/index.html` (customer, picker, store side by side).

---

## 10. Acceptance tests

### 10.1 Determinism, invariants, performance

- The same seed and levers give byte-identical headless reports.
- **Invariants**, checked every simulated minute in tests:
  - on hand ≥ 0; reserved ≤ on hand;
  - bins never over capacity, except where the code allows a count to overfill;
  - every unit is in exactly one place: on the dock, in a bin, in a tote or bag, sold, or written off;
  - every order is in exactly one state;
  - ledger sums equal stock.
- One simulated day for all hubs runs headless in under 10 s. Seven days stay within memory. The UI keeps
  ≥ 30 fps on a laptop at 600×.

### 10.2 Baseline sanity (defaults, seed 42, a weekday)

Tune the assumptions in §8.3, not the code's rules, until the baseline is close to the targets. Record the values
reached in the report:

- order-to-packed p90 ≤ 120 s;
- fill rate ≥ 99%;
- stock-out rate ≤ 2% after 10:00;
- pooling factor ≥ 3 at peak;
- on-time ≥ 95%;
- QC rejection 2–6%;
- wastage ≤ 1–2%.

Packed-to-rider p90 ≤ 300 s is expected to **miss off-peak**. A lone order waits up to 10 minutes for company:
this is the code's built-in conflict between pooling and handover time (4.1). Report it; don't tune it away.

### 10.3 Directional tests

Each case is run against the baseline at seed 42, and the listed metrics must move the stated way during or right
after the lever.

| Case | Must go up | Must go down |
| --- | --- | --- |
| C1 no-shows | Stock-out rate, hold refusals | On hand, orders, pooling factor |
| C3 late farmers | Lots on dock 09:00–11:00, morning stock-outs | Morning orders |
| C4 bad batch | QC rejection rate | Accepted kg |
| C6 receiver shortage | Dock-to-stock time | — |
| C7 picker shortage | Order-to-packed p90, busy minutes, misses | Coverage |
| C8 batching off | Walk steps per order | — |
| C10 cold-room failure | Near-expiry units, write-offs, wastage, chilled stock-outs | — |
| C12 phantom stock | Empty-shelf events, refunds, counts | Fill rate, inventory accuracy |
| C13 hub closed | Misses, neighbours' backlog | Coverage |
| C14 festival | Orders, pooling factor, hold refusals | km per order |
| C15 slump | km per order, wastage | Pooling factor, vehicle load |
| C16 new area | Misses and requests at first; coverage after the hub opens | — |
| C17 payment outage | Expired holds, hold refusals | Conversion |
| C19 agent shortage | Packed-to-rider p90, bags waiting | On-time |
| C20 monsoon | Trip duration, failed deliveries | On-time |
| C22 slower pooling | Pooling factor | km per order, on-time |
| C23 forecast +40% | Days of cover, wastage | — |
| C25 truck delay | In transit | Transfers on time |
| C26 IT outage | Event relay lag, then backlog after | Orders during the outage |

---

## 11. Known gaps and quirks the simulator must respect (or label)

From `research/workflows_and_actors.md` §10 and the HLD comparison:

- **Odd but real behaviour:**
  - A `listed` lot never expires, and the slot is not checked at intake.
  - An order has no "picking" status and can be cancelled until packed.
  - A failed delivery's units stay sold.
  - Units are whole, and trim leaves stock.
- **Manual-only steps:** forecasts, slotting moves and truck dispatch happen only when a manager asks. In the
  simulator, run them on a schedule [ASSUMPTION: forecast nightly 21:00, slotting weekly, trucks daily 05:00] and
  say so on screen.
- **No travel in the code:** trucks, farmers and agents only have endpoints and timers. Their movement in 3D is the
  simulator's.
- **The build's targets are stricter than the HLD's:**

  | Metric | Build | HLD |
  | --- | --- | --- |
  | Fill rate | 99% | 97% |
  | Order prep | 120 s p90 | 5 min |
  | Wastage | 1% of value | Spoilage 5% of kg |
  | Picker rate | 100 items/h | 80 items/h |

  Show both.
- **HLD pooling is by slots and H3 resolution-8 cells; the build uses the count-or-wait rule and compass bearing.**
  Model the build's rule, and offer the HLD's as an alternative lever.
- **Not built, simulate and label:**
  - stock requests to farms;
  - the hub's half of a failed delivery and the locked-code release;
  - agent positions and an ETA;
  - a city-scale simulated day (DESIGN §8, which this simulator fulfils: report minutes order-to-door, orders per
    trip, km per order with and without pooling, units wasted, refusals, and the order rate at which pooling
    starts to pay).
- **The desk fault:** "Rider collected the bag" on a phone customer's order leaves the agent's trip stuck. If you
  show the desk, show this as a known fault.
