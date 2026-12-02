# JustInTimeFarm2Home: actors, connections and workflows

*Behaviour spec for a 3D simulator of the farm → hub → home network (farmers, customers, hub staff, delivery agents).
Read from the repository at `0a3211a` (main). The code is the authority: where a document says something else, the
code's behaviour is given and the difference is listed in section 10. Paths are relative to the repository root;
`file:function` names a function in that file; `app/modules/x/service.py` is shortened to `x.service` where it is
obvious.*

## Contents

0. Conventions
1. The loop in one picture
2. Actors and how they connect
3. The world to build (places, shelves, catalogue)
4. State machines (exact state names)
5. Workflows
   - 5.0 Signing in
   - 5.1 Farm supply
   - 5.2 Customer
   - 5.3 Fulfilment (picking and packing)
   - 5.4 Delivery
   - 5.5 Replenishment and inbound (dark-store flow), and the demo farms
   - 5.6 Inventory upkeep
   - 5.7 Growing the network
   - 5.8 The hub desk loop (dark-store prototype, end to end)
6. Timed jobs and other clocks
7. Events
8. Failure branches at a glance
9. Settings (names, defaults, staging values)
10. Gaps, quirks, and what the code leaves to the simulator

---

## 0. Conventions

- **One process, one database.** FastAPI app (`app/main.py`) with every module, PostgreSQL 16 + PostGIS. The timed
  jobs and the event relay run inside the same process; only one copy runs.
- **Guarded update.** Every state change is `UPDATE ... WHERE <state is what it should be>`; zero rows changed means
  another actor got there first, and the caller is answered with the state it found. For a simulator: when two
  actors race for the same thing (the last unit, the same order, the same agent, the same lot) exactly one wins and
  the other gets a refusal.
- **One transaction per request.** `events.publish` writes the event to `event_log` and runs every subscribed handler
  *in the publisher's transaction* (transactional outbox). If anything in the cascade raises, all of it rolls back,
  including the events.
- **Errors** are `{"error": {"code", "message", "details"}}`. `409` = valid but the current state forbids it, `422` =
  bad input, `404` = not found (also used for "someone else's"), `401/403` = login, role or wrong hub. Written below
  as `409 code`.
- **Idempotency-Key** header (optional) on: creating a listing, intake, every goods-receipt step, stock
  adjustments, opening a hub, applying a slotting plan (`app/idempotency.py:run_once`). A repeat returns the saved
  answer; the same key for a different body is `422 idempotency_key_reused`. A cart hold is idempotent by its
  `order_id` instead.
- **Time.** Stored times are UTC. Calendar dates (harvest, use-by, "today", rescue price, expiry write-off, drop
  slots) are India's: `app/clock.py:today()` = UTC + `LOCAL_UTC_OFFSET_MINUTES` (330). Sales statistics (forecast,
  slotting velocity, assortment) count UTC days.
- **Stock** is whole units. `stock_levels` (per hub and SKU: `qty_on_hand`, `qty_reserved`, `safety_buffer`,
  `reorder_point`, `target_stock`), `stock_items` (per hub, SKU, bin, batch: `qty`, `expiry_date`), `stock_ledger`
  (append-only, reason `receipt`, `sale`, `damage`, `expiry`, `theft`, `count`, `not_found` or `move`). Invariant:
  on hand = sum of bin quantities = sum of ledger deltas, and 0 ≤ reserved ≤ on hand. **ATP** (what a customer can
  buy) = `qty_on_hand − qty_reserved − safety_buffer`, never below 0. Only `app/modules/inventory/service.py` changes
  stock quantities.
- **"Store" in the code = hub.** The tables and paths still say `store`.

---

## 1. The loop in one picture

```text
  TIMED JOBS inside the API process (app/background.py), each its own loop:
  holds 30 s | expiry 1 h | stalled picks 60 s | trips 30 s (staging 10 s) | restock 15 min | demo farms 30 min | demo hub 10 s

  FARMER (phone)                        HUB DOCK (receiver)                         SHELVES (stock)
  POST /v1/farms ---------------------> farm kept if GPS accuracy <= 50 m
  POST /v1/listings ------------------> Listing[listed] at the nearest hub (<= 60 km, 5 tried) that has shelves of
                                        the item's zone and free kg; drop slot 06:00-09:00 IST       (listing.created)
  brings the lot ---------------------> POST /v1/listings/{id}/intake: weigh, grade A / B / C / reject
                                        Listing[received]; accepted kg -> whole units (+ trim)
                                        GoodsReceipt[open], units "on the dock", batch L<id>         (listing.received)
                                        GET putaway-tasks, POST putaway per portion --------------> StockItem in bin,
                                                                                         on_hand += n: ON SALE NOW
                                        POST close -> GoodsReceipt[closed]       (goods.received)  (stock.changed)
                                                                                                        |
  CUSTOMER (phone)                                                                ATP = on_hand - reserved - buffer
  GET /v1/serviceability -> H3 cell -> hub (none: miss saved; may "ask": POST /v1/service-requests)     |
  GET /v1/stores/{hub}/shop (next batch's grade, harvest, farm, use-by; last-day batch 30% off) <-------+
  POST /v1/reservations -> Reservation[held] for 10 min; reserved += n; whole cart or nothing
  GET /v1/reservations/{id}/bill every 20 s
  POST /v1/orders {hold, address, expected_total} -> Reservation[confirmed]  (order.paid) -> same transaction:
     Order[confirmed] + FulfilmentJob[created] + pick tasks oldest batch first, nearest bin; order priced by batch
     (dearer than shown: 409 price_changed, nothing paid). Cancel allowed while Order[confirmed].
         |
         v
  HUB FLOOR (picker; on staging the demo hub takes any order unclaimed for 45 s)
  GET /v1/pickers/{p}/next-batch -> Job[picking] (1 order; 3 totes A/B/C when >= 4 orders wait)
  walk bins in walk_seq order; POST /v1/pick-tasks/{t}/scans; empty bin: POST /v1/pick-tasks/{t}/short
     (moved to another bin, or dropped with a refund amount and a substitute offer; the bin gets a blind count)
  POST /v1/fulfilment-jobs/{j}/packed {crate slot} -> SALE: on_hand -= n, reserved -= n
     Job[packed], Reservation[fulfilled], Order[packed]          (stock.changed sale, fulfilment.state_changed)
         |  same transaction: delivery.form_trips  (also run when an agent comes on duty, a trip ends, and by timer)
         v
  DISPATCH RULE: a free on-duty agent at the hub AND (>= 4 packed orders waiting OR the oldest has waited 10 min;
     0.5 min on staging); a trip takes <= 6: the oldest + nearest by compass bearing; stops in the shortest order
     (every permutation); the agent free longest gets it
     -> Trip[assigned], TripStop[waiting], Order[pooled]; the customer now sees the 4-digit door code  (trip.formed)
         |
         v
  DELIVERY AGENT (phone; polls GET /v1/agent every 5 s)
  POST /v1/agent/trip/bags/{order}/load for each bag -> TripStop[loaded], Job[handed_over]
     last bag -> Trip[out], Order[out_for_delivery]                                                    (trip.left)
  at each door: POST /v1/agent/trip/stops/{order}/deliver {code}
     right -> TripStop[delivered], Order[delivered]; wrong -> 422 (5 wrong -> 409 code_locked, only "fail" left)
     or POST /v1/agent/trip/stops/{order}/fail {nobody_home | refused | not_found} -> TripStop[failed],
        Order[delivery_failed] (the bag rides back; the hub has no step for it)
  last stop -> Trip[done], agent free again -> form_trips at once                    (trip.done, maybe trip.formed)
         |
         v
  back at the hub. As ATP falls: farmers (or the demo farms every 30 min) refill produce through the same intake;
  packaged groceries are reordered from the mother hub (transfer order -> dispatch -> truck receipt), never produce.
```

---

## 2. Actors and how they connect

### 2.1 People

| Actor | Signs in | Guard in code | Screen | What they can do |
| --- | --- | --- | --- | --- |
| Customer | Email code (`POST /v1/auth/otp/request`, `/verify`); first sign-in creates the account | app user role `customer` (`auth.require_user_role`) | Phone app, `mobile/src/app/(customer)` | Choose a delivery point, ask for delivery, shop, hold, pay, track, cancel |
| Farmer | Email code; self sign-up | app user role `farmer` | Phone app, `mobile/src/app/farmer` | Register a farm, list a lot, withdraw it, see the hub's quality check and rejection rate |
| Delivery agent | Email code; account made by `POST /v1/admin/agents` (admin) or `POST /v1/admin/users` (ops), or by self sign-up when `AGENT_SELF_SIGNUP` is on (staging) | app user role `agent` | Phone app, `mobile/src/app/agent` | Choose a hub, go on or off duty, check bags out, deliver against the code, report a failed stop |
| Receiver (hub dock) | Staff password, user `receiver<hub id>` | staff role `receiver`, own hub (`auth.check_store`) | `web/intake.html?store=<id>` | See lots coming, weigh and grade, put away, close or cancel receipts, count bins |
| Picker / packer (hub floor) | `picker<hub id>` / `packer<hub id>` | staff `picker` or `packer`, own hub | `web/picker.html`, middle station of `web/index.html` | Claim orders, scan, report empty shelves, accept substitutes, pack; the desk's made-up-rider hand-over; pickers also count bins |
| Hub manager | `manager<hub id>` | staff `manager`, own hub | Right station of `web/index.html`; `/docs` | Cancel paid orders, adjust stock, safety buffers, reorder settings, run replenishment, dispatch transfer orders, run forecasts, apply slotting, change the assortment, approve counts, see dispatch, receive trucks |
| Ops (city-wide) | `ops` | staff `ops`, no hub (any hub) | `web/ops.html`, `web/network.html` | KPIs, live events, city overview, demand map, suggested sites, dispatch view, create app accounts |
| Admin / platform team | `admin` | staff `admin`: passes every role check, any hub | Network map "Open a hub here"; desk "Reset", "Release expired holds" | Open hubs, make agents, reset, demo supply now, sweeps, stock audit, audit log |
| Anonymous shopper (hub desk) | none | open endpoints | Left station of `web/index.html` | Hold and pay with no account: makes a pick job but no order record (section 5.8) |

App-user tokens and staff tokens never pass for each other (`auth.decode_staff_token`, `auth.current_user`). Staff
act only on their own hub (`403 wrong_store`); `ops` and `admin` have no hub and may act on any.

### 2.2 System actors

| Actor | Where | What it does |
| --- | --- | --- |
| Timed jobs | `app/background.py` | Seven loops (section 6): release expired holds, expiry write-off and near-expiry flags, stalled picks back to the queue, trips due by waiting, restocking, demo farms, demo hub |
| Event bus and relay | `app/events.py` | `publish` writes the outbox row and runs handlers in-transaction; `run_relay` sends unsent events every 0.2 s to the one sink, the hub screens' WebSocket (`dashboard.service:push_to_listeners`) |
| Demo farms (staging, `DEMO_SUPPLY`) | `app/demo_supply.py` | One account `demo-farms@farm2home.invalid` (nobody can sign in to it) owning 4 Bhilai and 3 Bangalore farms; brings lots through the ordinary intake to any hub nearly out of an item |
| Demo hub (staging, `DEMO_AUTOPACK`) | `app/demo_hub.py` | Picker id `demo-picker`: claims, scans and packs any order no person has claimed within 45 s, with the picker's own functions |
| Made-up riders | `app/modules/fulfilment/riders.py` | Stand-in for an external rider fleet, `R-11` to `R-15`: every packed job is assigned one; the desk hands the bag over to it; for customers' orders the delivery agent replaces it when loading the bag |
| Mother hub / warehouse (DC) | no code actor | Transfer orders are addressed to it (`Store.hub_name`, default "City Mother Hub"). "The truck has left" is a manager pressing dispatch; the truck's arrival is a goods receipt. No travel is modelled |
| Rate limiter, ATP cache | `app/rate_limit.py`, `app/cache.py` | ~20 calls/s per IP (burst 40) on open endpoints, then `429 rate_limited`; a 2-second cache of each hub's availability list, dropped on every stock write; holds never read it |

### 2.3 Who affects whom

| When this happens | It changes | Who notices, and how |
| --- | --- | --- |
| A farmer lists a lot | A `listed` lot assigned to a hub; that hub's free kg falls by the lot's weight | Receiver: `GET /v1/stores/{id}/expected-drops`. Other farmers: the hub may now be passed over (`409 no_hub_with_room`) |
| A receiver puts a portion away | `qty_on_hand` up, so ATP up | Customers: shop (cache ≤ 2 s); hub screens via `stock.changed`; demo farms stop topping up that item |
| A customer holds a cart | `qty_reserved` up, ATP down for everyone | Other customers: the item can vanish from lists, or their hold fails `409 insufficient_stock` |
| A hold is released or runs out | `qty_reserved` down | Other customers see the units again |
| A customer pays | Order `confirmed`, pick job `created` | Pickers' queue (demo hub after 45 s); with more than 5 unpacked jobs the hub turns `busy`: its zone shrinks to 70% of the radius and quotes 5 minutes more |
| A picker claims | Job `picking` | No other picker can claim it; the 5-minute stall clock runs |
| A picker finds a bin empty | Write-offs; the line moves bins or is dropped; a blind count of the bin opens | The customer's order loses units (refund amount computed) or takes a substitute; any counter at the hub sees a new count; ATP falls for all customers |
| A picker packs | Sale committed; bag waits in a crate slot; order `packed` | A trip may form in the same moment; the agent's phone sees it on its next 5 s poll; the customer sees Packed, then Pooled and the door code |
| A customer (or manager) cancels | Job `cancelled`, holds given back | The picker's next scan or pack is refused `409 job_not_picking`: put the items back |
| An agent comes on duty or finishes a trip | Agent free | Waiting bags may leave at once |
| An agent checks out the last bag | Trip `out`, its orders `out_for_delivery` | Customers' tracking screens |
| An agent enters the right code | Order `delivered` | Customer; after the last stop the agent is free again |
| The expiry job runs | Expired batches written off | Customers' ATP; a picker holding a line for those units finds the shelf empty or gets "this batch expired" |
| The replenishment job runs | Transfer order `created` | Manager dispatches; receiver receives the truck |
| A manager sets a safety buffer | ATP lowered | Customers |
| A manager applies the slotting plan | Batches moved between bins | Pickers' routes; where new deliveries go |
| A customer's address is outside every zone, or they ask for delivery | A miss or a request per H3 cell | Ops: demand map and suggested sites; admin may open a hub there, zones are rebuilt and customers re-routed |

---

## 3. The world to build

### 3.1 Cities and hubs (`app/seed.py`)

| City | Tier | Centre (lat, lng) | Built-up radius | Radius of a new hub |
| --- | --- | --- | --- | --- |
| `bangalore` | 1 | 12.9716, 77.5946 | 18 km | 2.0 km |
| `bhilai` | 2 | 21.1938, 81.3509 | 8 km | 3.0 km |

| Hub id | Name | City | Lat, lng | Delivery radius | Starts with |
| --- | --- | --- | --- | --- | --- |
| 1 | DS-01 Central | bangalore | 12.9716, 77.5946 | 3.0 km | The 16 groceries, 30 units each (batch `B-OPEN`), with planted cases: milk in two batches (`M-OLD` 6 units expiring tomorrow, `M-NEW` 24 in `C-01-04`) and a safety buffer of 2; bread 4 (below its reorder point); vanilla ice cream 1; a week of sales history |
| 2 | DS-02 North | bangalore | 13.0350, 77.5970 | 3.0 km | The groceries, 30 each, bananas 0 |
| 3 | BH-01 Civic Centre | bhilai | 21.1938, 81.3509 | 3.0 km | Empty: stock arrives from farms |
| 4 | BH-02 Nehru Nagar | bhilai | 21.2090, 81.3260 | 3.0 km | Empty |
| 5 | BH-03 Durg | bhilai | 21.1904, 81.2849 | 3.0 km | Empty |
| 6 | BH-04 IIT Bhilai | bhilai | 21.2400, 81.3170 | 3.0 km | Empty (the demo hub, 0.5 km from the campus) |

Hubs 3 to 6 exist only with `DEMO_HUBS` on (staging). Every hub has `capacity_kg` 5000 (kg of produce on its
shelves plus lots on their way), `status` `open`, and four staff logins (`picker<id>`, `packer<id>`, `receiver<id>`,
`manager<id>`); `ops` and `admin` are city-wide. Grocery stock levels start with `reorder_point` 10 and
`target_stock` 40.

### 3.2 Delivery zones

- H3 hexagons at resolution 9 (`H3_RESOLUTION`; about 0.1 km², edge about 0.2 km). `serviceability.service:rebuild_zones`
  gives each cell whose centre lies within a hub's radius to that hub; where two hubs reach a cell, the nearer wins.
  Rebuilt when a hub opens.
- A `busy` hub serves only cells within `BUSY_RADIUS_FACTOR` (0.7) × its radius; a `closed` hub serves none.
- In Bhilai, Civic Centre, Supela, Nehru Nagar, Smriti Nagar, Durg Station Road and IIT Bhilai are served; Risali
  and Kumhari are not (the demo's "ask for delivery" case).

### 3.3 Inside a hub

Every hub gets the same shelves (`serviceability.service:make_bins`; capacity from `BIN_CAPACITY`):

| Bins | Codes | Zone | `walk_seq` | Capacity (units) |
| --- | --- | --- | --- | --- |
| 12 | `A-01-01` to `A-03-04` (3 racks × 4 shelves) | ambient | 1 to 12 | 200 each |
| 4 | `C-01-01` to `C-01-04` | chilled | 13 to 16 | 150 each |
| 2 | `F-01-01`, `F-01-02` | frozen | 17, 18 | 100 each |

- `walk_seq` 1 is nearest the packing desk. A pick list is walked in `walk_seq` order; the repository's walking
  model (`scripts/compare_picking.py`) is "out to the furthest bin needed and back": 2 × the highest `walk_seq`.
- **The dock** is not a place in the database: units "on the dock" are goods-receipt lines scanned but not yet put
  away (`qty_scanned − qty_put_away`). They are not stock and cannot be sold.
- **Crate slots** are free-text labels (≤ 20 characters) where a packed bag waits. The screens default to `S-01`
  and count up; the demo hub uses `S-01` to `S-24`, taking the first one no packed bag at that hub occupies.
- **Totes** `A`, `B`, `C`: one per order when a picker takes a batch.
- Produce goes to the bins of its storage zone (most produce is chilled; onion, potato and banana are ambient).

### 3.4 Catalogue

Produce (`seed.PRODUCE`; added with `DEMO_PRODUCE`). Farmers list kilograms of an item; customers buy units. A unit's
SKU is named "Tomato, 500 g", its category is the item's name (a substitute is offered only within a category), one
unit per case.

| Item | Family | Storage | Shelf life from harvest | Units: label, grams, price (₹) |
| --- | --- | --- | --- | --- |
| Tomato | vegetables | chilled | 5 days | 500 g, 500, 24; 1 kg, 1000, 45 |
| Onion | vegetables | ambient | 30 | 1 kg, 1000, 38 |
| Potato | vegetables | ambient | 30 | 1 kg, 1000, 32 |
| Carrot | vegetables | chilled | 10 | 500 g, 500, 30 |
| Cauliflower | vegetables | chilled | 5 | 1 piece (400-600 g), 500, 35 |
| Okra | vegetables | chilled | 4 | 250 g, 250, 20 |
| Brinjal | vegetables | chilled | 6 | 500 g, 500, 28 |
| Green chilli | vegetables | chilled | 7 | 100 g, 100, 12 |
| Spinach | leafy | chilled | 2 | 250 g, 250, 22 |
| Coriander | herbs | chilled | 3 | 1 bunch (about 100 g), 100, 15 |
| Banana | fruits | ambient | 5 | 6 pieces (about 600 g), 600, 42 |
| Guava | fruits | chilled | 5 | 500 g, 500, 48 |

Groceries (`seed.SKUS`; the dark-store prototype's, stocked only at the Bangalore hubs):

| SKU | Category | Storage | Shelf life | Price (₹) | Case |
| --- | --- | --- | --- | --- | --- |
| Toned milk 500 ml | Milk | chilled | 3 | 28 | 12 |
| Curd 400 g | Curd | chilled | 7 | 35 | 12 |
| Paneer 200 g | Paneer | chilled | 10 | 90 | 10 |
| White bread 400 g | Bakery | ambient | 4 | 45 | 10 |
| Eggs (pack of 6) | Eggs | ambient | 14 | 60 | 6 |
| Bananas (6 pcs) | Fruits | ambient | 4 | 40 | 6 |
| Basmati rice 1 kg | Rice | ambient | 365 | 140 | 10 |
| Wheat atta 5 kg | Flour | ambient | 120 | 245 | 4 |
| Sugar 1 kg | Sugar | ambient | 365 | 48 | 10 |
| Tea 250 g | Beverages | ambient | 365 | 130 | 12 |
| Instant noodles (pack of 4) | Noodles | ambient | 240 | 56 | 12 |
| Potato chips 90 g | Chips | ambient | 120 | 30 | 24 |
| Sunflower oil 1 L | Oil | ambient | 270 | 155 | 12 |
| Vanilla ice cream 500 ml | Frozen | frozen | 180 | 120 | 6 |
| Frozen green peas 500 g | Frozen | frozen | 270 | 95 | 10 |
| Bath soap (pack of 3) | Personal care | ambient | 730 | 99 | 12 |

A hub "carries" a SKU when it has a `stock_levels` row: groceries from the seed or the assortment; a produce unit
from its first receipt at that hub.

### 3.5 Demo farms, their lots, and customers' places

Demo farms (`demo_supply.FARMS`): Bhilai: Patan Road Farm (21.105, 81.420), Utai Vegetable Growers (21.118, 81.381),
Dhamdha Orchard (21.330, 81.335), Ahiwara Greens (21.300, 81.405). Bangalore: Devanahalli Fields (13.230, 77.700),
Hoskote Vegetable Growers (13.070, 77.790), Kanakapura Orchard (12.700, 77.450). The farm for a lot is
`farms[(hub id + item index) % number of farms]`.

A demo lot (`demo_supply.LOTS`: kg brought, kg turned away, grade, days since harvest): Tomato 12, 0.5, A, 0; Onion
15, 0.3, A, 1; Potato 15, 0.4, A, 2; Carrot 8, 0.2, A, 0; Cauliflower 9, 0.5, B, 0; Okra 4, 0.1, A, 0; Brinjal 6,
0.2, A, 0; Green chilli 2, 0, A, 0; Spinach 4, 0.1, A, 1 (a day old, so it is always in its last day: the rescue
price to show); Coriander 2, 0, A, 0; Banana 9, 0.6, A, 0; Guava 6, 0.3, B, 0. The farm asks `FARM_SHARE_OF_PRICE`
(0.55) of the selling price per kg.

Customers' preset places in the app (`mobile/src/features/location/presetAreas.ts`): Bhilai: IIT Bhilai (21.2444,
81.3176), Civic Centre (21.1938, 81.3509), Supela (21.207, 81.344), Nehru Nagar (21.209, 81.326), Smriti Nagar
(21.219, 81.318), Risali (21.165, 81.34), Durg Station Road (21.1904, 81.2849), Kumhari (21.266, 81.519).
Bangalore: MG Road, Indiranagar, Koramangala, HSR Layout, Hebbal, Whitefield. A phone GPS fix works too.

### 3.6 Distances and times the code uses

- Straight lines only: haversine (`serviceability.service:distance_km`) and PostGIS `ST_Distance` (nearest hub,
  hubs within reach). No road service is called.
- A trip's length = the shortest round trip hub → stops → hub in straight lines × `ROAD_FACTOR` (1.7).
- The customer's promised time (`serviceability.service:eta_minutes`) = ceil(`PACK_MINUTES` 2 + km × `MINUTES_PER_KM`
  3, + `BUSY_PENALTY_MINUTES` 5 if the hub is busy), km measured from the hub to the centre of the customer's cell.
  An order's own `eta_minutes` is always null (not built).
- **Not in the code, so the simulator must choose:** walking speed, scan time, packing time, driving speed, the
  farmer's and the truck's travel times. Reference points measured in `docs/DESIGN.md` 1.2 (Amazon Location, not
  used by the code): hub to Supela 2.6 km by road, 6.6 min by car; a farm 14.6 km away in a straight line is 19.5
  km and 32 min by scooter; in Bhilai roads are 1.6 to 1.9 × the straight line. `scripts/simulate_orders.py` models
  walking as `--step` seconds per `walk_seq` step (0.05 s, compressed).

---

## 4. State machines (exact state names)

| Thing (table.column) | States and transitions | Moved by |
| --- | --- | --- |
| Listing (`listings.status`) | `listed` → `received` (intake, any grade including `reject`) or `cancelled` (farmer, only from `listed`). Nothing expires a `listed` lot | `farms.service:intake`, `cancel_listing` |
| Quality check (`quality_checks.grade`) | `A`, `B`, `C` or `reject`; weights `received_g`, `accepted_g`, `rejected_g`, `trim_g`; `batch_no` = `L<listing id>` | `farms.service:intake` |
| Goods receipt (`goods_receipts.status`) | `open` → `closed`, or `open` → `cancelled` (nothing put away). Line counters: `qty_scanned` (good, on the dock until put away), `qty_damaged`, `qty_rejected`, `qty_put_away`; at closing, `sent_back` = scanned − put away | `inbound.service` |
| Hold (`reservations.status`) | `held` → `confirmed` (paid) → `fulfilled` (packed); `held` → `released` (given back) or `expired` (ran out); `confirmed` → `cancelled` (paid order cancelled before packing) | `inventory.service:reserve`, `confirm`, `release`, `sweep_expired`; `fulfilment.service:cancel`; `pickpack.service:pack` |
| Pick job (`fulfilment_jobs.state`) | `created` → `picking` (claimed) → `packed` → `handed_over` (made-up rider at the desk, or the agent loading the bag); `created` or `picking` → `cancelled` (cancel, or packed with nothing picked); `picking` → `created` (stalled with an empty tote) | `fulfilment.service`, `pickpack.service`, `fulfilment.riders` |
| Pick task (`pick_tasks.status`) | `pending` → `picked` (`scanned_qty` = `qty`), `short` (dropped), `reallocated` (sent to other bins as new `pending` tasks) or `cancelled` (job cancelled); `short` → `substituted` (customer took a substitute). Tasks are also born `short` (no stock at job creation) and `picked` (the found part of a short line) | `fulfilment.service:add_pick_tasks`, `pickpack.service:scan`, `report_short`, `substitute`, `fulfilment.service:cancel` |
| Rider (`rider_assignments.status`) | `assigned` → `arrived` → `collected` (arrival is recorded at hand-over if skipped). An agent's load sets `rider_id` = `agent-<user id>` and `collected` directly | `fulfilment.riders` |
| Customer order (`orders.status`) | `confirmed` → `packed` → `pooled` → `out_for_delivery` → `delivered` or `delivery_failed`; `confirmed` → `cancelled`. The timeline (`order_events.status`) also has `placed`, written with `confirmed` at the same moment. There is no "picking" status: an order being picked is still `confirmed` and still cancellable | `orders.service:on_order_paid`, `on_job_state`, `move`; `delivery.service` |
| Trip (`trips.status`) | `assigned` (bags at the hub) → `out` (every bag checked out) → `done` (every stop delivered or failed) | `delivery.service:form_trips`, `load_bag`, `_end_stop` |
| Trip stop (`trip_stops.status`) | `waiting` → `loaded` → `delivered` or `failed` (`failed_reason` `nobody_home`, `refused` or `not_found`); `code_tries` counts wrong codes, 0 to 5 | `delivery.service` |
| Agent (`agent_profiles`) | off duty (`on_duty` false, `free_since` null) → free (`on_duty` true, `free_since` = when) → busy (`free_since` null, a trip `assigned` or `out`) → free again when the trip is `done` | `delivery.service:set_duty`, `_claim_free_agent`, `_end_stop` |
| Transfer order (`transfer_orders.status`) | `created` → `dispatched` → `received` | `replenishment.service:run`, `dispatch`; `inbound.service:close_receipt` |
| Cycle count (`cycle_counts.status`) | `open` → `submitted` → `approved` or `rejected`; a small difference goes `open` → `submitted` → `approved` in the same request. `reason` `manual` or `not_found` | `inventory.counts` |
| Hub (`stores.status`) | `open` ⇄ `busy` (more than 5 jobs `created` or `picking`); `closed` exists but no code sets it | `fulfilment.service:refresh_store_load` |
| Bin zone (`bins.zone`) | `ambient`, `chilled`, `frozen` (a SKU may only go into its own zone) | — |
| Sign-in code (`login_codes`) | `used_at` null (live) → set when used, replaced by a newer code, or created void; dead after 10 min or 5 tries | `accounts.service` |

---

## 5. Workflows

Each step gives: who, the endpoint, the function, what changes, events, refusals, timers, and who else it touches.

### 5.0 Signing in

**App users (customer, farmer, agent).**

1. `POST /v1/auth/otp/request` {email, role} → `accounts.service:request_code`. One request per address at a time
   (advisory lock). Refused `429 too_soon` within `OTP_RESEND_SECONDS` (60) of the last code, `429 too_many_codes`
   past `OTP_MAX_PER_HOUR` (5; staging 15), `422 bad_email` (also any `.invalid` address). A six-digit code is
   emailed after the answer (`EMAIL_BACKEND` `log` or `ses`). Customers and farmers may sign up by signing in; an
   unknown address asking to be an `agent` gets the same answer and no code, unless `AGENT_SELF_SIGNUP` is on.
2. `POST /v1/auth/otp/verify` {email, code} → `accounts.service:verify_code`. `401 bad_code`; `429 too_many_attempts`
   after `OTP_MAX_ATTEMPTS` (5); a code lives `OTP_TTL_MINUTES` (10). The first sign-in creates the `users` row with
   the role asked for. Answer: access token (`USER_TOKEN_MINUTES` 60) and refresh token (`REFRESH_TOKEN_DAYS` 30,
   single use; a reused one ends every session of that user). `POST /v1/auth/refresh`, `/v1/auth/logout`,
   `GET`/`PATCH /v1/me` (name, phone, city). The role picks the app's home screen.

**Staff.** `POST /v1/auth/login` {username, password} → `auth.login` → token (`TOKEN_MINUTES` 30) carrying role and
hub; `401 bad_credentials`. The hub pages log in as the seeded user of the hub chosen in their menu, with the one
staff password per environment (`web/staff-login.js`).

### 5.1 Farm supply

Actors: farmer, receiver (or manager), shelves, customers (indirectly). Module order: `farms` → `inbound` →
`slotting`, `inventory`.

**F1. Register a farm** (farmer). `POST /v1/farms` {name, lat, lng, accuracy_m?, area_acres?} →
`farms.service:create_farm`. A phone fix less sure than `FARM_LOCATION_MAX_ACCURACY_M` (50 m) is refused
`422 location_too_rough` {accuracy_m, needed_m}; a pin placed by hand sends no accuracy and is kept. The answer
shows the nearest hub within `HUB_SEARCH_KM` (60 km) and the farm's 30-day rejection rate. `GET /v1/farms` lists
them. No event.

**F2. List a lot; the hub and the drop slot are chosen** (farmer). `POST /v1/listings` {farm_id, item_id, qty_kg,
price_per_kg, harvest_date}, optional `Idempotency-Key` → `run_once` (scope `listing:<user id>`) →
`farms.service:create_listing`:

1. The farm must be the caller's (`404`), the item must exist (`404`), 0 < qty_kg ≤ `LISTING_MAX_KG` (2000; else
   `422` validation).
2. Harvest more than `LISTING_MAX_DAYS_AHEAD` (7) days away: `422 too_far_ahead`.
3. Drop slot (`farms.service:next_drop_slot`): the next 06:00 (`INTAKE_START_HOUR`) to 09:00 (`INTAKE_HOURS` 3)
   window in India's time that has not started yet and is not before the harvest date; stored in UTC.
4. Shelf life at the drop: `shelf_life_days − (drop date − harvest date)`. Below `MIN_REMAINING_SHELF_LIFE` (0.5) ×
   shelf life: `422 too_old` {days_left_at_drop, shelf_life_days}.
5. Hub (`farms.service:choose_hub`): the `HUB_CANDIDATES` (5) nearest hubs that are not `closed` within 60 km of
   the farm (PostGIS, nearest first). A hub is passed over with a reason if it has no bin of the item's zone ("no
   chilled shelves") or its free capacity, `capacity_kg` − (kg of produce on its shelves + kg of `listed` lots
   assigned to it), is below the lot ("room for X kg only"). None left: `409 no_hub_with_room` {hubs: [{store,
   reason}]} (the app lists the reasons).
6. `Listing` `listed` with `store_id`, `drop_from`, `drop_until`. Event `listing.created` {listing_id, item, qty_kg,
   farm, drop_from} (no subscriber; shown on that hub's live feed). Answer includes `hub_distance_km`.

Touches: the receiver (the lot appears in expected drops), the hub's capacity for every later farmer.
The farmer's app polls `GET /v1/listings` every 15 s while any lot is `listed`.

**F3. Withdraw a lot** (farmer). `POST /v1/listings/{listing_id}/cancel` → `farms.service:cancel_listing`: guarded
`listed` → `cancelled`, which gives the hub its room back. `409 not_cancellable` once received; cancelling a
cancelled lot again returns it.

**F4. The hub sees what is coming** (receiver, manager, ops). `GET /v1/stores/{id}/expected-drops` →
`farms.service:expected_drops`: `listed` lots, soonest slot first, with the farmer's name and phone and the farm's
30-day rejection rate. `GET /v1/stores/{id}/lots-on-dock` → `lots_on_dock`: lots weighed here whose receipt is still
`open` (an interrupted putaway). The intake page shows both.

**F5. Arrival, weighing, grading, kg → units** (receiver or manager, own hub). The drop slot is not checked: a lot
may be taken in at any time. `POST /v1/listings/{listing_id}/intake` {received_kg, rejected_kg, grade, remarks?,
packs?}, `Idempotency-Key` (the page sends one per weighing) → `run_once` (scope `intake:<listing id>`) →
`farms.service:intake`:

1. Guarded `listed` → `received`; a second receiver at the same moment, or a lot already received or cancelled:
   `409 not_listed`.
2. More than the listed weight + `INTAKE_OVER_TOLERANCE` (10%): `422 more_than_listed` (whole request undone).
3. Grade `reject` turns the whole lot away (rejected = received). Rejected > received, or nothing accepted on a
   non-reject grade: `422 bad_weights`.
4. Accepted grams = received − rejected. Packing (`farms.service:_units`): without `packs`, all of it into the
   item's smallest unit (`units = accepted // unit_grams`); with `packs` [{sku_id, units}], each must be a unit of
   this item (`422 wrong_unit`) and together fit the weight (`422 packs_exceed_weight`). No unit defined:
   `409 no_unit`. The remainder is `trim_g`, recorded and not stocked.
5. If anything is packed: `inbound.service:open_receipt` (a goods receipt with no transfer order) and, per unit SKU,
   `inbound.service:scan` with batch `L<listing id>` and use-by = harvest date + shelf life. A batch with less than
   half its shelf life left today is recorded as `rejected` on the receipt and never stocked; `409
   batch_expiry_mismatch` if the batch number exists here with another date.
6. `QualityCheck` saved (grade, weights, trim, remarks, `checked_by`, `receipt_id`). Event `listing.received`
   {listing_id, item, grade, accepted_kg, rejected_kg, receipt_id} (no subscriber).
7. Answer: the listing with its quality check, `shortfall_kg` (listed − received), what was packed, and the receipt
   (null when rejected or too little to fill one unit).

Touches: the farmer (sees grade, weights and remarks on the listing; rejection rate). Nothing is on sale yet.

**F6. Putaway, portion by portion** (receiver). `GET /v1/goods-receipts/{receipt_id}/putaway-tasks` →
`inbound.service:putaway_tasks` → `slotting.service:place`: the SKU's planned home bin first (fastest sellers of the
last 14 days nearest the desk), then bins already holding the SKU (nearest first), then the emptiest bins of its
zone, never past capacity. A line that cannot be placed comes back with `bin_code` null and a `problem` (no bin of
that zone, not enough room, or the batch number clashes). Then `POST /v1/goods-receipts/{receipt_id}/putaway`
{sku_id, batch_no, bin_code, qty}, `Idempotency-Key` → `inbound.service:put_away` → `inventory.service:receive`:
`stock_items` row up, `qty_on_hand` up, ledger `receipt` (reference `grn:<receipt id>`), event `stock.changed`
cause `receipt`. **The units are on sale the moment this commits.** Refusals: `422 not_scanned`, `422 too_many`
(more than on the dock), `422 bad_bin`, `422 wrong_zone`, `409 bin_full` (checked before and after writing),
`409 batch_expiry_mismatch`, `409 receipt_closed`. The page fetches the tasks again after every portion (each
putaway changes where the next fits).

**F7. Close** (receiver). `POST /v1/goods-receipts/{receipt_id}/close?send_back=false` →
`inbound.service:close_receipt`: `409 still_on_dock` while good units wait, unless `send_back=true` (they go back
with the farmer and are never stocked); `409 nothing_scanned`; `409 receipt_closed`. Receipt `closed`, report per
SKU (received, damaged, rejected, sent back). Event `goods.received` {receipt_id, transfer_order_id null, lines,
discrepancies}. A receipt opened by mistake: `POST .../cancel` → `cancelled` (`409 already_put_away`).

**F8. Rejection, in three places.** (a) Grade `reject`: the lot is `received`, nothing packed, no receipt.
(b) Part of the lot: `rejected_kg` at the scale. (c) At the dock: units whose batch has less than half its life
left are `rejected` on the receipt line. The farm's rejection rate = rejected kg / received kg over 30 days
(`farms.service:rejection_rate`), shown to the farmer and to the receiver beside each expected lot.

**F9. Demo farms** (staging) bring lots through F5 to F7 without a farmer: see 5.5, R6.

### 5.2 Customer

Actors: customer, hub (stock), picker (via the job), agent (via the order). The hold endpoints need no login (the
hub desk uses them); orders need a customer.

**C1. Where to deliver.** The app takes a GPS fix or a preset area. `GET /v1/serviceability?lat=&lng=` (open,
rate-limited) → `serviceability.service:check`: the point's H3 cell → its `store_zones` row → the hub, if it is not
`closed` and, when `busy`, the cell is within 0.7 × radius. Served: {serviceable true, store_id, store, status,
distance_km (to the cell's centre), eta_minutes, h3_cell}. Not served: a `serviceability_misses` row (cell and time
only, never the point), and {serviceable false, nearest_store, nearest_distance_km, h3_cell}.

**C2. Ask for delivery** (where nobody serves). `POST /v1/service-requests` {lat, lng, label} (customer) →
`serviceability.service:request_service`: one row per customer and cell (asking again changes nothing),
`409 already_served` if a hub serves the cell now. Answer: `new`, `others_nearby` (other customers who asked
within `SERVICE_REQUEST_NEARBY_RINGS` 3 rings, about 1 km), nearest hub. Planning counts a request as
`SERVICE_REQUEST_WEIGHT` (5) turned-away lookups (5.7).

**C3. The shop.** `GET /v1/stores/{hub}/shop` (open) → `catalogue.service:shop` (read-only; reads
`inventory.service:availability`, the whole-hub list cached `ATP_CACHE_SECONDS` 2 s). Per SKU: price, `atp`, and
`batch` = the batch the next order would be picked from (earliest use-by with units no unpacked order is waiting
for): batch_no, use_by, units, and for a farm lot the harvest date, grade and farm (joined from `L<listing id>`).
`rescue` {price, units} when free units in their last day exist: `(use-by − today) ≤ RESCUE_WITHIN_DAYS` (1) at
`RESCUE_DISCOUNT` (30%) off, whole rupees, never under ₹1. The phone reuses the list for up to 20 s before asking
again (`staleTime`), and asks again after any hold, release or order; the hub desk uses
`GET /v1/stores/{id}/availability` every 5 s and hides items with ATP 0. The cart lives on the phone only.

**C4. Hold the cart.** `POST /v1/reservations` {order_id, store_id, lines [{sku_id, qty ≤ 1000}], h3_cell} (open,
rate-limited). The client makes the order id (phone `F2H-XXXXXXXX`, desk `ORD-…`). →
`inventory.service:reserve`: one guarded `UPDATE` per SKU, `qty_on_hand − qty_reserved − safety_buffer ≥ qty` →
`qty_reserved += qty`. Any line short: everything rolled back, `409 insufficient_stock` {lines [{sku_id, requested,
available}]}, nothing held. The same order id with the same lines returns the first hold; with anything else
`409 order_id_reused`. `Reservation` `held`, `expires_at` = now + `RESERVATION_TTL_MINUTES` (10). Event
`stock.changed` cause `reserved` per SKU (replenishment may then raise `stock.low`). The phone shows a 10-minute
countdown. Changing the cart, changing hub or signing out releases the hold: `DELETE /v1/reservations/{id}` →
`inventory.service:release` → `released`, `stock.changed` cause `released` (`409 already_paid` if it was paid).
The sweeper releases a hold that ran out (section 6) → `expired`.

**C5. The bill.** `GET /v1/reservations/{id}/bill` (customer; the checkout asks every 20 s) →
`orders.service:bill` → `_lines_if_paid_now`: asks `inventory.service:allocate` which units would be picked now
(oldest batch first) and prices units from a batch in its last day at the rescue price. `409 not_held`,
`409 hold_expired`, `404` for someone else's.

**C6. Pay and become an order.** `POST /v1/orders` {hold_id, address {label, line, landmark?, lat, lng},
expected_total} (customer) → `orders.service:place`:

1. An order for this hold exists: return it (safe to repeat; someone else's: `404`).
2. The hold was paid with no order (at the desk): `409 already_paid`.
3. The address's H3 cell must belong to the hold's hub: `422 address_outside_zone` {store_id, serving_store_id}.
4. Payment is a stand-in: nothing is charged. `inventory.service:confirm`: hold past its time → released as
   `expired` and `409 hold_expired`; not `held` → `409 not_held`; guarded `held` → `confirmed`; event `order.paid`.
   In the same transaction:
   - `orders.service:on_order_paid` (subscribed first): `Order` `confirmed`, `payment` `stand_in`,
     `delivery_fee` 0, lines at full price, timeline `placed` and `confirmed`.
   - `fulfilment.service:on_order_paid` → `create_job`: `FulfilmentJob` `created`; per line
     `fulfilment.service:add_pick_tasks` → `inventory.service:allocate` (earliest use-by first, then nearest bin;
     never an expired batch; skips units promised to other unpacked jobs) → `pending` tasks. Units not found → a
     `short` task, `inventory.service:unreserve`, event `order.line_dropped` → `orders.service:on_line_dropped`
     (the dearer units leave the order first). Tasks numbered in walking order. Event `fulfilment.state_changed`
     `created` → `orders.service:on_job_state` → `_price_by_batch` (each unit priced by the batch it was
     allocated from) → `_refuse_a_dearer_bill`. Then `refresh_store_load` (maybe `busy`, event
     `store.status_changed`).
5. **Price rose before payment.** If the priced order costs more than `expected_total` (+ ₹0.005):
   `409 price_changed` with the new bill; the whole transaction (order, job, confirmation) is undone and the hold
   stays `held`. It happens when two customers hold the last rescue-price units and the other paid first. The app
   reloads the bill and the customer taps Pay again or leaves. Cheaper than shown is accepted as it is.
6. Commit. Answer: the order view.

Touches: the pickers' queue at that hub (and the demo hub after 45 s), the ops screens (events), planning (the
hold's `h3_cell` now counts as a paid order on the map).

**C7. Track.** `GET /v1/orders/{id}` (every 3 s until `delivered`, `cancelled` or `delivery_failed`) and
`GET /v1/orders` (every 5 s while any order is open) → `orders.service:view`: status and timeline, hub, lines,
totals, `delivery_code` (only while `pooled` or `out_for_delivery`), `pooled_with` (other orders on the trip),
`agent_name`, `eta_minutes` (always null), `can_cancel` (only `confirmed`).

**C8. Cancel.** `POST /v1/orders/{order_id}/cancel` → `orders.service:cancel`: only while `confirmed`, i.e. until
packed (`409 too_late` after; a cancelled order returns as it is) → `fulfilment.service:cancel(job, "customer")`:
guarded `created` or `picking` → `cancelled` (`409 too_late` if the hub packed it a moment ago); every `pending` or
`picked` task gives its hold back and becomes `cancelled`; hold `cancelled`. Events: `stock.changed` cause
`cancelled` per SKU; `fulfilment.state_changed` `cancelled` → order `cancelled`; `order.cancelled` {reason,
refund_amount}. Units already in a tote never left the books: the picker's next action is refused
`409 job_not_picking` and the screen says to put them back on the shelves.

**Hub desk variant (no account).** Hold as C4, then `POST /v1/reservations/{id}/confirm` (open) →
`inventory.service:confirm`: `order.paid` with no customer being placed, so a pick job and no order. Cancelling
needs a manager: `POST /v1/fulfilment-jobs/{job_id}/cancel` {reason} → `fulfilment.service:cancel`. See 5.8.

### 5.3 Fulfilment (picking and packing)

Actors: picker or packer (same endpoints), the demo hub, customers (their orders follow), agents (packing forms
trips).

**P1. A job is created** with the payment (C6, step 4). The queue at a hub = its jobs in `created`, oldest first
(`created_at`, then id).

**P2. The picker asks for work.** `GET /v1/pickers/{picker_id}/next-batch?store_id=` (picker or packer, own hub) →
`pickpack.service:next_batch`. A picker who still has orders `picking` gets those back (tote letters filled in).
Otherwise, with ≥ `BATCH_PICK_BACKLOG` (4) waiting, it claims the oldest up to `BATCH_SIZE` (3), totes `A`, `B`,
`C`; with fewer, one. Each claim is `pickpack.service:_claim`: guarded `created` → `picking` with `picker_id`,
`picking_at`, `last_activity_at`, `tote`; a lost race just tries the next oldest. Event `fulfilment.state_changed`
`picking` (orders ignore it; the order stays `confirmed`). Empty queue: `{"jobs": []}`. The one-order variant is
`GET /v1/pickers/{picker_id}/next-task` → `next_job`.

**P3. The route.** `pickpack.service:batch_view` returns `totes` {letter: order} and `route`: every `pending` line of
every order in the walk, sorted by bin `walk_seq`, then tote, then task. Each line names the bin, SKU, barcode,
quantity, batch and use-by.

**P4. Scan.** `POST /v1/pick-tasks/{task_id}/scans` {barcode, qty (default 1, one beep; or the rest of the line),
picker_id} → `pickpack.service:scan`. First `fulfilment.service:hold_if_picking` (guarded; also refreshes
`last_activity_at` on every order of the picker's walk): `409 job_not_picking` (cancelled or sent back to the
queue), `409 not_your_order` (it went to another picker), `409 task_closed`. Then:
- wrong barcode → `200 {match: false, "Wrong item…"}`, nothing counted;
- the line's batch has passed its use-by → `{match: false, "This batch expired… press Not on shelf"}`;
- more units than the line still needs → `{match: false, "Too many…"}`;
- otherwise guarded `scanned_qty += qty`; at `qty` the task is `picked`. No event (metric `scans_total`).

**P5. Not on shelf / short pick.** `POST /v1/pick-tasks/{task_id}/short` {found?, picker_id} →
`pickpack.service:report_short` (`found` defaults to the units already scanned; `409 found_below_scanned`,
`409 nothing_missing`):
1. The found units become a separate `picked` task; this task keeps only the missing units.
2. `inventory.service:write_off_missing`: those units leave the count (ledger `not_found`; never units already in a
   tote).
3. Spare units elsewhere (on hand − others' holds) → `inventory.service:allocate` excluding this bin → new `pending`
   tasks, this task `reallocated`.
4. Not found anywhere → a `short` task, `unreserve`, event `order.line_dropped` {sku_id, qty, refund_amount} →
   `orders.service:on_line_dropped` takes the units off the order and its total.
5. `inventory.service:write_off_unpromised`: every other unit of that SKU in the empty bin that no unpacked order is
   waiting for is written off too (`not_found`), so customers stop being sold what is not there.
6. `pickpack.service:find_substitute` → `substitute_offer`: same category, a customer could buy that many (ATP),
   no dearer than the missing item, nearest in price; or null. Nothing is held for the offer.
7. Walking order renumbered; event `stock.changed` cause `not_found` with `bin_id` →
   `inventory.counts:count_bin_found_short` opens a blind count of the bin (reason `not_found`, by `system`), or
   adds the SKU to one already open; replenishment may raise `stock.low`.

**P6. Substitute** (in the demo the picker answers for the customer; declining is only on the screen, no call).
`POST /v1/fulfilment-jobs/{job_id}/substitutions` {dropped_sku_id, substitute_sku_id, qty, picker_id} →
`pickpack.service:substitute`: `409 job_not_picking`, `409 not_your_order`, `409 not_dropped` (more than this order
dropped), `409 not_offered` {offered} (only the item on offer now, for that many units or more). →
`inventory.service:swap_line`: the substitute is held with the same guarded update (`409 insufficient_stock` if it
sold out meanwhile; nothing changes), the hold's lines rewritten, `stock.changed` cause `substituted`. The dropped
tasks become `substituted`; event `order.line_substituted` {charge_amount} → `orders.service:on_line_substituted`
adds the line at that price. New `pending` tasks for the substitute (units it cannot find are dropped again, with
their own `order.line_dropped`).

**P7. Pack.** `POST /v1/fulfilment-jobs/{job_id}/packed` {crate_slot, picker_id} → `pickpack.service:pack`:
`409 job_not_picking`, `409 not_your_order`, `409 lines_pending` (every line scanned or reported first); packing a
packed job again returns it. One transaction:
1. Each `picked` task → `inventory.service:commit_sale`: units leave the bin, `qty_on_hand` and `qty_reserved` both
   fall, ledger `sale` (reference `order:<id>`); `409 stock_mismatch` if the bin no longer holds them.
2. Hold `fulfilled`; job `packed` with `crate_slot` and `packed_at`, or `cancelled` if nothing at all was picked.
3. Events in this order: `stock.changed` cause `sale` per SKU; `fulfilment.state_changed` `packed` (or `cancelled`)
   → `orders.service:on_job_state` moves the order to `packed` (or `cancelled`) → `delivery.service:on_job_state`
   runs `form_trips` for the hub (the order may become `pooled` at once); if packed, `order.ready_for_pickup` →
   `fulfilment.riders:assign_rider` gives it a made-up rider `RIDERS[job id % 5]` (`rider.assigned`).
4. `refresh_store_load` (may go back to `open`).

This is where stock really leaves: until packing, a cancel or failed payment only gives a hold back.

**P8. Stalls** (timer, `STALL_CHECK_SECONDS` 60). `fulfilment.service:recover_stalled`: a job `picking` with no
claim, scan or shelf report for `PICK_STALL_MINUTES` (5): with nothing in its tote it goes back to `created` with no
picker (guarded; event `fulfilment.state_changed` `created` with reason `stalled`); with units in a tote it stays
and is listed as needing a person (ops page "Stalled orders", `GET /v1/stores/{id}/attention`). The first picker's
next call gets `409 not_your_order`.

**P9. The demo hub** (staging, `DEMO_AUTOPACK`; timer every `DEMO_AUTOPACK_CHECK_SECONDS` 10). `demo_hub:pack_waiting`
takes, at every hub, jobs still `created` at least `DEMO_AUTOPACK_SECONDS` (45) after they were made (oldest first)
plus any it claimed earlier and did not finish (`picking` by `demo-picker`). `pickpack.service:claim` (the same
guarded claim, so a person who claimed first always wins), then for each `pending` line (at most 40 rounds)
`pickpack.service:scan` with the whole remaining quantity; a refused scan (an expired batch) → `report_short`
(reallocates or drops; it never accepts substitutes); then `pickpack.service:pack` into the first crate slot from
`S-01` to `S-24` that no packed bag at that hub occupies (`S-24` if all are). A refusal rolls that order back and
it is tried again next tick. Stock, holds, bill and events are exactly a person's.

**P10. A busy hub.** After a job is created, cancelled or packed: more than `BUSY_BACKLOG_THRESHOLD` (5) jobs
`created` or `picking` → hub `busy` (event `store.status_changed` {status, backlog}): customers further than 70% of
its radius are no longer served and quotes are 5 minutes longer; batch picking applies from 4 waiting. Back to
`open` when the backlog clears.

Other reads: `GET /v1/fulfilment-jobs?store_id=&state=`, `GET /v1/fulfilment-jobs/{id}`,
`GET /v1/stores/{id}/fulfilment-metrics` (order-to-pack p50/p90, fill rate, items per picker-hour),
`GET /v1/stores/{id}/attention` (stalled; bags packed more than `RIDER_WAIT_MINUTES` 5 ago and not collected).

### 5.4 Delivery

Actors: delivery agent, the hub's packed bags, customers, the hub desk (made-up riders), ops/manager (dispatch view).

**D0. An agent's account.** `POST /v1/admin/agents` {email, name, store_id} (admin) → `delivery.service:add_agent`:
a `users` row with role `agent` and an `agent_profiles` row at that hub (`409 email_taken`, `404` hub). Or
`POST /v1/admin/users` (ops) → `accounts.service:create` (no hub yet), or self sign-up when `AGENT_SELF_SIGNUP` is
on. Then sign in (5.0).

**D1. Choose the hub.** `POST /v1/agent/hub` {store_id} → `delivery.service:choose_hub`: only while off duty and not
on a trip (`409 on_duty`); a missing or closed hub is `404`. `GET /v1/agent` → `delivery.service:me`: hub, duty,
the open trip, and how many packed bags wait at the hub (creates the profile on first look).

**D2. Go on or off duty.** `POST /v1/agent/duty` {on_duty} → `delivery.service:set_duty`. On: `409 no_hub` before a
hub is chosen; `on_duty` true, `free_since` = now, then `form_trips` for that hub (a due trip forms at once). Off:
`409 on_a_trip` while a trip is `assigned` or `out`; else `on_duty` false, `free_since` null. While on duty or on a
trip the phone asks `GET /v1/agent` every 5 s: that is how a new trip reaches it (there is no push).

**D3. Trip formation (pooling).** `delivery.service:form_trips(hub)` runs (a) inside every packing transaction
(`delivery.service:on_job_state` on `fulfilment.state_changed` `packed`), (b) when an agent comes on duty, (c) when a
trip ends, (d) on the timer `delivery.service:form_all` every `DELIVERY_CHECK_SECONDS` (30 s; staging 10 s) for each
hub that has a free on-duty agent. One run per hub at a time (advisory lock `0x46324854` + hub id). Loop:
1. `waiting`: the hub's customer orders in `packed` that are on no trip, longest wait first (wait measured from the
   `packed` timeline entry). Desk orders have no order record and never pool.
2. `due`: at least `POOL_MIN_ORDERS` (4) wait, or the oldest has waited `POOL_MAX_WAIT_MINUTES` (10; staging 0.5).
   Not due → stop.
3. `_claim_free_agent`: the on-duty agent at this hub with the oldest `free_since` (free longest), taken by a guarded
   update setting `free_since` null. None free → stop; the bags keep waiting.
4. `one_load`: all waiting orders if ≤ `TRIP_MAX_ORDERS` (6); otherwise the oldest plus the 5 whose compass bearing
   from the hub is nearest to the oldest's (ties go to the longer wait).
5. `route`: every permutation of the stops is tried; the shortest straight-line round trip hub → stops → hub wins
   (first of equals kept, so the answer is stable). `km` = that length × `ROAD_FACTOR` (1.7). Where the agent is
   now is not considered.
6. `Trip` `assigned` with `km`; `TripStop` `waiting`, `seq` 1..n in that order; each order guarded `packed` →
   `pooled` (timeline entry). Event `trip.formed` {trip_id, agent_id, km, orders}. The customer now sees the door
   code, how many orders share the trip and the agent's name.
7. Repeat while the rest is still due and another agent is free.

**D4. Bag check-out at the hub.** For each bag, by its crate slot and order number (a tap, not a scan):
`POST /v1/agent/trip/bags/{order_id}/load` → `delivery.service:load_bag`: `409 no_trip`; `404` if the order is not on
the agent's trip. A `waiting` stop → `fulfilment.riders:give_to_agent(job, "agent-<user id>")`: guarded job
`packed` → `handed_over` (`409 not_packed` if the bag is not waiting at the hub), the made-up rider replaced by the
agent and marked `collected`, event `fulfilment.state_changed` `handed_over` (no subscriber acts on it); stop
`loaded`. When no stop is `waiting`: trip `out` (`left_at`), every order `pooled` → `out_for_delivery`, event
`trip.left` {trip_id, agent_id, orders}. Safe to repeat.

**D5. Stop order.** The stops' `seq` is the planned order and the app shows them in it; the server does not make the
agent follow it. Nothing is reported while driving (no position, no arrival time: not built).

**D6. Hand-over with the door code.** At the door the customer reads four digits from their app.
`POST /v1/agent/trip/stops/{order_id}/deliver` {code} → `delivery.service:deliver`: `409 no_trip`; `404`;
`409 not_left` (the trip is still `assigned`: every bag must be checked out first); `409 stop_over` (already
failed); a stop already delivered returns the trip. The code is never stored: `orders.service:door_code` =
HMAC-SHA256(`JWT_SECRET`, "door-code:" + order id), first 4 bytes mod 10 000, four digits. Wrong:
`code_tries += 1` (committed even though the call fails), `422 wrong_code` {tries_left}. After `DOOR_CODE_TRIES`
(5) wrong codes every further try is `409 code_locked`: the only way on is D7; the hub cannot release it (not
built). Right: `delivery.service:_end_stop` → stop `delivered`, order `out_for_delivery` → `delivered`. After the
last stop: trip `done` (`done_at`), the agent's `free_since` = now if still on duty, event `trip.done`
{trip_id, agent_id, delivered, failed}, and `form_trips` again for the hub.

**D7. Failed delivery.** `POST /v1/agent/trip/stops/{order_id}/fail` {reason: `nobody_home`, `refused` or
`not_found`} → `delivery.service:fail`: same checks (`not_left`, `stop_over`; a failed stop again returns the trip)
→ stop `failed` with the reason, order → `delivery_failed`, and the trip may end as in D6. The bag rides back with
the agent, but the hub has no step for it (not built): the units were sold at packing and are neither put back nor
written off; no refund is made (payment is a stand-in).

**D8. What the hub sees.** `GET /v1/stores/{id}/dispatch` (manager, ops) → `delivery.service:dispatch`: the pooling
rule, each waiting bag with its minutes waiting, open trips with their stops, on-duty agents with their trip or
minutes free. An API only, no page. The ops page lists bags packed more than `RIDER_WAIT_MINUTES` (5) ago as
"waiting too long for a rider".

**D9. The hub desk's "Rider collected the bag"** (dark-store prototype). Every packed job, a customer's too, gets a
made-up rider (P7). At the desk: `POST /v1/riders/{rider_id}/arrive` {order_id} (picker or packer) →
`fulfilment.riders:arrive`: `assigned` → `arrived`, answers the crate slot (`409 wrong_rider`, `409 not_ready`
before packing, `409 already_collected`). Then `POST /v1/fulfilment-jobs/{job_id}/handover` {rider_id,
scanned_order_id} → `fulfilment.riders:handover`: `409 not_packed`, `409 wrong_rider`, `409 wrong_bag` (the bag
scanned is another order's), `409 already_collected`; guarded `packed` → `handed_over`, rider `collected`, event
`fulfilment.state_changed` `handed_over`. **Known fault:** nothing stops the desk doing this for a customer's
order; the agent's D4 then fails `409 not_packed`, the trip can never go `out`, and the agent cannot go off duty.

### 5.5 Replenishment and inbound (dark-store flow), and the demo farms

Packaged groceries are reordered from the mother hub by truck; produce never is (`replenishment.service:_run` skips
any SKU with an `item_id`). Actors: the timer, the manager (dispatch is the DC's stand-in), the receiver, the
shelves.

**R1. Forecast** (manual only; no timer). `POST /v1/forecasting/run?store_id=` (manager; the desk's "Recalculate
forecasts") → `forecasting.service:run`. Daily units sold come from ledger `sale` rows, whole UTC days ending
yesterday. Model `FORECAST_MODEL` (`weekday_average`: the mean of the same weekday over the last 4 weeks; also
`moving_average` over `FORECAST_WINDOW_DAYS` 7 and `exp_smoothing`). `daily_std` = spread of the model's errors over
`FORECAST_TEST_DAYS` (14) days (a SKU with under a week of history uses the spread of its sales). For SKUs that
sell: `reorder_point` = ceil(demand × `LEAD_TIME_DAYS` 1 + `SERVICE_LEVEL_Z` 1.65 × std × √lead) and
`target_stock` = reorder point + max(1, ceil(demand × `COVER_DAYS` 3)). Event `forecast.updated`. Read-only:
`GET /v1/forecasts`, `/v1/forecasting/backtest`, `/v1/forecasting/compare` (WAPE).

**R2. Reorder** (timer every `REPLENISHMENT_INTERVAL_MINUTES` 15, first run one interval after start; or
`POST /v1/replenishment/run?store_id=` by a manager, the desk's "Check what needs reordering").
`replenishment.service:run_all` → `run` per hub not `closed` (one run at a time per process). For each carried SKU
not `reorder_stopped` and not produce: position = on hand − held + in transit (lines of `created` or `dispatched`
transfer orders not yet received). Position < `reorder_point` → order up to `target_stock` in whole cases
(`case_size`). The lines are fitted into each zone's free space (bin capacity − units stored − units on their way),
most urgent first (lowest ATP ÷ forecast demand; then the faster seller; no forecast last); a line that does not fit
is cut to the whole cases that do (event `replenishment.capped`). Anything to order → `TransferOrder` `created` with
lines, event `transfer_order.created`. Nothing: "Nothing to reorder" (stock on its way counts, so nothing is
ordered twice). Separately, every hold, sale or write-off can raise `stock.low` (section 7); nobody acts on it.

**R3. The truck leaves the DC.** `POST /v1/transfer-orders/{id}/dispatch` (manager; desk "Hub dispatches truck") →
`replenishment.service:dispatch`: `created` → `dispatched` (`409 bad_state` otherwise), event
`transfer_order.dispatched`. No travel time exists in code; `LEAD_TIME_DAYS` (1) is only the planning lead time and
the on-time KPI's limit.

**R4. Receiving the truck, five steps** (receiver or manager, own hub; every write takes an `Idempotency-Key`):
1. `POST /v1/goods-receipts/open` {store_id, transfer_order_id} → `inbound.service:open_receipt`: receipt `open`;
   `404` for another hub's order; `409 already_received`; `409 receipt_open` while another receipt of that truck is
   open. No stock changes.
2. `POST /v1/goods-receipts/{id}/scans` {barcode, qty, batch_no, expiry_date, damaged} → `inbound.service:scan`:
   good units go "on the dock" (`qty_scanned`); `damaged: true` → `qty_damaged`; a batch with less than
   `MIN_REMAINING_SHELF_LIFE` (0.5) of its shelf life left → `qty_rejected`. Damaged and rejected units are never
   stocked. `422 unknown_barcode`, `422 batch_mismatch` (same batch scanned with another date), `409
   batch_expiry_mismatch` (the hub already has that batch number with another date, on a shelf or another dock),
   `409 receipt_closed`.
3. `GET /v1/goods-receipts/{id}/putaway-tasks` → portions per bin, as F6.
4. `POST /v1/goods-receipts/{id}/putaway` → `inbound.service:put_away` → `inventory.service:receive` (ledger
   `receipt`, reference `to:<transfer order id>`; `stock.changed` cause `receipt`); the transfer order line's
   `qty_received` rises. On sale at once. Refusals as F6.
5. `POST /v1/goods-receipts/{id}/close?send_back=` → `inbound.service:close_receipt`: transfer order `received`
   (`received_at`, received quantities), receipt `closed`, report ordered vs received with damaged, rejected and
   sent back; `shortfalls`; event `goods.received` {receipt_id, transfer_order_id, lines, discrepancies}.
   `409 still_on_dock` (unless `send_back`), `409 nothing_scanned`, `409 already_received`.
   A receipt opened by mistake: `POST .../cancel` (`409 already_put_away`); the transfer order stays receivable.

**R5. The one-call receipt** (the desk's "Receive truck"). `POST /v1/goods-receipts` {store_id, transfer_order_id,
lines [{sku_id, qty, batch_no?, expiry_date?, bin_id?}]} → `inbound.service:receive_goods`: the five steps in one
transaction, every bin of the hub locked first. Missing batch and date → use-by = today + shelf life, batch
`B<yymmdd>`. Each line is scanned, placed over as many bins as needed, put away; the receipt is closed. A batch
refused for age is listed under `rejected`; any other refusal (`409 bin_full`, …) undoes the whole receipt. The
desk sends each line's `qty_ordered`.

**R6. Demo farms keep the shelves stocked** (staging, `DEMO_SUPPLY`; timer every `DEMO_SUPPLY_INTERVAL_MINUTES`
30, and once at start; or `POST /v1/admin/demo-supply` by admin). `demo_supply:top_up`: one run at a time across
instances (advisory lock `0x46324844`; a second caller gets `[]`). For each city with demo farms (Bhilai,
Bangalore), each hub not `closed`, each produce item in `LOTS`: if the ATP of all its units together is below
`DEMO_SUPPLY_MIN_UNITS` (6), `demo_supply:_bring` one lot inside its own savepoint:
1. A `Listing` written directly (not through `create_listing`: no hub choice, no `listing.created`), `listed`,
   drop slot now to now + 3 h, harvest = today − the lot's age, price per kg = 0.55 × the unit's price per kg.
2. `farms.service:intake` with the lot's kg, turned-away kg and grade, by `demo-supply` (event `listing.received`).
3. Putaway one portion at a time, up to 50, re-reading the tasks each time (`inbound.service:put_away`).
4. `inbound.service:close_receipt(send_back=True)`: what found no room goes back.
A lot that fails (no shelves of its zone, no room) is skipped and logged; the others arrive. Returns
[{store, item, farm, units}]. Downstream (shop facts, rescue price, picking order, audit) treats these lots like a
real farmer's.

### 5.6 Inventory upkeep

**U1. Cycle counts (blind).** Counters: picker, receiver or manager.
1. `POST /v1/cycle-counts` {store_id, bin_id} → `inventory.counts:start`: `open`, lines = the SKUs in the bin, no
   quantities (a bin already being counted returns that count). The system opens one itself (reason `not_found`,
   by `system`) whenever a picker finds the bin empty (P5).
2. `POST /v1/cycle-counts/{id}/submit` {lines [{sku_id, counted_qty}]} → `inventory.counts:submit`:
   `422 lines_missing` (every listed SKU needs a number), `409 count_closed`; guarded `open` → `submitted`;
   `system_qty` = units the records put in the bin now minus units already in totes; `difference_value` =
   Σ |counted − system| × price. At most `COUNT_AUTO_APPROVE_VALUE` (₹500): approved at once (by `auto`) and applied;
   more: event `count.needs_approval` {count_id, bin_id, difference_value} and it waits.
3. `POST /v1/cycle-counts/{id}/approve` (manager) → `inventory.counts:approve`: `409 count_not_waiting`,
   `403 own_count` (a manager may not approve their own count; admin may), `409 count_decided` (two at once);
   applies each difference with `inventory.service:adjust(reason "count")` (ledger `count`, `stock.changed` cause
   `count`); if the bin can no longer give up the units nothing is applied. `POST .../reject` → `rejected`, stock
   unchanged.
4. While a `not_found` count is `open`, held units given back for that SKU in that bin (cancel, release, expiry,
   substitution) are written off instead of returning to sale (`inventory.counts:keep_a_bin_found_empty_off_sale`);
   moves into or out of a bin with an open count are refused `409 bin_being_counted`.
5. `GET /v1/stores/{id}/inventory-accuracy`: share of counted lines that matched over `KPI_WINDOW_DAYS` (30);
   target 99.5%.

**U2. Stock adjustments** (manager). `POST /v1/stock-adjustments` {store_id, sku_id, delta, reason `damage`,
`expiry`, `theft` or `count`, bin_id?}, `Idempotency-Key` → `inventory.service:adjust`. Negative: from the bin
given, or earliest use-by first, never units in a tote (`409 in_tote`, `409 not_enough_stock`). Positive: needs a
bin (`422 bin_required`), of the right zone (`422 wrong_zone`), with room (`409 bin_full`); found units join the
earliest-expiring batch of that SKU already in the bin, or a new batch `ADJ`. Ledger row with the reason;
`stock.changed` cause = the reason.

**U3. Safety buffer** (manager). `PUT /v1/stores/{id}/stock-settings/{sku_id}` {safety_buffer 0..1000} →
`inventory.service:set_safety_buffer`: units hidden from customers (ATP falls); existing holds kept; no ledger row;
`404 not_stocked`.

**U4. Expiry write-off** (timer every `EXPIRY_INTERVAL_SECONDS` 3600 and once at start; or
`POST /v1/admin/expire-stock`). `inventory.service:expire_stock`: every batch whose use-by is before today (India's
date) loses its units, minus any already in a tote (ledger `expiry`, reference `batch:<no>`, `stock.changed` cause
`expiry`). A batch is sellable through its use-by date and written off from the next day. Holds are not touched:
a paid order allocated to those units finds them gone at the shelf (P4/P5), and the audit may briefly show
`reserved_over_on_hand`. `inventory.service:allocate` never picks an expired batch even before the write-off runs.

**U5. Near-expiry flag** (same timer). `inventory.service:flag_near_expiry(NEAR_EXPIRY_DAYS 2)`: event
`item.near_expiry` {stock_item_id, sku, bin, batch_no, qty, expiry_date, days_left} for each batch expiring today to
2 days ahead, at most once per batch per UTC day. Nobody subscribes; staff read `GET /v1/stores/{id}/near-expiry`.

**U6. Rescue price.** Not a job: computed when read. `catalogue.service:in_rescue` (≤ `RESCUE_WITHIN_DAYS` 1 day
left) and `rescue_price` (−`RESCUE_DISCOUNT` 30%, whole rupees, at least ₹1). Used by the shop (C3), the bill (C5)
and the order's pricing at payment (C6). Only the units of that batch get it.

**U7. Slotting re-plan and moves.** `GET /v1/slotting/plan?store_id=&days=14` (any staff) →
`slotting.service:plan`: per zone, SKUs ranked by units sold a day over the last 14 whole days (`VELOCITY_DAYS`);
the fastest gets the bin nearest the desk (`homes`); `moves` = batches of a seller not in its home, and other
batches sitting in a seller's home moved out to the furthest spare bin of their zone with room. Read-only.
`POST /v1/slotting/apply` (manager, `Idempotency-Key`) → `slotting.service:apply`: every bin of the hub locked,
each move through `inventory.service:move` only when the target has room right then (two ledger rows `move`,
reference `reslot`; on hand and ATP unchanged); `skipped` with `promised_to_picker` (a picker is on the way to those
units), `bin_being_counted`, `wrong_zone`, or `no_room`. New deliveries also go to the planned home first (F6, R4).
`GET /v1/slotting/suggest`, `GET /v1/stores/{id}/bins`.

**U8. Stock audit** (admin). `GET /v1/admin/stock-audit` → `inventory.service:audit`: mismatches of on hand vs bins
vs ledger, negative on hand or held, held over on hand.

**U9. Assortment and reorder settings** (manager). `POST /v1/stores/{id}/assortment` {sku_id, reorder_point,
target_stock} → `assortment.service:add_sku` (`409 already_stocked`); `DELETE /v1/stores/{id}/assortment/{sku_id}`
→ `drop_sku` (`409 still_stocked` while any is on hand, held or on its way; `404 not_carried`);
`GET .../assortment/recommendations` (what sells elsewhere, dead stock, room per zone).
`PUT /v1/stores/{id}/reorder-settings/{sku_id}` {reorder_stopped?, reorder_point?} →
`replenishment.service:update_reorder_settings` (`422 bad_reorder_point` unless below target; event
`reordering.changed`); a stopped SKU is neither reordered nor reported low.

### 5.7 Growing the network

**N1. Demand on the map** (ops). `GET /v1/network-planning/heatmap?days=30` → `network_planning.service:heatmap`:
per H3 cell, paid orders (holds `confirmed` or `fulfilled` carrying an `h3_cell`), turned-away lookups (C1) and
requests for delivery (C2), with each cell's outline. Drawn by `web/network.html`.

**N2. Suggested sites** (ops). `GET /v1/network-planning/suggestions?k=3&days=30` → `suggest_sites`: unmet demand per
cell = misses + 5 × requests; candidates = the 300 busiest unmet cells outside every zone and `NO_GO_CELLS`; greedy:
each round picks the site whose `NEW_SITE_RADIUS_KM` (3.0) covers the most remaining demand (ties: the most
central), then removes it.

**N3. Open a hub** (admin; the map's "Open a hub here"). `POST /v1/admin/stores` {name, lat, lng, city?, radius_km?,
capacity_kg?}, `Idempotency-Key` → `serviceability.service:open_store` + `seed.add_store_staff`, one transaction:
the hub (radius from the city unless given), its 18 bins, every zone rebuilt (it takes the cells nearest to it),
logins `picker<id>`, `packer<id>`, `receiver<id>`, `manager<id>`; event `store.opened`. `422 outside_city`,
`422 unknown_city`, `409 hub_too_close` (within `HUB_MIN_GAP_KM` 0.5 of another), `409 name_taken`. It starts empty;
stock arrives from farms (or the demo farms' next round).

### 5.8 The hub desk loop (dark-store prototype, end to end)

`web/index.html` with `web/app.js`: three stations at one hub (Bangalore hubs 1 and 2; groceries).

1. Customer station (no login): `GET /v1/serviceability` for a Bangalore address → `GET /v1/stores/{id}/availability`
   (refreshed every 5 s while nothing is held) → `POST /v1/reservations` ("Hold my items") → `POST
   /v1/reservations/{id}/confirm` ("Pay now") or `DELETE /v1/reservations/{id}` ("Cancel order"). A paid order is
   followed through `GET /v1/fulfilment-jobs?store_id=` as the hub's manager every 3 s; "Cancel" uses the manager's
   `POST /v1/fulfilment-jobs/{job_id}/cancel`.
2. Picker station (`picker<id>`): next-batch, scan (all, one, a wrong item), "Not on shelf" with an optional found
   count, accept or decline a substitute, "Mark packed" with a crate slot (`S-01`, then counting up), then "Rider
   collected the bag": D9 (`arrive` then `handover`, with the order's made-up rider, or `R-11` if it has none).
3. Ops station (`manager<id>`): tiles from `GET /v1/stores/{id}/dashboard`, the stock table, transfer orders with
   "Hub dispatches truck" (R3) and "Receive truck" (R5), "Check what needs reordering" (R2), "Recalculate
   forecasts" (R1), "Release expired holds" (admin `POST /v1/admin/sweep-reservations`), "Reset demo data" (admin
   `POST /v1/admin/reset`: wipes every table and reseeds). It refreshes on each live event (WebSocket), or every
   3 s when the socket is down.

Desk orders never get an order record, never pool and never meet an agent; their bags go only to made-up riders.

---

## 6. Timed jobs and other clocks

### 6.1 Server jobs (`app/background.py`)

Each loop runs its database work on a thread, logs a failed run and tries again next interval. `BACKGROUND_JOBS=off`
stops all of them (the tests); the event relay still runs.

| Job (loop) | Interval: setting = default (staging) | First run | Calls | Runs when | Does |
| --- | --- | --- | --- | --- | --- |
| Release expired holds (`sweep_loop`) | `SWEEP_INTERVAL_SECONDS` = 30 s | after one interval | `inventory.service:sweep_expired` | always | `held` past `expires_at` (`RESERVATION_TTL_MINUTES` 10) → `expired`, units given back |
| Expiry (`expiry_loop`) | `EXPIRY_INTERVAL_SECONDS` = 3600 s | at start | `inventory.service:expire_stock`, `flag_near_expiry(NEAR_EXPIRY_DAYS 2)` | always | Write off past-use-by batches; flag batches within 2 days |
| Stalled orders (`stall_loop`) | `STALL_CHECK_SECONDS` = 60 s; idle limit `PICK_STALL_MINUTES` = 5 | after one interval | `fulfilment.service:recover_stalled` | always | Idle picks with an empty tote back to the queue |
| Trips (`delivery_loop`) | `DELIVERY_CHECK_SECONDS` = 30 s (10 s) | after one interval | `delivery.service:form_all` | always | Trips that became due by waiting (`POOL_MAX_WAIT_MINUTES` 10; staging 0.5) |
| Replenishment (`replenish_loop`) | `REPLENISHMENT_INTERVAL_MINUTES` = 15 min (15) | after one interval | `replenishment.service:run_all` | interval > 0 | Transfer orders for packaged goods below their reorder point |
| Demo farms (`demo_supply_loop`) | `DEMO_SUPPLY_INTERVAL_MINUTES` = 30 min | at start | `demo_supply:top_up` | `DEMO_SUPPLY` on (staging) | A lot for each produce item with ATP < `DEMO_SUPPLY_MIN_UNITS` 6 |
| Demo hub (`demo_hub_loop`) | `DEMO_AUTOPACK_CHECK_SECONDS` = 10 s; age `DEMO_AUTOPACK_SECONDS` = 45 s | after one interval | `demo_hub:pack_waiting` | `DEMO_AUTOPACK` on (staging) | Claim, scan and pack orders nobody started |
| Event relay (`events.run_relay`, started by `main.lifespan`) | `RELAY_INTERVAL_SECONDS` = 0.2 s, up to `RELAY_BATCH_SIZE` 100 events a pass | at start | `events.relay_once` | always | Unsent events, oldest first, to the WebSocket sink; marks them sent |

Not on any timer: forecasting, slotting, cycle counts, transfer-order dispatch, receipts, the stock audit. The same
work on request: `POST /v1/admin/sweep-reservations`, `/v1/admin/expire-stock`, `/v1/admin/recover-stalled`,
`/v1/admin/demo-supply`, `/v1/replenishment/run`. There is no endpoint to form trips; they form only through
packing, duty, trip end and the timer.

### 6.2 Other clocks on the server

| Clock | Value | Effect |
| --- | --- | --- |
| Hold lifetime | `RESERVATION_TTL_MINUTES` 10 | A paid-for-later cart; checked at payment and swept every 30 s |
| Drop slot | 06:00 to 09:00 India time (`INTAKE_START_HOUR` 6, `INTAKE_HOURS` 3) | Told to the farmer; not enforced at intake |
| Use-by and rescue | India's date (`LOCAL_UTC_OFFSET_MINUTES` 330) | Sellable through the use-by date; rescue price with ≤ 1 day left; written off the next day |
| Near-expiry flag | once per batch per UTC day | `item.near_expiry` |
| Stall | 5 min idle | Back to the queue |
| Late bag | `RIDER_WAIT_MINUTES` 5 | Listed on the ops page |
| Sign-in code | 10 min, 5 tries, 60 s between codes, 5 an hour (15 staging) | 5.0 |
| Tokens | staff 30 min; app access 60 min, refresh 30 days | Pages and app log in again or refresh |
| WebSocket | token as the first message within 5 s; ping every `LIVE_PING_SECONDS` 20 s; closed when the staff token expires | Live feed of hub pages |
| ATP cache | `ATP_CACHE_SECONDS` 2 | Shop and availability lists may be 2 s old; holds always read the database |
| Database lock wait | 15 s (`app/db.py` `LOCK_WAIT_SECONDS`) | A statement blocked longer fails instead of hanging |
| Rate limit | `RATE_LIMIT_PER_SECOND` 20, `RATE_LIMIT_BURST` 40, per IP, open endpoints | `429 rate_limited` |

### 6.3 Clients' polling (what makes things appear on screens)

| Screen | Asks | Every |
| --- | --- | --- |
| Phone, checkout | `GET /v1/reservations/{id}/bill` | 20 s |
| Phone, one order | `GET /v1/orders/{id}` | 3 s until delivered, cancelled or failed |
| Phone, my orders | `GET /v1/orders` | 5 s while any is open |
| Phone, farmer's lots | `GET /v1/listings` | 15 s while any is `listed` |
| Phone, agent | `GET /v1/agent` | 5 s while on duty or on a trip |
| Phone, shop | `GET /v1/stores/{id}/shop` | reused for 20 s |
| Hub desk | ops refresh on each live event (100 ms debounce); every 3 s if the socket is down; shop list 5 s; a paid desk order 3 s | |
| Ops page | KPIs and city overview | 15 s, and on live events (200 ms debounce) |

---

## 7. Events

### 7.1 How they move

- `events.publish(db, type, store_id, payload)` adds an `event_log` row, flushes, counts the metric, then calls each
  handler of that type **in the same transaction, in order**. Handlers never commit. If the request rolls back, the
  event and everything its handlers did roll back too.
- Handler order = import order; `subscribe(..., first=True)` jumps the queue. In practice: `order.paid` →
  `orders.on_order_paid` (first) then `fulfilment.on_order_paid`; `fulfilment.state_changed` →
  `orders.on_job_state` then `delivery.on_job_state`; `stock.changed` → `replenishment.on_stock_changed`, then
  `inventory.counts:count_bin_found_short`, then `inventory.counts:keep_a_bin_found_empty_off_sale`.
- The relay (`events.relay_once`, every 0.2 s) sends unsent events, oldest first, to every sink and marks them sent;
  at least once. The only sink, `dashboard.service:push_to_listeners`, puts each event on the queue of every
  WebSocket open for that event's hub (`/v1/ws/events?store_id=`; up to 100 queued per viewer). `GET /v1/events`
  reads the log. Events with no hub reach no viewer.
- Order statuses `pooled`, `out_for_delivery`, `delivered` and `delivery_failed` are set by `delivery.service`
  calling `orders.service:move` directly, not through events.

### 7.2 Every event

| Event | Published by (when) | Payload | Subscribers and what they do |
| --- | --- | --- | --- |
| `stock.changed` | `inventory.service:reserve` (cause `reserved`), `_release` (`released` or `expired`), `swap_line` (`substituted`), `receive` (`receipt`), `adjust` (`damage`, `expiry`, `theft` or `count`), `expire_stock` (`expiry`); `fulfilment.service:cancel` (`cancelled`); `pickpack.service:report_short` (`not_found` + `bin_id`), `pack` (`sale`); `inventory.counts:keep_a_bin_found_empty_off_sale` (`not_found` + `bin_id`) | sku_id, cause, bin_id (some) | `replenishment.service:on_stock_changed`: for causes `reserved`, `sale`, `damage`, `expiry`, `theft`, `count`, `not_found`, if not `reorder_stopped` and on hand − held < reorder point and no `stock.low` since stock last came in → publishes `stock.low`. `inventory.counts:count_bin_found_short`: cause `not_found` with a bin → opens (or reuses) a blind count of that bin. `inventory.counts:keep_a_bin_found_empty_off_sale`: causes `released`, `expired`, `cancelled`, `substituted` → in bins with an open `not_found` count, write off the unpromised units and publish `stock.changed` (`not_found`) |
| `stock.low` | `replenishment.service:on_stock_changed` | sku_id, atp, reorder_point | none (live feed only); also raised for produce, which is never reordered |
| `order.paid` | `inventory.service:confirm` (hold paid) | order_id, reservation_id | `orders.service:on_order_paid` (first): writes the order if a signed-in customer is placing it. `fulfilment.service:on_order_paid`: creates the pick job and tasks |
| `fulfilment.state_changed` | `fulfilment.service:create_job` (`created`), `recover_stalled` (`created`, reason `stalled`), `cancel` (`cancelled`); `pickpack.service:_claim` (`picking`), `pack` (`packed` or `cancelled`); `fulfilment.riders:handover`, `give_to_agent` (`handed_over`) | job_id, order_id, state, reason / picker_id / rider_id (some) | `orders.service:on_job_state`: `created` without reason → price the order by batch and refuse a dearer bill (`409 price_changed`); `packed` → order `packed`; `cancelled` → order `cancelled`. `delivery.service:on_job_state`: `packed` → `form_trips` for the hub |
| `order.line_dropped` | `fulfilment.service:add_pick_tasks` (no stock when the job is made, or for a substitute), via `publish_line_dropped`; `pickpack.service:report_short` | order_id, job_id, sku_id, qty, refund_amount | `orders.service:on_line_dropped`: takes the units off the order (dearer first) and re-totals |
| `order.line_substituted` | `pickpack.service:substitute` | order_id, job_id, dropped_sku_id, substitute_sku_id, qty, charge_amount | `orders.service:on_line_substituted`: adds the substitute line at the charged price |
| `order.ready_for_pickup` | `pickpack.service:pack` (something was picked) | job_id, order_id, crate_slot | `fulfilment.riders:assign_rider`: a made-up rider for the bag, `rider.assigned` |
| `order.cancelled` | `fulfilment.service:cancel` | order_id, job_id, reason, refund_amount | none (a refund would hang here) |
| `rider.assigned` | `fulfilment.riders:_assign` | job_id, order_id, rider_id | none |
| `store.status_changed` | `fulfilment.service:refresh_store_load` | status (`open` or `busy`), backlog | none (serviceability reads the hub's status directly) |
| `trip.formed` | `delivery.service:form_trips` | trip_id, agent_id, km, orders | none (the agent's phone finds the trip by polling) |
| `trip.left` | `delivery.service:load_bag` (last bag) | trip_id, agent_id, orders | none |
| `trip.done` | `delivery.service:_end_stop` (last stop) | trip_id, agent_id, delivered, failed | none |
| `listing.created` | `farms.service:create_listing` | listing_id, item, qty_kg, farm, drop_from | none |
| `listing.received` | `farms.service:intake` | listing_id, item, grade, accepted_kg, rejected_kg, receipt_id | none |
| `goods.received` | `inbound.service:close_receipt` | receipt_id, transfer_order_id, lines, discrepancies | none |
| `transfer_order.created` | `replenishment.service:_run` | transfer_order_id, lines, capped | none |
| `transfer_order.dispatched` | `replenishment.service:dispatch` | transfer_order_id | none |
| `replenishment.capped` | `replenishment.service:_run` | capped [{sku_id, sku, zone, wanted, ordered}] | none |
| `reordering.changed` | `replenishment.service:update_reorder_settings` | sku_id, reorder_stopped, reorder_point | none |
| `forecast.updated` | `forecasting.service:run` | skus, model | none |
| `count.needs_approval` | `inventory.counts:submit` (difference over ₹500) | count_id, bin_id, difference_value | none (a manager finds it in `GET /v1/stores/{id}/cycle-counts?status=submitted`) |
| `item.near_expiry` | `inventory.service:flag_near_expiry` | stock_item_id, sku_id, sku, bin_id, bin, batch_no, qty, expiry_date, days_left | none |
| `store.opened` | `serviceability.service:open_store` | name, city, lat, lng, radius_km, by | none |

Not events, but writes other modules see: every `stock_levels` write drops that hub's ATP cache (`app/cache.py`
session hooks).

### 7.3 Cascades inside one transaction

- **Paying** (`POST /v1/orders`): confirm → `order.paid` → order written → job created → [`order.line_dropped` →
  units off the order] → `fulfilment.state_changed` `created` → order priced by batch → [`409 price_changed` undoes
  all] → [`store.status_changed`] → commit.
- **Packing** (`POST .../packed`): sales written → `stock.changed` `sale` ×SKU (→ maybe `stock.low`) →
  `fulfilment.state_changed` `packed` → order `packed` → `form_trips` → [trip, orders `pooled`, `trip.formed`] →
  `order.ready_for_pickup` → made-up rider, `rider.assigned` → [`store.status_changed`] → commit.
- **Empty shelf** (`POST .../short`): write-off → [new tasks in other bins] → [`order.line_dropped` → order re-totalled]
  → bin's other units written off → `stock.changed` `not_found` → blind count opened (→ maybe `stock.low`) → commit.
- **Cancel** (`POST /v1/orders/{id}/cancel`): holds given back → `stock.changed` `cancelled` (→ units in a bin found
  empty written off) → `fulfilment.state_changed` `cancelled` → order `cancelled` → `order.cancelled` → commit.
- **Last stop** (`deliver` or `fail`): stop and order ended → trip `done`, agent free → `trip.done` → `form_trips` →
  [next trip, `trip.formed`] → commit.

---

## 8. Failure branches at a glance

| Branch | Where | What happens | Code |
| --- | --- | --- | --- |
| Sold out when holding | C4 | Nothing held, cart unchanged; the phone reloads the list | `409 insufficient_stock` {lines: sku_id, requested, available} |
| Hold ran out | C4, C5, C6 | Released as `expired` (sweeper, or the payment itself); the app offers "hold again" with a new order id | `409 hold_expired` |
| Hold not held / paid at the desk | C5, C6 | No order | `409 not_held`, `409 already_paid` |
| Address outside the hub's zone | C6 | No payment | `422 address_outside_zone` |
| Price rose before payment | C6 | Everything undone, hold stays; customer pays again at the new total | `409 price_changed` {new bill} |
| Payment | C6 | A stand-in: `payment` `stand_in`; refund and charge amounts exist only in event payloads; `delivery_fee` 0 | — |
| Units not in bins when the job is made | C6, P1 | `short` task, units off the order and its total | event `order.line_dropped` |
| Wrong item scanned / too many | P4 | Nothing counted (still marks the picker alive) | `200 {match: false}` |
| Expired batch at the shelf | P4, U4 | Scan refused; picker presses "Not on shelf", the line moves to a fresh batch | `200 {match: false, "This batch expired…"}` |
| Not on shelf, short pick | P5 | Moved to another bin, or dropped with a refund amount and a substitute offer; bin counted | `409 found_below_scanned`, `409 nothing_missing` |
| Substitute | P6 | Held and added; or refused and nothing changes | `409 not_offered` {offered}, `409 not_dropped`, `409 insufficient_stock` |
| Nothing found at all | P7 | Job and order `cancelled` at packing | — |
| Customer cancels while picking | C8, P4 | Picker told to put items back | `409 job_not_picking` |
| Too late to cancel | C8 | Packed already | `409 too_late` |
| Picker went idle | P8 | Order back to the queue (empty tote) or flagged for a person | `409 not_your_order` for the old picker |
| Packing with lines left | P7 | Refused | `409 lines_pending` |
| No agent free / not due yet | D3 | Bags wait in crate slots; listed as late after 5 min | — |
| Bag not handed over at the hub | D4, D9 | The desk gave it to a made-up rider: the agent cannot load it and the trip is stuck in `assigned` | `409 not_packed` |
| Delivering before every bag is out | D6 | Refused | `409 not_left` |
| Wrong door code | D6 | Counted | `422 wrong_code` {tries_left} |
| Door code locked | D6 | After 5 wrong codes; only "fail" remains; no release exists | `409 code_locked` |
| Failed delivery | D7 | Order `delivery_failed`; bag returns; stock not restored | — |
| Agent duty mistakes | D1, D2 | Refused | `409 on_duty`, `409 no_hub`, `409 on_a_trip`, `409 no_trip` |
| Farm GPS too rough | F1 | Wait for a better fix or drop a pin | `422 location_too_rough` |
| No hub can take the lot | F2 | Reasons per hub passed over | `409 no_hub_with_room` {hubs} |
| Lot too old / harvest too far ahead | F2 | Refused | `422 too_old`, `422 too_far_ahead` |
| Lot heavier than listed (> 10%) | F5 | Refused; farmer lists the rest | `422 more_than_listed` |
| Lot already taken in / cancel after intake | F5, F3 | Refused | `409 not_listed`, `409 not_cancellable` |
| Whole lot or part rejected | F5, F8 | Grade `reject`, `rejected_kg`, or too-old units `rejected` at the dock | — |
| No room on the shelves | F6, R4 | Task without a bin; close with send-back | `409 bin_full`, `409 no_bin` |
| Batch number clash | F5, R4 | Give the case its own batch number | `409 batch_expiry_mismatch` |
| Closing with units on the dock | F7, R4 | Put away or send back | `409 still_on_dock` |
| Adjusting units in a tote | U2 | Refused | `409 in_tote` |
| Moving promised or counted stock | U7 | Skipped | `promised_to_picker`, `bin_being_counted` |
| Big count difference | U1 | Waits for a manager who did not count it | event `count.needs_approval`; `403 own_count` |
| Too many calls on open endpoints | all open | Refused for a moment | `429 rate_limited` |

---

## 9. Settings

All in `app/config.py`, read from the environment; staging overrides in `infra/app.yml`.

| Setting | Default | Staging | Used for |
| --- | --- | --- | --- |
| `RESERVATION_TTL_MINUTES` | 10 | 10 | Hold lifetime |
| `SWEEP_INTERVAL_SECONDS` | 30 | 30 | Expired-hold sweeper |
| `BACKGROUND_JOBS` | on | on | All timed jobs |
| `ATP_CACHE_SECONDS` | 2 | 2 | Availability cache |
| `COUNT_AUTO_APPROVE_VALUE` | 500 (₹) | 500 | Counts applied without a manager |
| `EXPIRY_INTERVAL_SECONDS` | 3600 | 3600 | Expiry job |
| `NEAR_EXPIRY_DAYS` | 2 | 2 | Near-expiry flag |
| `LEAD_TIME_DAYS` | 1 | 1 | Reorder point; on-time KPI |
| `SERVICE_LEVEL_Z` | 1.65 | 1.65 | Safety stock |
| `COVER_DAYS` | 3 | 3 | Target stock above the reorder point |
| `REPLENISHMENT_INTERVAL_MINUTES` | 15 | 15 | Restock timer (0 = off) |
| `MIN_REMAINING_SHELF_LIFE` | 0.5 | 0.5 | Listing `too_old`; dock rejection |
| `FORECAST_MODEL` | weekday_average | same | Forecast |
| `FORECAST_WINDOW_DAYS`, `FORECAST_TEST_DAYS` | 7, 14 | same | Forecast |
| `KPI_WINDOW_DAYS`, `FRESH_SHELF_LIFE_DAYS` | 30, 7 | same | KPIs |
| `BUSY_BACKLOG_THRESHOLD` | 5 | 5 | Hub `busy` above this many unpacked jobs |
| `PICK_STALL_MINUTES`, `STALL_CHECK_SECONDS` | 5, 60 | same | Stalled picks |
| `RIDER_WAIT_MINUTES` | 5 | 5 | Late bag |
| `BATCH_PICK_BACKLOG`, `BATCH_SIZE` | 4, 3 | same | Batch picking |
| `RELAY_INTERVAL_SECONDS`, `RELAY_BATCH_SIZE`, `LIVE_PING_SECONDS` | 0.2, 100, 20 | same | Live feed |
| `HUB_SEARCH_KM`, `HUB_CANDIDATES` | 60, 5 | same | Hub for a lot |
| `FARM_LOCATION_MAX_ACCURACY_M` | 50 | 50 | Farm GPS |
| `RESCUE_WITHIN_DAYS`, `RESCUE_DISCOUNT` | 1, 0.3 | same | Rescue price |
| `HUB_MIN_GAP_KM` | 0.5 | 0.5 | Opening a hub |
| `SERVICE_REQUEST_WEIGHT`, `SERVICE_REQUEST_NEARBY_RINGS` | 5, 3 | same | Requests for delivery |
| `DEMO_HUBS`, `DEMO_PRODUCE` | off, off | on, on | Bhilai hubs; produce catalogue |
| `LISTING_MAX_KG`, `LISTING_MAX_DAYS_AHEAD` | 2000, 7 | same | Listings |
| `INTAKE_START_HOUR`, `INTAKE_HOURS`, `LOCAL_UTC_OFFSET_MINUTES` | 6, 3, 330 | same | Drop slot; India's date |
| `INTAKE_OVER_TOLERANCE` | 0.1 | 0.1 | Intake |
| `POOL_MIN_ORDERS` | 4 | 4 | Trip due by count |
| `POOL_MAX_WAIT_MINUTES` | 10 | **0.5** | Trip due by waiting |
| `TRIP_MAX_ORDERS` | 6 (1 to 8) | 6 | Orders per trip |
| `ROAD_FACTOR` | 1.7 | 1.7 | Trip km |
| `DOOR_CODE_TRIES` | 5 | 5 | Door code lock |
| `DELIVERY_CHECK_SECONDS` | 30 | **10** | Trip timer |
| `AGENT_SELF_SIGNUP` | off | **on** | Agents sign themselves up and choose a hub |
| `DEMO_AUTOPACK`, `DEMO_AUTOPACK_SECONDS`, `DEMO_AUTOPACK_CHECK_SECONDS` | off, 45, 10 | **on**, 45, 10 | Demo hub |
| `DEMO_SUPPLY`, `DEMO_SUPPLY_INTERVAL_MINUTES`, `DEMO_SUPPLY_MIN_UNITS` | off, 30, 6 | **on**, 30, 6 | Demo farms |
| `DEMO_HISTORY_ON_RESET` | off | on | Reset also writes 60 days of sales and demand lookups |
| `OTP_TTL_MINUTES`, `OTP_MAX_ATTEMPTS`, `OTP_RESEND_SECONDS`, `OTP_MAX_PER_HOUR` | 10, 5, 60, 5 | 10, 5, 60, **15** | Sign-in codes |
| `USER_TOKEN_MINUTES`, `REFRESH_TOKEN_DAYS`, `TOKEN_MINUTES` | 60, 30, 30 | same | Sessions |
| `EMAIL_BACKEND` | log | ses | Sign-in email |
| `RATE_LIMIT_PER_SECOND`, `RATE_LIMIT_BURST` | 20, 40 | same | Open endpoints |
| `H3_RESOLUTION`, `BUSY_RADIUS_FACTOR`, `NEW_SITE_RADIUS_KM`, `NO_GO_CELLS` | 9, 0.7, 3.0, none | same | Zones, planning |
| `PACK_MINUTES`, `MINUTES_PER_KM`, `BUSY_PENALTY_MINUTES` (constants) | 2, 3, 5 | same | Customer's ETA quote |

Constants in code: bin capacity 200 / 150 / 100 by zone (`serviceability.service:BIN_CAPACITY`); made-up riders
`R-11` to `R-15`; demo hub `demo-picker`, slots `S-01` to `S-24`; demo farm price share 0.55; slotting velocity 14
days; assortment sales window 30 days; cart line ≤ 1000 units; bin quantities ≤ 100 000; database lock wait 15 s;
advisory locks: trip forming `0x46324854` + hub id, demo supply `0x46324844`, demo hubs `0x46324848`.

---

## 10. Gaps, quirks, and what the code leaves to the simulator

**Where the documents and the code differ.**
- `docs/DESIGN.md` 2.3 says the order module subscribes to delivery events; in the code `delivery.service` moves the
  order directly with `orders.service:move`, and the `trip.*` events have no subscribers.
- `docs/DESIGN.md` 4.6/4.7 say a locked code waits for the hub to release it and a returned bag is put back or written
  off by the hub: neither is built (`docs/HANDOVER.md` section 13 agrees).
- `docs/DESIGN.md` 4.8 (agent position every 15 s, customer's map, arrival time) and section 5 (hubs posting requests
  to farms) are not built.

**Behaviour a simulator must reproduce, though it looks odd.**
- A `listed` lot never expires and the drop slot is not checked at intake; a farmer who never comes keeps the hub's
  capacity until the listing is cancelled.
- An order has no "picking" status: it stays `confirmed`, and cancellable, until packed.
- Every packed job gets a made-up rider, customers' too; the agent's load replaces it. Desk orders never pool.
- A transfer order can be received while still `created` through the API; only the desk's buttons require dispatch
  first. No truck travel time exists.
- `stock.low` fires for produce too, though produce is never reordered; nobody consumes `stock.low`.
- Nothing sets a hub `closed`; `busy` comes and goes with the unpacked backlog.
- Forecasts change only when a manager asks; slotting moves only when a manager applies the plan.
- Demo farms write the listing directly (no `listing.created`, no hub choice); the demo hub never accepts
  substitutes; both run across every hub (Bangalore included).
- The order of stops is advice: the server accepts deliveries in any order once the trip is `out`, but no delivery
  before every bag is checked out.
- The agent chosen is the one free longest, wherever they are; trips start and end at the hub.
- A failed delivery's units stay sold; stock does not come back.
- Units are whole; kilograms that do not fill a unit become `trim_g` and vanish from stock (kept only on the quality
  check).

**What the code does not decide (choose and state it).** Walking speed between bins and time per scan; packing
time; the time a receiver takes to weigh, grade and shelve; the farmer's travel to the hub; the agent's speed, time
at each door and whether they follow the planned stop order; the truck's travel from the mother hub; customers'
arrival rate and basket sizes (the seed has one week of sales at hub 1: milk ~21/day, bread ~12, eggs ~7, chips ~5;
`scripts/generate_sales.py` and `scripts/simulate_orders.py` generate more). The only time model in the code is the
customer's quote: 2 min + 3 min per straight-line km (+5 when busy).

**Physical moves versus server records**, to keep a 3D scene and the API in step: a lot reaching the dock is the
intake call; each shelf move is one putaway call; a picker reaching a bin and scanning is a scan call; a bag placed
in a crate slot is the pack call; an agent picking up a bag is the load call (the trip leaves only after the last
one); a hand-over at the door is the deliver call. Anything between those calls (walking, driving, waiting) is
invisible to the server except through the timers it starts: the 10-minute hold, the 45-second demo-hub window, the
5-minute stall, the pooling wait, and the use-by date.
