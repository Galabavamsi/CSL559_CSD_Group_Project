# JustInTimeFarm2Home: parameters, algorithms, data and reusable code for a 3D simulator

Repository `CSL559_CSD_Group_Project`, git `main` at `0a3211a`, surveyed read-only
on 2026-12-01. Every value cites `path:line` relative to the repository root. **(derived)** marks a number worked out
for this note from values in the code (haversine, and h3 4.5.0 from the repo's own `.venv`, run without writing
anything); it is not itself in the code.

---

## 0. Read this first: facts that shape a Durg / Bhilai / Raipur simulator

1. **Only two cities exist, and only in seed code.** `bangalore` (tier 1) and `bhilai` (tier 2) (`app/seed.py:30-33`).
   No API creates a city; the only `City(...)` constructor outside the model is `app/seed.py:128`.
2. **Durg is already inside "Bhilai".** Bhilai's built-up radius is 8 km around `21.1938, 81.3509`
   (`app/seed.py:32`); hub BH-03 Durg at `21.1904, 81.2849` (`app/seed.py:110`) is 6.85 km from that centre (derived).
3. **Raipur is outside every city.** The only Raipur point in the repo is `RAIPUR = (21.2514, 81.6296)`, "30 km east:
   not Bhilai" (`tests/test_open_hub.py:19`); opening a hub there is refused `422 outside_city`
   (`tests/test_open_hub.py:127-132`; rule at `app/modules/serviceability/service.py:150-153`). It is 29.59 km from
   Bhilai's centre (derived). A simulator that places Raipur hubs must model a third city row itself (slug, tier,
   centre, `radius_km`, `hub_radius_km`, as in `app/models.py:42-55`).
4. **No road network.** Trip length = straight lines x `ROAD_FACTOR` 1.7 (`app/modules/delivery/service.py:88-100`,
   `app/config.py:163`). The customer's order shows no ETA (`"eta_minutes": None`, `app/modules/orders/service.py:86`);
   the only ETA is serviceability's `2 + 3 x km` straight-line formula (`app/modules/serviceability/service.py:74-78`).
   Measured Bhilai roads are 1.6 to 1.9 x straight (`docs/DESIGN.md:92-95`).
5. **Two clocks.** Timestamps are naive UTC (`app/models.py:25-27`); calendar dates (use-by, harvest, "today") are India
   time, UTC + 330 min (`app/clock.py:16-21`, `app/config.py:149`). Sales statistics bucket by UTC day
   (`app/clock.py:8-9`).
6. **Delivery only happens for customers' orders.** Trips are formed from `Order` rows with status `packed`
   (`app/modules/delivery/service.py:42-51`). An `Order` is written only when a signed-in customer pays through
   `POST /v1/orders` (`app/modules/orders/service.py:160-222`); a hold paid at the hub desk makes no order
   (`app/modules/orders/service.py:4-5`, `tests/test_delivery.py:423`).
7. **Bhilai hubs sell produce only, supplied by farms only.** New hubs start empty (`app/modules/serviceability/service.py:138`);
   replenishment skips produce (`app/modules/replenishment/service.py:101-102`); produce arrives through farm listings
   and intake (section 2.17) or the demo farms (section 2.18).
8. **Gaps for a live-mode view:** no endpoint lists H3 zone cells (zones are only counted at hub opening,
   `app/modules/serviceability/service.py:171,176`); agent positions are not built (`app/modules/delivery/service.py:16-17`);
   the hub's dispatch view has area labels but no coordinates (`app/modules/delivery/service.py:386-391`).
9. **The simulator is already specified as unbuilt work:** "A simulated day" (`docs/DESIGN.md:571-583`): farmers list
   in the morning, hubs take lots in, customers order in clusters around real areas, pickers pick, trips form, agents
   deliver; report minutes order-to-door, orders per trip, km per order with and without pooling, units wasted, and
   refusals; run it through the real API with a compressed clock, picking and driving speeds as stated inputs.
   `docs/DESIGN.md:366-367` asks it to find the order rate at which pooling starts to pay.

---

## 1. Every constant in `app/config.py`

Env var = the constant's own name unless stated. Booleans are `"on"`/`"off"` strings compared to `"on"`.

### 1.1 Database, login, platform

| Constant | Default | Env var | Meaning | Line |
| --- | --- | --- | --- | --- |
| `DEFAULT_DATABASE_URL` | `postgresql://darkstore:darkstore@localhost:5432/darkstore` | none | Local development database | 8 |
| `_database_url()` | rewrites `postgres://`/`postgresql://` to `postgresql+psycopg://`; anything else (SQLite) raises | n/a | PostgreSQL + PostGIS only | 11-20 |
| `DB_SECRET_ARN` | `""` | `DB_SECRET_ARN` | AWS Secrets Manager ARN holding the DB login (RDS rotates it every 7 days) | 27 |
| `DB_SECRET_CACHE_SECONDS` | 300 | same | Reuse a fetched DB login this long | 28 |
| URL parts | `DB_PORT` 5432, `DB_NAME` `darkstore` | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Used when `DB_HOST` is set | 31-39 |
| `DATABASE_URL` | `DARKSTORE_DB`, else the DB_* parts, else the default | `DARKSTORE_DB` | The database the app opens | 44 |
| `DB_POOL_SIZE` | 10 | same | Connections kept per process | 51 |
| `DB_POOL_OVERFLOW` | 40 | same | Extra connections in a burst (keep sum >= 40 request threads) | 52 |
| `DEFAULT_JWT_SECRET` | `dev-only-change-me-not-a-real-secret` | none | Public dev secret | 55 |
| `JWT_SECRET` | the default above | `JWT_SECRET` | Signs every token and keys the door code | 56 |
| `TOKEN_MINUTES` | 30 | same | Staff token lifetime (the live WebSocket closes at expiry) | 57 |
| `DEMO_PASSWORD` | `demo` | same | Password of every seeded staff login | 59 |
| `DEMO_HISTORY_ON_RESET` | off | same | Reset also writes 60 days of sales and the demand lookups | 63 |

### 1.2 Stock, holds, expiry

| Constant | Default | Meaning | Line |
| --- | --- | --- | --- |
| `RESERVATION_TTL_MINUTES` | 10 | A checkout hold lasts this long | 66 |
| `SWEEP_INTERVAL_SECONDS` | 30 | Expired-hold sweeper period | 68 |
| `BACKGROUND_JOBS` | on | Off stops every timed job | 69 |
| `ATP_CACHE_SECONDS` | 2 | Whole-store availability list cached this long (0 = off) | 72 |
| `COUNT_AUTO_APPROVE_VALUE` | 500 (INR) | Cycle count with sum of abs(counted - system) x price at or below this applies at once | 75 |
| `EXPIRY_INTERVAL_SECONDS` | 3600 | Expired batches written off this often | 78 |
| `NEAR_EXPIRY_DAYS` | 2 | Batches within this many days get `item.near_expiry` (once per batch per day) | 79 |

### 1.3 Replenishment, forecasting, KPIs

| Constant | Default | Meaning | Line |
| --- | --- | --- | --- |
| `LEAD_TIME_DAYS` | 1 | Mother hub to hub delivery time (days) | 82 |
| `SERVICE_LEVEL_Z` | 1.65 | z for a 95% service level | 83 |
| `COVER_DAYS` | 3 | Days of demand held above the reorder point | 84 |
| `REPLENISHMENT_INTERVAL_MINUTES` | 15 | Auto-replenishment period; 0 or less switches it off | 86 |
| `MIN_REMAINING_SHELF_LIFE` | 0.5 | Refuse a batch with less than this share of shelf life left (dock and listing) | 88 |
| `FORECAST_MODEL` | `weekday_average` | `moving_average`, `weekday_average` or `exp_smoothing` | 91 |
| `FORECAST_WINDOW_DAYS` | 7 | Moving-average look-back | 92 |
| `FORECAST_TEST_DAYS` | 14 | Days replayed for backtest and for the error spread behind safety stock | 94 |
| `KPI_WINDOW_DAYS` | 30 | Look-back for wastage, on-time and fulfilment KPIs | 97 |
| `FRESH_SHELF_LIFE_DAYS` | 7 | Shelf life at or below this = "fresh" (cover target 1-2 days, not 3-5) | 99 |

### 1.4 Fulfilment (picking, packing)

| Constant | Default | Meaning | Line |
| --- | --- | --- | --- |
| `BUSY_BACKLOG_THRESHOLD` | 5 | More unpacked orders than this marks a hub `busy` | 102 |
| `PICK_STALL_MINUTES` | 5 | A picking order idle this long is stalled | 105 |
| `STALL_CHECK_SECONDS` | 60 | Stall job period | 106 |
| `RIDER_WAIT_MINUTES` | 5 | A packed bag waiting longer is listed as late | 108 |
| `BATCH_PICK_BACKLOG` | 4 | Waiting orders at which batch picking starts | 111 |
| `BATCH_SIZE` | 3 | Orders per batch walk; must be 1..26 (tote letters A-Z) | 112-114 |

### 1.5 Event relay and live feed

| Constant | Default | Meaning | Line |
| --- | --- | --- | --- |
| `RELAY_INTERVAL_SECONDS` | 0.2 | Outbox relay period | 117 |
| `RELAY_BATCH_SIZE` | 100 | Events per relay pass | 118 |
| `LIVE_PING_SECONDS` | 20 | WebSocket ping when idle | 120 |

### 1.6 Farm supply, hubs, network planning

| Constant | Default | Meaning | Line |
| --- | --- | --- | --- |
| `HUB_SEARCH_KM` | 60 | A listing goes to an open hub within this distance of the farm | 124 |
| `HUB_CANDIDATES` | 5 | Nearest hubs tried for a listing | 125 |
| `FARM_LOCATION_MAX_ACCURACY_M` | 50 | A phone GPS fix rougher than this is refused for a farm | 127 |
| `RESCUE_WITHIN_DAYS` | 1 | Batch with this many days left or fewer is sold at the rescue price | 130 |
| `RESCUE_DISCOUNT` | 0.3 | Rescue discount; must be 0 <= x < 1 | 131-133 |
| `HUB_MIN_GAP_KM` | 0.5 | A new hub may not be closer than this to any hub | 137 |
| `SERVICE_REQUEST_WEIGHT` | 5 | A customer's request for delivery counts as this many turned-away lookups | 141 |
| `SERVICE_REQUEST_NEARBY_RINGS` | 3 | "Others nearby" counted within this many H3 rings (about 1 km) | 142 |
| `DEMO_HUBS` | off | Open Bhilai's four demo hubs | 143 |
| `LISTING_MAX_KG` | 2000 | Largest lot | 144 |
| `LISTING_MAX_DAYS_AHEAD` | 7 | A lot may be listed at most this many days before harvest | 145 |
| `INTAKE_START_HOUR` | 6 | Morning drop window starts (local time) | 147 |
| `INTAKE_HOURS` | 3 | Drop window length | 148 |
| `LOCAL_UTC_OFFSET_MINUTES` | 330 | India, UTC+5:30 | 149 |
| `INTAKE_OVER_TOLERANCE` | 0.1 | A lot may weigh 10% over its listing | 150 |
| `DEMO_PRODUCE` | off | Add the 12 produce items and their units to the data | 153 |

### 1.7 Delivery

| Constant | Default | Meaning | Line |
| --- | --- | --- | --- |
| `POOL_MIN_ORDERS` | 4 | A trip is due when this many packed orders wait... | 158 |
| `POOL_MAX_WAIT_MINUTES` | 10 | ...or the oldest has waited this long | 159 |
| `TRIP_MAX_ORDERS` | 6 | Orders per trip; must be 1..8 (stops are brute-forced) | 160-162 |
| `ROAD_FACTOR` | 1.7 | Straight line to road km (measured 1.6-1.9 in Bhilai) | 163 |
| `DOOR_CODE_TRIES` | 5 | Wrong door codes before the hand-over locks | 164 |
| `DELIVERY_CHECK_SECONDS` | 30 | Trip-forming timer period | 165 |
| `AGENT_SELF_SIGNUP` | off | Anyone may sign up as an agent and choose a hub | 168 |

### 1.8 Demo automation (simulated people)

| Constant | Default | Meaning | Line |
| --- | --- | --- | --- |
| `DEMO_AUTOPACK` | off | The app picks and packs orders nobody started | 173 |
| `DEMO_AUTOPACK_SECONDS` | 45 | ...after waiting this long | 174 |
| `DEMO_AUTOPACK_CHECK_SECONDS` | 10 | ...checked this often | 175 |
| `DEMO_SUPPLY` | off | Demo farms deliver to hubs that are nearly out | 180 |
| `DEMO_SUPPLY_INTERVAL_MINUTES` | 30 | Demo supply period | 181 |
| `DEMO_SUPPLY_MIN_UNITS` | 6 | "Nearly out" = fewer units than this on sale (summed over an item's units) | 182 |

### 1.9 App users, email, monitoring, rate limit

| Constant | Default | Meaning | Line |
| --- | --- | --- | --- |
| `OTP_TTL_MINUTES` | 10 | Sign-in code lifetime | 185 |
| `OTP_MAX_ATTEMPTS` | 5 | Tries per code | 186 |
| `OTP_RESEND_SECONDS` | 60 | Minimum gap between codes | 187 |
| `OTP_MAX_PER_HOUR` | 5 | Codes per address per hour | 188 |
| `USER_TOKEN_MINUTES` | 60 | App user access token lifetime | 190 |
| `REFRESH_TOKEN_DAYS` | 30 | Refresh token lifetime | 191 |
| `EMAIL_BACKEND` | `log` | `log` writes codes to the log; `ses` sends | 194 |
| `EMAIL_FROM` | `Farm2Home <no-reply@localhost>` | Sender | 195 |
| `EMAIL_REGION` | `""` | SES region | 196 |
| `METRICS_TOKEN` | `""` | Bearer token for `/metrics` (empty = open) | 200 |
| `RATE_LIMIT_PER_SECOND` | 20 | Token bucket per client IP on open endpoints (0 = off) | 203 |
| `RATE_LIMIT_BURST` | 40 | Bucket size | 204-206 |

### 1.10 Serviceability, zones, ETA

| Constant | Default | Env var | Meaning | Line |
| --- | --- | --- | --- | --- |
| `H3_RESOLUTION` | 9 | same | Zone cell size: about 0.2 km edges, about 0.1 km2 | 211 |
| `BUSY_RADIUS_FACTOR` | 0.7 | same | A busy hub serves only cells within 0.7 x its radius | 213 |
| `NEW_SITE_RADIUS_KM` | 3.0 | same | Radius a suggested new hub would serve | 216 |
| `NO_GO_CELLS` | `[]` | `NO_GO_CELLS` (comma list of H3 cells) | Cells where no hub may be suggested | 218 |
| `PACK_MINUTES` | 2 | **none (hard-coded)** | ETA: packing time | 221 |
| `MINUTES_PER_KM` | 3 | **none (hard-coded)** | ETA: minutes per straight-line km (= 20 km/h) | 222 |
| `BUSY_PENALTY_MINUTES` | 5 | **none (hard-coded)** | ETA: extra minutes when busy | 223 |

### 1.11 Settings overridden on staging and in the recorded demo

- Staging (`infra/app.yml:178-188`): `BACKGROUND_JOBS=on`, `REPLENISHMENT_INTERVAL_MINUTES=15`, `DEMO_HISTORY_ON_RESET=on`,
  `DEMO_PRODUCE=on`, `DEMO_HUBS=on`, `DEMO_SUPPLY=on`, `AGENT_SELF_SIGNUP=on`, **`POOL_MAX_WAIT_MINUTES=0.5`**,
  **`DELIVERY_CHECK_SECONDS=10`**, `DEMO_AUTOPACK=on`, `OTP_MAX_PER_HOUR=15`; `EMAIL_BACKEND=ses` (`infra/app.yml:174`).
  Staging firewall: 3000 requests per 5 minutes per IP (`infra/app.yml:36-39`, `311-316`); a request with no
  User-Agent gets 403 (`infra/smoke.sh:26`).
- Recorded demo (`scripts/record_demo.sh:19`): `DEMO_PRODUCE=on DEMO_HUBS=on AGENT_SELF_SIGNUP=on POOL_MAX_WAIT_MINUTES=0
  EMAIL_BACKEND=log RATE_LIMIT_PER_SECOND=0 OTP_RESEND_SECONDS=0 REPLENISHMENT_INTERVAL_MINUTES=0`.
- `deploy.env.example:17-23`: `DEMO_HISTORY_ON_RESET=on`, `RATE_LIMIT_PER_SECOND=20`, `REPLENISHMENT_INTERVAL_MINUTES=0`.

### 1.12 Hard-coded constants outside `config.py` that a simulator needs

| Constant | Value | Where |
| --- | --- | --- |
| `BIN_CAPACITY` units per bin | ambient 200, chilled 150, frozen 100 | `app/modules/serviceability/service.py:25` |
| `Bin.capacity` default | 100 | `app/models.py:85` |
| `Store.radius_km` default | 3.0 | `app/models.py:67` |
| `Store.status` | `open` / `busy` / `closed` | `app/models.py:68` |
| `Store.hub_name` (mother hub) | `City Mother Hub` | `app/models.py:69` |
| `Store.capacity_kg` default | 5000 | `app/models.py:71` |
| `City.hub_radius_km` default | 3.0 | `app/models.py:53` |
| `StockLevel` defaults | reorder_point 10, target_stock 40, safety_buffer 0 | `app/models.py:283-285` |
| `VELOCITY_DAYS` (slotting) | 14 | `app/modules/slotting/service.py:18` |
| `SMOOTHING_DAYS` (exp_smoothing look-back) | 28 | `app/modules/forecasting/service.py:88` |
| `alpha` (exp_smoothing) / `weeks` (weekday_average) | 0.3 / 4 | `app/modules/forecasting/service.py:113,108` |
| `WARM_UP_DAYS` | 7 | `app/modules/forecasting/service.py:151` |
| `HISTORY_DAYS` | max(28, 28, 7) = 28 | `app/modules/forecasting/service.py:122` |
| Supply KPI targets | stock-out <= 2%, cover fresh 1-2 d / other 3-5 d, wastage <= 1%, on time >= 95%, WAPE <= 30% | `app/modules/replenishment/service.py:259-264` |
| Dashboard KPIs and targets | see section 2.19 | `app/modules/dashboard/service.py:113-128` |
| `CHART_HOURS` | 12 | `app/modules/dashboard/service.py:130` |
| `LIVE_QUEUE_SIZE` | 100 events per viewer | `app/modules/dashboard/service.py:77` |
| `MAX_CANDIDATES` (site search) | 300 | `app/modules/network_planning/service.py:20` |
| `PAID` reservation states (heatmap) | `confirmed`, `fulfilled` | `app/modules/network_planning/service.py:19` |
| `SALES_DAYS` (assortment) | 30 | `app/modules/assortment/service.py:20` |
| Stand-in riders | `R-11`..`R-15`, chosen by `job.id % 5` | `app/modules/fulfilment/riders.py:19,29` |
| Demo crate slots | `S-01`..`S-24` | `app/demo_hub.py:28` |
| `FAIL_REASONS` | `nobody_home`, `refused`, `not_found` | `app/modules/delivery/service.py:36` |
| `GRADES` | `A`, `B`, `C`, `reject` | `app/modules/farms/service.py:24` |
| `FARM_SHARE_OF_PRICE` (demo farms' ask) | 0.55 | `app/demo_supply.py:64` |
| Max units per cart line / per bin | 1000 / 100000 | `app/modules/inventory/router.py:20-21` |
| Staff roles | picker, packer, receiver, manager, ops, admin | `app/auth.py:37` |
| App user roles | customer, farmer, agent | `app/auth.py:38` |
| Self-sign-up roles | customer, farmer | `app/modules/accounts/service.py:34` |

---

## 2. Algorithms and formulas

### 2.1 Calendar, timers and the event bus

- `today()` = `(utcnow() + 330 min).date()` (`app/clock.py:16-21`).
- Timed jobs (`app/background.py:117-127`), each a loop of `job(); sleep(period)`:
  holds sweeper 30 s (`84-85`); expiry write-off + near-expiry flag 3600 s, also at start-up (`88-90`); stall check
  60 s (`93-94`); trip forming 30 s (`103-104`); replenishment every 15 min if > 0 (`97-100`); demo farms every 30 min,
  also at start-up, if `DEMO_SUPPLY` (`111-114`); demo autopack every 10 s if `DEMO_AUTOPACK` (`107-108`).
- Event bus: `publish` writes an `event_log` row in the caller's transaction and runs subscribed handlers inline
  (`app/events.py:94-99`); a relay sends unpublished rows in id order to sinks every 0.2 s, 100 per pass
  (`app/events.py:58-91`); the WebSocket sink pushes to per-store queues (`app/modules/dashboard/service.py:92-97`).

### 2.2 Forecasting (`app/modules/forecasting/service.py`)

- Daily sales per SKU = sum of `-delta` of ledger rows with `reason="sale"`, per UTC day, whole days ending yesterday
  (`23-40`). Days before a SKU's first sale are unknown, not zero (`91-96`).
- Models, all `model(history, target_day) -> units` (`103-121`):
  - `moving_average`: mean of the 7 days before the target (`103-105`).
  - `weekday_average` (**default**, `app/config.py:91`): mean of the same weekday in the last 4 weeks (`108-110`).
  - `exp_smoothing`: weights `(1 - 0.3)^n` over the last 28 days, newest n = 0 (`113-118`).
- Evaluation: backtest over the last `FORECAST_TEST_DAYS` (14) days; a day is scored only with >= 7 days of the SKU's
  history before it (`151-161`); `WAPE = sum |actual - forecast| / sum actual` (`128-129`, `175-204`);
  `compare_models` backtests all three on the same days and names the lowest WAPE (`207-214`).
  Measured on generated sales: weekday average 29.3% / 29.2% (stores 1 / 2, 14 days), 28.9% / 27.8% (28 days);
  moving average 34.4-36.1%; smoothing 35.9-39.2% (`docs/history/report/member3-supply.tex:201-203`).
- `run` (`43-80`): `daily_demand = model(history, today)`; `daily_std` = population std-dev of the model's errors on
  scored days if >= 7 scored days, else std-dev of raw daily sales on known days (`164-172`).

### 2.3 Reorder point, target stock, safety stock (`app/modules/forecasting/service.py:1-9, 72-74`)

```
L = LEAD_TIME_DAYS (1),  z = SERVICE_LEVEL_Z (1.65),  C = COVER_DAYS (3)
safety_stock  = z * daily_std * sqrt(L)
reorder_point = ceil(daily_demand * L + safety_stock)                 # line 73
target_stock  = reorder_point + max(1, ceil(daily_demand * C))       # line 74
```
Only for SKUs with `daily_demand > 0`; others keep the manual values (seed: 10 and 40, `app/seed.py:162`). A manager
can set `reorder_point` (must stay below target) or stop reordering (`app/modules/replenishment/service.py:145-178`).

### 2.4 Replenishment run (`app/modules/replenishment/service.py`)

```
in_transit[sku] = sum(qty_ordered - qty_received) over transfer orders 'created' or 'dispatched'     # 62-70
position        = on_hand - reserved + in_transit                                                    # 103
if position < reorder_point and not reorder_stopped and SKU is not produce:                          # 99-104
    qty = ceil((target_stock - position) / case_size) * case_size     # whole cases, _whole_cases    # 73-76,105
free[zone] = sum(bin capacity) - units stored - units in transit for that zone                      # 181-192
lines sorted by urgency = (ATP / daily_demand  (inf if no forecast),  -daily_demand,  name)         # 202-204
for each line: ordered = qty if qty <= free[zone] else floor(free[zone] / case) * case              # 208-211
               cut lines go into 'capped' and a replenishment.capped event                          # 214-216,109-110
one TransferOrder per run with all lines (status 'created')                                          # 115-120
```
Runs per open hub on the timer (`run_all`, `124-142`), or on `POST /v1/replenishment/run`. A process-wide lock
serialises runs (`27`, `87-88`). `stock.low` is published when `on_hand - reserved < reorder_point` (physical stock,
not ATP), once per SKU until a restock (`32-59`).

### 2.5 Transfer orders, lead time, receiving

- Lifecycle `created -> dispatched -> received` (`app/models.py:401-409`). Dispatch is a manual stand-in for the mother
  hub (`app/modules/replenishment/service.py:228-236`); receipt is a goods receipt with `transfer_order_id`, closed to
  mark it received (`app/modules/inbound/service.py:256-308`). **No code moves a truck in time**: the 1-day lead time
  feeds only the reorder point and the on-time KPI `received_at - created_at <= LEAD_TIME_DAYS`
  (`app/modules/replenishment/service.py:354-362`).
- Dock rule: a batch with `days_left < MIN_REMAINING_SHELF_LIFE * shelf_life` is `rejected`; damaged units recorded,
  never stocked (`app/modules/inbound/service.py:114-121`). Without batch/expiry, expiry = today + shelf life and batch
  `B<yymmdd>` (`108-109`).
- Putaway: tasks from `slotting.place` (`172-204`); each putaway locks the bin, checks room, receives into stock
  (sellable at once), re-checks overfill (`207-248`).

### 2.6 Slotting (`app/modules/slotting/service.py`)

- Walk sequence: every hub gets 18 bins in this order, `walk_seq` 1 nearest the packing desk: `A-01-01..A-01-04`,
  `A-02-01..04`, `A-03-01..04` (ambient, seq 1-12), `C-01-01..04` (chilled, 13-16), `F-01-01..02` (frozen, 17-18)
  (`app/modules/serviceability/service.py:107-119`).
- Velocity = units sold over the last 14 whole days / 14, sellers only (`18-25`).
- Home bins: per zone, sellers sorted by (-velocity, name) are zipped with that zone's bins by walk_seq; extra sellers
  get no home (`28-40`).
- Plan: move every fresh batch of a seller to its home; batches of non-sellers in a seller's home go to the furthest bin
  of their zone with room (one already holding that SKU first) (`48-93`). Apply moves only when the target has room,
  repeating passes until stuck (`198-237`).
- Placing new stock (`place`, `142-177`): home bin first, then bins already holding the SKU (by walk_seq), then the rest
  of the zone sorted by (current load, walk_seq), each filled only to capacity; `409 bin_full` if the zone cannot take
  it. `suggest_bin` is the single-bin version (`109-139`).
- Measured: 1% less walking overall, 8% for ambient-only orders, because chilled/frozen bins are at seq 13-18
  (`docs/handbook/parts/6-metrics.html:92`, `scripts/compare_slotting.py:102-103`).

### 2.7 FEFO allocation, pick path, picking, packing

- `allocate(store, sku, qty)` (`app/modules/inventory/service.py:767-798`): stock items with qty > 0 and
  `expiry_date >= today`, ordered by `(expiry_date, bin.walk_seq)`; free = `qty - promised` where promised = units on
  pending or scanned pick tasks of unpacked jobs (`755-764`); take greedily; returns picks and the shortfall.
- Pick tasks are numbered by `bin.walk_seq` (`app/modules/fulfilment/service.py:76-83`); a batch route is sorted by
  `(walk_seq, tote, task_id)` (`app/modules/pickpack/service.py:98-107`).
- Claiming: oldest `created` job by `(created_at, id)`, one guarded UPDATE (`app/modules/pickpack/service.py:14-54`).
  Batch: `wanted = BATCH_SIZE (3) if waiting >= BATCH_PICK_BACKLOG (4) else 1`, totes A, B, C (`64-95`).
- Short pick: found units stay, the rest are written off, re-allocated from other bins, else dropped (hold freed,
  `order.line_dropped`) and a substitute offered (`280-349`).
- Pack commits the sale: `on_hand -= qty`, `reserved -= qty`, ledger `sale`; job `packed` (or `cancelled` if nothing
  picked); publishes `order.ready_for_pickup` (`app/modules/pickpack/service.py:352-390`,
  `app/modules/inventory/service.py:686-694`).
- Busy hub: active jobs (`created`+`picking`) > 5 sets `busy`, else `open` (`app/modules/fulfilment/service.py:86-98`).
- Stall recovery: picking jobs idle >= 5 min go back to `created` if the tote is empty, else listed for a person
  (`app/modules/fulfilment/service.py:331-360`); bags packed > 5 min ago are "waiting for rider" (`363-379`).
- Walking cost models used in experiments: a walk costs `2 x max(walk_seq visited)` bin-steps
  (`scripts/compare_picking.py:29-32`); `simulate_orders.py` sleeps `step x walk_seq delta` per bin and `step x here`
  back to the desk (`scripts/simulate_orders.py:73-80`). Measured: batching saves 48% walking (30 orders: 622 vs 322
  bin-steps) (`docs/handbook/parts/6-metrics.html:91`).
- Fulfilment KPIs: p50/p90 order-to-packed, claim-to-pack, packed-to-handover; fill rate = units picked / units ordered;
  items per picker-hour with overlapping batch time counted once per picker (`app/modules/fulfilment/service.py:247-301`).

### 2.8 ATP, the shop's safety margin, the cache

```
ATP = max(0, qty_on_hand - qty_reserved - safety_buffer)            # app/modules/inventory/service.py:59-63
```
`safety_buffer` (default 0, `app/models.py:283`) hides units from customers but not from replenishment or picking
(`app/models.py:273-277`); set per hub and SKU with `PUT /v1/stores/{id}/stock-settings/{sku}`
(`app/modules/inventory/router.py:63-69`). Seed: milk in store 1 has buffer 2 (`app/seed.py:160`). The whole-store
list is cached 2 s and cleared on any stock write (`app/cache.py`, `app/config.py:72`); holds never read the cache.
The shop (`GET /v1/stores/{id}/shop`) = availability + facts of the batch picked next (use-by, and for a farm lot
`L<listing>` its grade, harvest date, farm) + rescue offer (`app/modules/catalogue/service.py:34-95`).

### 2.9 Cart holds and their expiry (`app/modules/inventory/service.py`)

- `reserve`: for each line one conditional UPDATE `WHERE on_hand - reserved - safety_buffer >= qty` adds to
  `reserved`; any line failing rolls back the whole cart (`409 insufficient_stock`) (`135-209`, condition `163-172`).
  `expires_at = now + 10 min` (`196`). `order_id` is the idempotency key (`126-158`).
- States: `held -> confirmed -> fulfilled`, or `held -> released / expired`; `cancelled` after a paid cancel
  (`app/models.py:322-333`, `248`).
- `confirm` after expiry releases it and answers `409 hold_expired` (`212-231`); the sweeper releases holds past
  `expires_at` every 30 s (`270-278`).
- The mobile app shows a countdown with "hurry" at 120 s (`mobile/src/components/HoldCountdown.tsx:10`) and refreshes
  the bill every 20 s (`mobile/src/api/queries.ts:164`).

### 2.10 Prices, bills, rescue price

```
in_rescue(batch) = (expiry_date - today).days <= RESCUE_WITHIN_DAYS (1)            # app/modules/catalogue/service.py:24-26
rescue_price(p)  = float(max(1, round(p * (1 - RESCUE_DISCOUNT))))  # Python round = round-half-to-even; 30% off  # 29-31
shop rescue units = min(free units in rescue batches, ATP)                         # 87
```
- An order's lines are priced by the units its pick tasks will take (FEFO): units from in-rescue batches at the rescue
  price, the rest at full price (`app/modules/orders/service.py:104-120`, `231-246`).
- Bill: `item_total = sum(qty x list_price)`, `savings = sum(qty x (list_price - unit_price))`,
  `total = item_total - savings + delivery_fee` (`app/modules/orders/service.py:53-58`); `delivery_fee` is always 0
  (`217`); payment is a stand-in (`app/models.py:520`).
- A bill dearer than the shown `expected_total` (+0.005) is refused `409 price_changed`, hold kept (`145-157`).
- Dropped units are refunded dearest first (`273-289`).

### 2.11 Substitute choice (`app/modules/pickpack/service.py:183-207`)

Candidates = SKUs in the hub's availability with the **same category**, a different id, and `price <= missing price`;
options = those with `ATP >= qty`; choose `min by (abs(price - missing price), price, name)`. Only an offer; accepting
holds it with the same conditional UPDATE (`app/modules/inventory/service.py:318-367`) and charges
`qty x substitute price` (`app/modules/pickpack/service.py:261-264`, `app/modules/orders/service.py:292-304`). For
produce the category is the item name (`app/seed.py:208-211`), so the only substitute is another, no dearer unit of
the same item (e.g. Tomato 500 g for Tomato 1 kg, unit for unit).

### 2.12 Delivery: pooling, trip formation, stop order, agents (`app/modules/delivery/service.py`)

```
queue  = packed orders at hub not on a trip, ordered by (packed_at, id)                         # 42-51
due    = len(queue) >= POOL_MIN_ORDERS (4)  or  now - queue[0].packed_at >= POOL_MAX_WAIT (10 min)   # 54-59
bearing(hub, order) = atan2(sin dLng * cos lat2,
                            cos lat1 * sin lat2 - sin lat1 * cos lat2 * cos dLng) in degrees mod 360  # 62-68
load   = queue if len(queue) <= TRIP_MAX_ORDERS (6)
         else [queue[0]] + the 5 others with the smallest angular gap
                min(|b - b0| mod 360, 360 - ...) to queue[0]'s bearing; ties: longer wait first  # 71-85
route  = the permutation of load minimising
         d(hub, s1) + sum d(si, si+1) + d(sn, hub)   (haversine km; first of equal rounds kept)  # 88-100
trip.km = round(best_straight_km * ROAD_FACTOR (1.7), 2)                                        # 100
agent  = on-duty agent of that hub with the earliest free_since (then lowest user_id),
         claimed by a guarded UPDATE setting free_since = NULL                                   # 103-119
```
- `form_trips` loops while a trip is due and an agent is free, under a per-hub advisory lock (`122-148`). It runs when an
  order is packed (`159-164`), an agent goes on duty (`233-251`), a trip ends (`288-304`), and on the timer (`151-156`).
- Trip `assigned -> out` when every bag is loaded (`268-285`), `-> done` when every stop is delivered or failed
  (`288-304`); the agent is free again from `done` (`297-298`). Stops: `waiting -> loaded -> delivered | failed`
  (`app/models.py:589-603`).
- Order statuses: `confirmed -> packed -> pooled -> out_for_delivery -> delivered | delivery_failed`, or `cancelled`
  (`app/models.py:509`, `app/modules/orders/service.py:28-32`).
- Door code (`app/modules/orders/service.py:61-66`):
  `digest = HMAC-SHA256(key=JWT_SECRET, msg="door-code:" + order_id)`; `code = int.from_bytes(digest[:4], "big") % 10000`,
  four digits zero-padded; never stored; shown to the customer while `pooled` or `out_for_delivery` (`83`). A wrong code
  is counted; at 5 tries the stop locks (`409 code_locked`) (`app/modules/delivery/service.py:315-337`).
- Failure reasons `nobody_home | refused | not_found`; the bag "comes back"; what the hub does with it is not built
  (`app/modules/delivery/service.py:16-17`, `340-351`).
- Brute force is fine to 8 stops (40,320 orders) (`docs/DESIGN.md:397`); trips capped at 6 (`docs/DESIGN.md:405`).

### 2.13 Distance model and speeds

- Haversine, R = 6371 km (`app/modules/serviceability/service.py:28-34`); PostGIS `ST_Distance(geography, point, false)`
  (sphere) for nearest-hub and within-radius queries (`42-71`); same haversine in the phone app (`mobile/src/lib/geo.ts:4-10`).
- Road km = straight x 1.7, used for trip km only (`app/modules/delivery/service.py:100`). Measured in Bhilai on
  24 Nov: Civic Centre hub to Nehru Nagar 3.1 km straight, 5.8 km by road; five points 1.6-1.9x (`docs/DESIGN.md:92-95`).
- Serviceability ETA (`app/modules/serviceability/service.py:74-78`, `app/config.py:221-223`):
  `eta = ceil(2 + 3 x km_to_cell_centre (+5 if busy))`, i.e. 20 km/h straight-line.
- Phone mock only: `eta = ceil(20 + 4 x km + busy)` (`mobile/src/api/mock/client.ts:305`).
- Measured road speeds (Amazon Location, `docs/DESIGN.md:83-86`): hub to Supela 2.6 km in 6.6 min (23.6 km/h, derived);
  scooter, farm 14.6 km straight away to hub, 19.5 km in 32 min (36.6 km/h, derived; 1.34x); best 4-stop round
  21.9 km in 47 min (28.0 km/h, derived). The handbook says real picking and riding speeds are not measured
  (`docs/handbook/parts/6-metrics.html:122`).

### 2.14 H3 zones, serviceability, nearest hub

- Resolution 9: average edge 0.2008 km, cell area 0.1053 km2 (derived, h3 4.5.0; config says "~0.2 km", `app/config.py:208-211`).
- `rebuild_zones` (`app/modules/serviceability/service.py:81-104`): for each hub, `rings = ceil(radius / edge) + 1`
  (16 for 3 km, derived); every cell of `grid_disk(home_cell, rings)` whose centre is within the hub's radius is claimed;
  where hubs overlap the nearer hub wins (a Voronoi split inside the radius). Stored as `store_zones(h3_cell,
  store_id, distance_km)` (`app/models.py:117-122`). A lone 3 km hub has 257 cells, a 2 km hub 114 (derived).
- `check(lat, lng)` (`219-245`): cell lookup; closed hub serves nobody; busy hub only cells with
  `distance_km <= 0.7 x radius` (`179-187`); answer has `store_id`, distance to the cell centre, ETA and the cell. An
  unserved lookup is saved as a miss (cell + time only) and answers the nearest hub and its distance.
- Nearest hub: `ORDER BY location <-> point LIMIT 1` on the GiST index, excluding closed hubs (`42-53`).
  `stores_covering` (ST_DWithin on each hub's own radius) exists but nothing calls it (`56-71`).
- Placing an order requires the address's cell to belong to the holding hub (`app/modules/orders/service.py:178-183`).

### 2.15 Opening a hub (`app/modules/serviceability/service.py:130-176`, `router.py:43-67`)

City = the named slug or the nearest city centre; site must be within `city.radius_km` (`422 outside_city`); name
unique ignoring case (`409 name_taken`); at least 0.5 km from every hub, closed included (`409 hub_too_close`);
radius = `city.hub_radius_km` unless given (0.5-10 km); optional `capacity_kg` 100-100000; creates 18 bins, rebuilds
all zones, publishes `store.opened`, makes logins `picker<id> packer<id> receiver<id> manager<id>`.

### 2.16 Network planning (`app/modules/network_planning/service.py`)

```
unmet[cell] = misses in last `days` + SERVICE_REQUEST_WEIGHT (5) * distinct customers who asked there   # 36-42
candidates  = cells with unmet demand, minus NO_GO_CELLS and every cell already in a zone;
              the 300 busiest                                                                         # 73-81
reach[site] = demand cells within NEW_SITE_RADIUS_KM (3.0) of the site's centre
              (searched over grid_disk(site, ceil(3.0/edge)+1))                                       # 79-85
repeat k (default 3, max 10) times: pick the site maximising (gain = sum unmet covered,
              -sum unmet * km); remove the covered demand; stop when no gain                          # 86-103
```
- Heatmap: per cell, paid reservations carrying `h3_cell` (status confirmed or fulfilled), misses and requests in the
  last `days` (default 30), with the cell's centre and boundary polygon (`45-60`). Reservations get `h3_cell` from the
  caller (`app/modules/inventory/router.py:38-49`).
- Coverage (demand points `{lat, lng, orders}`): covered if the nearest open hub is within its radius; suggestion =
  order-weighted centroid of the uncovered points (`106-135`, router `12-24`).
- "Asks for delivery": `POST /v1/service-requests` keeps (user, cell) once, answers how many other customers asked
  within 3 rings (37 cells, about 1 km, derived) (`app/modules/serviceability/service.py:190-216`).
  The weight 5 is a stated guess (`docs/DESIGN.md:180`).

### 2.17 Farm intake (`app/modules/farms/service.py`)

- Farm location: GPS fix accepted only if accuracy <= 50 m (`71-75`).
- Listing (`171-204`): harvest <= today + 7 days (`183-185`); qty <= 2000 kg (`app/modules/farms/router.py:21`);
  drop slot = the next 06:00-09:00 IST window that has not started and is not before the harvest date (`143-149`);
  refused `too_old` if `shelf_life - (drop_date - harvest_date).days < 0.5 x shelf_life` (`187-193`).
- Hub choice (`117-140`): open hubs within 60 km of the farm (ST_DWithin), nearest 5 by KNN, first one that has bins
  of the item's temperature zone and room: `capacity_kg x 1000 - (sum stock qty x unit_grams + sum listed qty_g) >=
  lot grams` (`107-114`).
- Intake (`278-329`): received <= listed x 1.1 (`293-296`); grade chosen by the receiver, `A | B | C | reject`
  (`reject` rejects everything) (`297-303`); `accepted = received - rejected`; units = `floor(accepted_g /
  unit_grams)` of the smallest unit unless packs are given (`257-275`); `trim = accepted - sum(units x grams)`
  (`308`); batch `L<listing id>`, expiry = harvest + shelf life (`306`, `312`); a goods receipt is opened with the
  units on the dock, then put away bin by bin (section 2.5). No automatic grading exists.
- Farm rejection rate (30 days) = rejected kg / received kg (`94-102`).

### 2.18 Demo farms and the demo hub (simulated people, real code paths)

- `demo_supply.top_up` (`app/demo_supply.py:112-153`): for every open hub in a city with demo farms, for each produce item
  whose ATP summed over its units is < 6 (`141`), one lot from farm `city_farms[(store.id + item_index) % n_farms]`
  (round-robin, **not nearest**, `143`); the listing skips hub choice and slot rules (`91-94`), then real intake and
  putaway (`97-109`). Lot shapes in `LOTS` (`50-63`), section 3.7.
- `demo_hub.pack_waiting` (`app/demo_hub.py:51-75`): any `created` job older than 45 s is claimed by `demo-picker`,
  every line scanned (or reported short), packed into the first free slot `S-01..S-24`. Measured on staging: 50 s
  payment to packed (`docs/handbook/parts/6-metrics.html:17`).

### 2.19 KPIs and targets (what the ops page judges)

`app/modules/dashboard/service.py:113-128`: order-to-packed p90 <= 120 s; fill rate >= 99%; picker productivity >= 100
items per picker-hour; packed-to-rider p90 <= 300 s; inventory accuracy >= 99.5%; stock-out rate <= 2%; SKUs within
days-of-cover 100% (fresh 1-2 d, others 3-5 d); wastage <= 1% of sales value; transfers on time >= 95%; forecast WAPE
<= 30%; event relay lag <= 30 s. Supply KPI formulas: `app/modules/replenishment/service.py:277-370` (days of cover =
ATP / daily demand; wastage = value written off as expiry or damage / value sold).

---

## 3. Seed and demo data

No data lives in migrations (`migrations/versions/*.py` only create tables; PostGIS extension at
`migrations/versions/0004_cities_and_postgis.py:29`).

### 3.1 Cities (`app/seed.py:30-33`)

| slug | name | tier | centre lat | centre lng | built-up radius km | new-hub radius km |
| --- | --- | --- | --- | --- | --- | --- |
| bangalore | Bangalore | 1 | 12.9716 | 77.5946 | 18.0 | 2.0 |
| bhilai | Bhilai | 2 | 21.1938 | 81.3509 | 8.0 | 3.0 |

### 3.2 Hubs

Ids are those of a fresh database with `DEMO_HUBS=on` (confirmed for staging in `README.md:30-32`). Grocery hubs are
given radius 3.0 explicitly (`app/seed.py:134`), not Bangalore's 2.0. H3 cells and zone counts are derived with all six
hubs open.

| id | name (code) | lat | lng | radius km | source | home H3 cell (res 9) | zone cells | km to city centre |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | DS-01 Central | 12.9716 | 77.5946 | 3.0 | `app/seed.py:37` | 8960145b483ffff | 258 | 0.00 |
| 2 | DS-02 North | 13.0350 | 77.5970 | 3.0 | `app/seed.py:38` | 8961892cd6bffff | 263 | 7.05 |
| 3 | BH-01 Civic Centre | 21.1938 | 81.3509 | 3.0 | `app/seed.py:108` | 893cb0374b7ffff | 209 | 0.00 |
| 4 | BH-02 Nehru Nagar | 21.2090 | 81.3260 | 3.0 | `app/seed.py:109` | 893cb0ad84bffff | 159 | 3.09 |
| 5 | BH-03 Durg | 21.1904 | 81.2849 | 3.0 | `app/seed.py:110` | 893cb032cb3ffff | 247 | 6.85 |
| 6 | BH-04 IIT Bhilai | 21.2400 | 81.3170 | 3.0 | `app/seed.py:111` | 893cb0adcbbffff | 220 | 6.22 |

Bhilai hub-to-hub km (derived): BH-01/BH-02 3.09, BH-01/BH-03 6.85, BH-01/BH-04 6.22, BH-02/BH-03 4.74,
BH-02/BH-04 3.57, BH-03/BH-04 6.44. All hubs: status `open`, `capacity_kg` 5000, 18 bins (`app/models.py:67-71`).
Bhilai hubs carry nothing until produce arrives; a `StockLevel` row is created on first receipt
(`app/modules/inventory/service.py:379-383`).

### 3.3 Bins per hub (`app/modules/serviceability/service.py:25, 107-119`)

| codes | zone | walk_seq | count | capacity each | zone total |
| --- | --- | --- | --- | --- | --- |
| A-01-01..A-01-04, A-02-01..A-02-04, A-03-01..A-03-04 | ambient | 1-12 | 12 | 200 | 2400 |
| C-01-01..C-01-04 | chilled | 13-16 | 4 | 150 | 600 |
| F-01-01..F-01-02 | frozen | 17-18 | 2 | 100 | 200 |

### 3.4 Grocery SKUs (Bangalore hubs; `app/seed.py:43-60`, case sizes `71-77`)

Id = position on a fresh database; barcode `890` + 10-digit id (`app/seed.py:120`). Home bin = round robin per zone in
list order (`app/seed.py:140-143`). Rescue price (derived with the rule in 2.10).

| id | name | category | storage | shelf life d | price INR | case | home bin | rescue |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Toned milk 500 ml | Milk | chilled | 3 | 28 | 12 | C-01-01 | 20 |
| 2 | Curd 400 g | Curd | chilled | 7 | 35 | 12 | C-01-02 | 24 |
| 3 | Paneer 200 g | Paneer | chilled | 10 | 90 | 10 | C-01-03 | 63 |
| 4 | White bread 400 g | Bakery | ambient | 4 | 45 | 10 | A-01-01 | 31 |
| 5 | Eggs (pack of 6) | Eggs | ambient | 14 | 60 | 6 | A-01-02 | 42 |
| 6 | Bananas (6 pcs) | Fruits | ambient | 4 | 40 | 6 | A-01-03 | 28 |
| 7 | Basmati rice 1 kg | Rice | ambient | 365 | 140 | 10 | A-01-04 | 98 |
| 8 | Wheat atta 5 kg | Flour | ambient | 120 | 245 | 4 | A-02-01 | 172 |
| 9 | Sugar 1 kg | Sugar | ambient | 365 | 48 | 10 | A-02-02 | 34 |
| 10 | Tea 250 g | Beverages | ambient | 365 | 130 | 12 | A-02-03 | 91 |
| 11 | Instant noodles (pack of 4) | Noodles | ambient | 240 | 56 | 12 | A-02-04 | 39 |
| 12 | Potato chips 90 g | Chips | ambient | 120 | 30 | 24 | A-03-01 | 21 |
| 13 | Sunflower oil 1 L | Oil | ambient | 270 | 155 | 12 | A-03-02 | 108 |
| 14 | Vanilla ice cream 500 ml | Frozen | frozen | 180 | 120 | 6 | F-01-01 | 84 |
| 15 | Frozen green peas 500 g | Frozen | frozen | 270 | 95 | 10 | F-01-02 | 66 |
| 16 | Bath soap (pack of 3) | Personal care | ambient | 730 | 99 | 12 | A-03-03 | 69 |

Opening stock (`app/seed.py:98, 140-179`): 30 units of each SKU in each Bangalore hub, batch `B-OPEN`, expiry = today +
shelf life, reorder point 10, target 40, opening receipt dated 8 days ago. Planted cases: store 1 milk = 6 units
`M-OLD` (expiry today+1) in its home bin + 24 `M-NEW` in `C-01-04`, safety buffer 2; store 1 bread = 4; store 1 ice
cream = 1; store 2 bananas = none (`app/seed.py:3-8, 147-160`). Seven days of sales history, store 1 only, oldest first:
milk 18,22,20,25,19,21,23; bread 12,10,14,11,13,12,15; eggs 6,8,7,9,6,7,8; chips 5,4,6,5,7,4,5 (`app/seed.py:63-68`).

### 3.5 Produce items and units (`app/seed.py:83-96`; added only with `DEMO_PRODUCE`, `app/seed.py:181-182, 195-213`)

Item ids 1-12 in list order; unit SKUs follow the 16 groceries (ids 17-29 on a fresh database), barcode `891` +
10-digit running number, `case_size` 1, category = item name (`app/seed.py:206-211`). Prices are made up; shelf lives
follow HLD 15 (`app/seed.py:79-82`).

| item | family | storage | shelf life d | unit label | grams | price INR | rescue |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Tomato | vegetables | chilled | 5 | 500 g / 1 kg | 500 / 1000 | 24 / 45 | 17 / 31 |
| Onion | vegetables | ambient | 30 | 1 kg | 1000 | 38 | 27 |
| Potato | vegetables | ambient | 30 | 1 kg | 1000 | 32 | 22 |
| Carrot | vegetables | chilled | 10 | 500 g | 500 | 30 | 21 |
| Cauliflower | vegetables | chilled | 5 | 1 piece (400-600 g) | 500 | 35 | 24 |
| Okra | vegetables | chilled | 4 | 250 g | 250 | 20 | 14 |
| Brinjal | vegetables | chilled | 6 | 500 g | 500 | 28 | 20 |
| Green chilli | vegetables | chilled | 7 | 100 g | 100 | 12 | 8 |
| Spinach | leafy | chilled | 2 | 250 g | 250 | 22 | 15 |
| Coriander | herbs | chilled | 3 | 1 bunch (about 100 g) | 100 | 15 | 10 |
| Banana | fruits | ambient | 5 | 6 pieces (about 600 g) | 600 | 42 | 29 |
| Guava | fruits | chilled | 5 | 500 g | 500 | 48 | 34 |

Nine of twelve items need chilled bins (600 units per hub); only Onion, Potato and Banana are ambient.

### 3.6 Demo farms (`app/demo_supply.py:34-46`)

All owned by one account `demo-farms@farm2home.invalid` that cannot sign in (`app/demo_supply.py:28-29`). Distances to
Bhilai hubs derived.

| city | farm | lat | lng | nearest hub (km) |
| --- | --- | --- | --- | --- |
| bhilai | Patan Road Farm | 21.105 | 81.420 | BH-01 12.20 |
| bhilai | Utai Vegetable Growers | 21.118 | 81.381 | BH-01 8.99 |
| bhilai | Dhamdha Orchard | 21.330 | 81.335 | BH-04 10.18 |
| bhilai | Ahiwara Greens | 21.300 | 81.405 | BH-04 11.30 |
| bangalore | Devanahalli Fields | 13.230 | 77.700 | |
| bangalore | Hoskote Vegetable Growers | 13.070 | 77.790 | |
| bangalore | Kanakapura Orchard | 12.700 | 77.450 | |

Recorded-demo farm GPS: `21.10, 81.45`, accuracy 18 m, 14.64 km from BH-01 (derived) (`scripts/record_demo.py:46`).

### 3.7 Demo lot shapes and cadence (`app/demo_supply.py:50-64`)

Cadence: every 30 min per hub and item with < 6 units on sale (`app/config.py:180-182`). Ask price =
`round(unit price / unit grams x 1000 x 0.55)` per kg (`app/demo_supply.py:92`). Units, trim (derived from the intake
rules):

| item | kg brought | kg rejected | grade | days since harvest | ask INR/kg | units packed | trim kg |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Tomato | 12 | 0.5 | A | 0 | 26 | 23 x 500 g | 0 |
| Onion | 15 | 0.3 | A | 1 | 21 | 14 x 1 kg | 0.7 |
| Potato | 15 | 0.4 | A | 2 | 18 | 14 x 1 kg | 0.6 |
| Carrot | 8 | 0.2 | A | 0 | 33 | 15 | 0.3 |
| Cauliflower | 9 | 0.5 | B | 0 | 38 | 17 | 0 |
| Okra | 4 | 0.1 | A | 0 | 44 | 15 | 0.15 |
| Brinjal | 6 | 0.2 | A | 0 | 31 | 11 | 0.3 |
| Green chilli | 2 | 0.0 | A | 0 | 66 | 20 | 0 |
| Spinach | 4 | 0.1 | A | 1 | 48 | 15 | 0.15 |
| Coriander | 2 | 0.0 | A | 0 | 82 | 20 | 0 |
| Banana | 9 | 0.6 | A | 0 | 38 | 14 | 0 |
| Guava | 6 | 0.3 | B | 0 | 53 | 11 | 0.2 |

Spinach arrives a day old so one item is always at the rescue price (`docs/DESIGN.md:601`; `app/demo_supply.py:49`).
The Tomato 23-unit figure matches `tests/test_demo_supply.py:79`. Measured: first top-up brought 71 lots across 6 hubs
(`docs/handbook/parts/6-metrics.html:18`); one real lot: 20.4 kg onions arrived, 0.3 kg rejected, 20 packs, 0.1 kg trim
(`docs/handbook/parts/6-metrics.html:124`).

### 3.8 People

- Staff (`app/seed.py:100-101, 240-255`): per hub `picker<id>`, `packer<id>`, `receiver<id>`, `manager<id>`; city-wide
  `ops` and `admin`; all with `DEMO_PASSWORD` (`demo` locally; a secret on staging, `README.md:33-35`). `admin` passes
  every role check (`app/auth.py:139-145`); hub staff may act only on their hub (`app/auth.py:148-153`).
- App users (customer, farmer, agent) sign in by emailed six-digit code (`app/config.py:184-191`); customers and farmers
  self-register, agents only with `AGENT_SELF_SIGNUP` or `POST /v1/admin/agents` / `POST /v1/admin/users`
  (`app/modules/accounts/service.py:34, 93-94`; `app/modules/delivery/router.py:78-82`).
- **No demo customers or agents are seeded.** The recorded demo uses `ravi.farmer@example.com`,
  `asha.customer@example.com`, `kiran.agent@example.com` (`scripts/record_demo.py:48`). Tests mint users in-process:
  a `User` row plus `auth.make_user_token(user.id, role)` (`tests/test_delivery.py:19-32`, `tests/test_orders.py:22-32`).

### 3.9 Demand points

- Preset delivery areas in the phone app (`mobile/src/features/location/presetAreas.ts:13-32`):

| area | lat | lng | serving hub (derived) | km to nearest hub |
| --- | --- | --- | --- | --- |
| IIT Bhilai | 21.2444 | 81.3176 | BH-04 (0.66 to cell centre; measured 0.66 on staging, `docs/handbook/parts/6-metrics.html:20`) | 0.49 |
| Civic Centre | 21.1938 | 81.3509 | BH-01 | 0.00 |
| Supela | 21.207 | 81.344 | BH-01 | 1.63 |
| Nehru Nagar | 21.209 | 81.326 | BH-02 | 0.00 |
| Smriti Nagar | 21.219 | 81.318 | BH-02 | 1.39 |
| Risali | 21.165 | 81.34 | none (3.4 km from BH-01) | 3.40 |
| Durg Station Road | 21.1904 | 81.2849 | BH-03 | 0.00 |
| Kumhari | 21.266 | 81.519 | none | 19.18 |
| Bangalore: MG Road 12.9756, 77.605; Indiranagar 12.9719, 77.6412; Koramangala 12.9352, 77.6245; HSR Layout 12.9116, 77.6474; Hebbal 13.0358, 77.597; Whitefield 12.9698, 77.75 | | | | |

- Lookup clusters (`scripts/generate_demand.py:30-44`), Gaussian scatter with `spread_km` = 1 s.d.:
  Bangalore: around DS-01 (12.975, 77.600, 1.0 km, 60), around DS-02 (13.030, 77.596, 1.0 km, 40), south-east no store
  (12.905, 77.650, 0.6 km, 50), west no store (12.960, 77.500, 0.6 km, 15). Bhilai: around BH-01 (21.197, 81.348,
  1.0 km, 40), Risali (21.160, 81.338, 0.5 km, 35), Kumhari (21.266, 81.519, 0.5 km, 12).
- Web customer station presets are Bangalore only (`web/index.html:41-43`).
- Phone mock data (not the backend; mock mode only): different hub list and radii, e.g. Civic Centre radius 4
  (`mobile/src/api/mock/data.ts:4-18`), mock farm names Sahu Farm Patan, Verma Vegetable Farm Dhamdha, Chandrakar
  Orchard Gunderdehi, Nirmalkar Greens Utai (`mobile/src/api/mock/data.ts:21-27`), tier-1 price factor 1.2 (`:37`).

### 3.10 Generated sales (`scripts/generate_sales.py:35-82`)

Poisson units per SKU per day: base by category Milk/Curd/Eggs/Paneer 20, Bakery 12, Rice/Flour/Sugar/Oil 4, Frozen 2,
others 3 (produce falls here); x1.35 Sat/Sun; x2 on festival days 14 and 42 days ago; one sale row per day at an hour
drawn from 07-23 IST with 19:00-20:59 weighted 4x; default 60 days, seed 42, seed mixed with store id.

---

## 4. Existing simulation and experiment code

| file | what it does | inputs | outputs | reuse for a simulator |
| --- | --- | --- | --- | --- |
| `scripts/simulate_orders.py` | Places N random paid carts (1-3 SKUs, 1-2 each, `:41-56`), then P scripted pickers claim (`next-batch` or `next-task`), walk sleeping `step` s per walk_seq step, scan, walk back, pack (`:59-84`); reads fulfilment metrics and runs the stock audit | `--orders 100 --pickers 1 --step 0.05 --single --seed 7`; scratch DB, in-process TestClient, staff tokens minted with `auth.make_token` (`:107-125, 158-181`) | KPI table vs HLD targets, stock audit | The template for "through the real API with a compressed clock": picker agent loop, token minting, scratch DB. Only store 1, no customers, no delivery |
| `scripts/generate_demand.py` | Serviceability lookups scattered around cluster centres (`:54-66`); misses feed planning | `--seed 7`; app DB | lookups and misses counts | Cluster definitions and Gaussian sampling for customer demand points |
| `scripts/generate_sales.py` | 60 days of seeded Poisson sales into the ledger as balanced `history` rows (`:105-149`) | `--store --days 60 --seed 42` | ledger rows | `draw_history` / `_poisson` (`:52-82`) are pure functions: a ready daily-demand generator with weekday, festival and evening-peak shape |
| `scripts/compare_picking.py` | Same orders, one-at-a-time vs batches; distance = 2 x furthest walk_seq (`:29-32, 72-99`) | `--orders 30 --batch 3 --seed 7`; scratch DB, service calls | walks, bin-steps, saving | Walking-cost model for the in-hub 3D scene |
| `scripts/compare_slotting.py` | Orders drawn by 14-day velocity (`:27-37`), walk before and after applying the slotting plan (`:60-76`) | `--orders 200 --seed 7`; scratch DB + 60 days sales | average walk before/after | Velocity-weighted order generator; shows bin re-slotting |
| `scripts/load_test.py` | 8 threads for 60 s: 45% availability, 45% serviceability (around 12.975, 77.600 +/-0.01 deg), 10% holds of which 1 in 5 paid (`:52-69`) | running app with `RATE_LIMIT_PER_SECOND=0`; `--url --seconds --workers --store --reset` | per-endpoint count, 409/429/5xx, p50/p99 | Request-mix and percentile code (`percentile`, `:36-39`) |
| `scripts/load_checkout.py` | Resets, leaves exactly U units of one SKU, B buyers hold 1 unit at one instant behind a barrier (`:51-103`), checks no oversell and audit (`:106-138`) | `--url --buyers 200 --units 50 --store --sku`; wipes data, local only | pass/fail, p50/p99 | Contention scenario ("last unit" race) |
| `scripts/bench_availability.py` | ATP cache off vs on, a hold every 13 reads (`:44-64`) | `--requests 2000 --write-every 13`; scratch DB | median, p99, hit rate | Not needed for a simulator |
| `scripts/hub_intake.py` | Stdlib-only client: login as `receiver<store>`, take the oldest expected lot, intake, put away each task, close (`:39-78`) | `--url --store --listing --received --rejected --grade --remarks`; `STAFF_PASSWORD` env | printed lot result | A live-mode "receiver" actor; the exact call sequence for intake |
| `scripts/record_demo.py` | Playwright drives the phone web build and hub pages end to end: farmer lists 40 kg tomatoes, hub weighs 39.5/1.5 kg grade A, customer (Supela) orders, picker packs, agent delivers with the code read from the customer's screen | running API, web builds, `API_URL`, `APP_URL`, `MOCK_URL`, `API_LOG` (`:35-48`) | screenshots, videos, `captions.json` | The end-to-end storyline and timings (`PAUSE` 1.7 s); `code_for` reads OTP codes from the API log (`:83-92`) |
| `scripts/record_demo.sh` | Starts the API with demo settings (`:19`), seeds sales and demand, builds the phone web app, runs the recorder | dev server paths | `/tmp/f2h-demo` | Reference environment for a reproducible run |
| `scripts/compose_demo.py` | ffmpeg: captions + title cards into one MP4 (`:27-37, 94-109`) | recorder output dir | `farm2home-demo.mp4` | Not needed |
| `scripts/scratch.py` | `use_scratch_database()`: creates `scratch_<hex>` DB on the same server, points `DARKSTORE_DB` at it, drops it at exit (`:42-48`) | `DARKSTORE_DB` | throwaway DB | Run the real backend as a simulation engine without touching data |
| `app/demo_hub.py` | Autopacker (section 2.18) | config | packed order ids | A ready "hub picker" actor; replace the 45 s with a picking-time model |
| `app/demo_supply.py` | Demo farms top-up (section 2.18) | config | lots arrived | A ready "farm" actor; farm choice is round-robin, not nearest |
| `app/seed.py` | Demo data and `reset()` (`:277-287`) | env flags | seeded DB | Single source of cities, hubs, SKUs, produce, bins, staff |

Tests are executable specs of the same rules, e.g. pooling and routing (`tests/test_delivery.py:117-260`), hub opening
and Bhilai zones (`tests/test_open_hub.py:200-218`), requests weighting (`tests/test_service_requests.py:85`).

---

## 5. Front-end pages

### 5.1 `web/network.js` + `web/network.html` (network planning map)

- Library: **Leaflet 1.9.4** from unpkg (`web/network.html:11-12, 61-62`). Tiles: **OpenStreetMap public tiles**
  `https://tile.openstreetmap.org/{z}/{x}/{y}.png`, maxZoom 18, OSM attribution (`web/network.js:22-25`).
- Data (all as the `ops` user, `web/network.js:27-36`): `GET /v1/stores`, `/v1/network-planning/heatmap`,
  `/v1/network-planning/suggestions`, `/v1/cities` (`:54-59`).
- Layers in one `layerGroup` (`:15`): a circle per hub (radius_km x 1000 m, permanent tooltip "name (status)")
  (`:66-70`); H3 polygons from `boundary` for `orders` then `misses`, opacity `0.3 + 0.6 x count / max` (`:44-51,
  71-72`); suggested sites as dashed circles plus markers "Site n: +N customers" (`:73-80`). Colours from CSS variables
  `--map-zone`, `--map-orders`, `--map-misses`, `--map-site`, `--map-ink` (`:5-6`).
- City view fits `radius_km x 2000 x 1.2` m around the centre (`:97-99`); "Open a hub here" re-logs in as `admin` and
  `POST /v1/admin/stores` with an Idempotency-Key (`:114-135`). Polls nothing; Refresh button (`:137-147`).

### 5.2 `web/ops.js` + `web/ops.html` (ops dashboard)

- KPIs: `GET /v1/stores/{store}/kpis` (needs_action, kpis, orders_per_hour) and `GET /v1/dashboard/overview` every
  15 s (`web/ops.js:4, 116-129, 195`). Chart: plain CSS bars, no chart library (`web/ops.js:79-91`, `web/ops.html:44`).
- Live: **WebSocket** `ws(s)://host/v1/ws/events?store_id=N`, sends the bearer token as the first message, handles
  `connected` / `ping` / events, refreshes 200 ms after a burst, reconnects every 3 s (`web/ops.js:146-182`); recent
  events `GET /v1/events?store_id=&limit=15` (`:138-143`). No SSE anywhere.

### 5.3 `web/app.js` + `index.html` (hub desk: customer, picker, store side by side)

Customer station: serviceability, availability, hold (`POST /v1/reservations`), pay (`/confirm`), cancel, tracking
every 3 s (`web/app.js:30-260`). Picker station: `next-batch`, scans, short, substitutions, pack, rider arrive and
handover (`:264-480`). Store station: dashboard, availability, transfer orders, events, dispatch truck, one-call goods
receipt, replenishment, forecast, sweep, reset (`:484-615`). Live WebSocket for the ops store (`:634-665`); polls ops
every 3 s when the socket is down and products every 5 s (`:701-702`). Logins via `staffLogin` in
`web/staff-login.js:109-134` and `tokenFor`/`api` in `web/common.js:10-35`.

### 5.4 `web/picker.js` (picker phone, `picker.html?store=N`)

Logs in as `picker<N>`; `GET /v1/pickers/{me}/next-batch`, scans, short, substitutions, pack (default slot `S-01`),
lines sorted by walk_seq then tote (`web/picker.js:1-25, 79-210`).

### 5.5 `web/intake.js` (receiver phone, `intake.html?store=N`)

Logs in as `receiver<N>`; lists `expected-drops` and `lots-on-dock`, posts intake with an Idempotency-Key, fetches
putaway tasks, puts away each, closes (optionally `send_back`) (`web/intake.js:1-25, 60-199`).

### 5.6 The phone app (`mobile/`, brief)

Expo SDK 58, React Native 0.88, TypeScript, Expo Router, TanStack Query, zustand (`mobile/README.md:3-6`,
`mobile/package.json`). Routes: `(auth)/welcome, verify`; `(customer)/(tabs)/home, orders, profile`, `cart`,
`checkout`, `location`, `order/[id]`, `product/[id]`; `farmer/index, add-farm, list-produce`; `agent/index`
(`mobile/src/app/`). API layer chooses real HTTP (`EXPO_PUBLIC_API_URL`) or an in-memory mock (`mobile/src/api/index.ts:8`,
`mobile/src/config.ts:15-35`). Polling: my orders every 5 s while any is open, one order every 3 s until final, agent
state every 5 s on duty, listings every 15 s while listed (`mobile/src/api/queries.ts:201, 209, 236, 282`). No map in
the app; maps are opened by OSM / geo links (`mobile/src/features/delivery/links.ts:6-18`). Mock-mode constants
mirror the backend (`mobile/src/api/mock/delivery.ts:16-24`, `mobile/src/api/mock/farms.ts:16-24`); mock trip appears
4 s after packing (`TRIP_AFTER_MS`) and the hub is quiet 10 s between trips.

---

## 6. API endpoints a live-mode simulator can read

Base URL: local `http://localhost:8000`; staging `https://staging.farm2home.galabavamsi.com` (`README.md:22-28`); OpenAPI
at `/docs`. Staff token: `POST /v1/auth/login {"username":"ops","password":...}` -> `access_token`, 30 min
(`app/auth.py:80-88, 163-165`). Open endpoints are rate-limited 20/s, burst 40 per IP (`app/rate_limit.py:24-25`);
staff endpoints are not. "staff" = any staff token, scoped to its own hub unless city-wide (ops/admin).

### 6.1 Topology and geography

| Method | Path | Auth | Returns | Source |
| --- | --- | --- | --- | --- |
| GET | `/v1/cities` | open | `[{city, name, tier, lat, lng, radius_km, hub_radius_km, hubs}]` | `app/modules/serviceability/router.py:76-78`, `service.py:257-261` |
| GET | `/v1/stores?city=bhilai` | open | `[{store_id, name, lat, lng, radius_km, status, city}]` | `router.py:70-73`, `service.py:248-254` |
| GET | `/v1/serviceability?lat=&lng=` | open, rate-limited, **records a miss when unserved** | `{serviceable, store_id, store, status, distance_km, eta_minutes, h3_cell}` or `{serviceable:false, h3_cell, nearest_store, nearest_distance_km}` | `router.py:16-19`, `service.py:219-245` |
| GET | `/v1/stores/{id}/bins` | staff | `[{bin_id, code, zone, walk_seq}]` | `app/modules/slotting/router.py:13-17` |
| GET | `/v1/network-planning/heatmap?days=30` | ops | `[{h3_cell, lat, lng, boundary[[lat,lng]...], orders, misses, requests}]` | `app/modules/network_planning/router.py:27-30` |
| GET | `/v1/network-planning/suggestions?k=3&days=30` | ops | `[{h3_cell, lat, lng, radius_km, demand_gained}]` | `router.py:33-37` |
| POST | `/v1/network-planning/coverage` | ops | `{covered_order_share, points[...], suggested_site}` for posted `{points:[{lat,lng,orders}]}` | `router.py:22-24` |
| GET | `/v1/produce-items` | open | items with their units (sku_id, unit_label, unit_grams, price) | `app/modules/farms/router.py:57-59` |
| GET | `/v1/skus` | open | the whole catalogue | `app/modules/assortment/router.py:30-32` |

Zone cells themselves are not exposed; compute them with the rebuild rule (2.14) from `/v1/stores`.

### 6.2 Stock and the shop

| Method | Path | Auth | Returns | Source |
| --- | --- | --- | --- | --- |
| GET | `/v1/stores/{id}/availability?skus=1,2` | open | `[{sku_id, name, category, barcode, price, on_hand, reserved, safety_buffer, atp, reorder_point, target_stock}]` | `app/modules/inventory/router.py:72-80` |
| GET | `/v1/stores/{id}/shop` | open | availability + `batch{batch_no, use_by, units, harvest_date, grade, farm}` + `rescue{price, units}` | `app/modules/catalogue/router.py:12-17` |
| GET | `/v1/stores/{id}/stock` | staff | per bin and batch: bin code, zone, batch, expiry, days_to_expiry, qty (for 3D shelves) | `app/modules/inventory/router.py:120-124`, `service.py:850-867` |
| GET | `/v1/stores/{id}/near-expiry?days=2` | staff | batches expiring soon | `router.py:158-162` |
| GET | `/v1/stores/{id}/ledger?limit=50` | staff | latest stock movements | `router.py:127-131` |
| GET | `/v1/admin/stock-audit` | admin | consistency check | `router.py:148-155` |

### 6.3 Flow: orders, picking, delivery, supply

| Method | Path | Auth | Returns | Source |
| --- | --- | --- | --- | --- |
| GET | `/v1/fulfilment-jobs?store_id=&state=` | staff | last 50 jobs with tasks (bin, walk_seq, batch), tote, crate slot, timings, rider | `app/modules/fulfilment/router.py:31-35`, `service.py:208-242` |
| GET | `/v1/fulfilment-jobs/{job_id}` | staff | one job | `router.py:59-64` |
| GET | `/v1/stores/{id}/attention` | staff | stalled orders, bags waiting for a rider | `router.py:45-50` |
| GET | `/v1/stores/{id}/dispatch` | manager, ops | `{rule{min_orders,max_wait_minutes,max_orders}, waiting[{order_id, area, minutes_waiting}], trips[{trip_id, status, agent, km, stops[{order_id, area, status}]}], agents[{user_id, name, trip_id, free_minutes}]}` (no coordinates) | `app/modules/delivery/router.py:85-89`, `service.py:371-395` |
| GET | `/v1/agent` | agent (app token) | the agent's hub, duty, trip with stops incl. address lat/lng, customer, crate slot | `router.py:40-42`, `service.py:182-216` |
| GET | `/v1/orders`, `/v1/orders/{id}` | customer (app token) | order with history timeline, lines, totals, address lat/lng, delivery_code, pooled_with, agent_name, `eta_minutes: null` | `app/modules/orders/router.py:49-56`, `service.py:69-88` |
| GET | `/v1/transfer-orders?store_id=` | staff | last 30 transfer orders with lines | `app/modules/replenishment/router.py:55-59` |
| GET | `/v1/stores/{id}/expected-drops` | receiver, manager, ops | farm lots on their way with drop slot, farmer, rejection rate | `app/modules/farms/router.py:90-94` |
| GET | `/v1/stores/{id}/lots-on-dock` | receiver, manager, ops | weighed lots not yet put away | `router.py:97-102` |
| GET | `/v1/goods-receipts/{id}` | staff | receipt and lines | `app/modules/inbound/router.py:130-134` |

### 6.4 KPIs and dashboards

| Method | Path | Auth | Returns | Source |
| --- | --- | --- | --- | --- |
| GET | `/v1/stores/{id}/kpis` | staff | `{needs_action{stalled_orders, waiting_for_rider, out_of_stock}, kpis[{key, name, owner, unit, target, available, value, met, note}], orders_per_hour[12 x {hour, orders}]}` | `app/modules/dashboard/router.py:30-33`, `service.py:194-238` |
| GET | `/v1/stores/{id}/dashboard` | staff | jobs by state, avg seconds to pack, active holds, SKU counts, open transfers, outbox lag | `router.py:17-21`, `service.py:19-57` |
| GET | `/v1/dashboard/overview` | ops/admin | one row per hub: status, waiting orders, bags waiting, low and out of stock | `router.py:24-27`, `service.py:241-252` |
| GET | `/v1/stores/{id}/supply-kpis` | staff | the five supply KPIs with details (per-SKU cover) | `app/modules/replenishment/router.py:69-74` |
| GET | `/v1/stores/{id}/fulfilment-metrics` | staff | p50/p90 to pack, fill rate, items per picker-hour | `app/modules/fulfilment/router.py:38-42` |
| GET | `/v1/stores/{id}/inventory-accuracy` | staff | counted-line accuracy | `app/modules/inventory/router.py:242-248` |
| GET | `/v1/forecasts?store_id=` | staff | `daily_demand`, `daily_std`, model per SKU | `app/modules/forecasting/router.py:20-24` |
| GET | `/v1/forecasting/backtest`, `/v1/forecasting/compare` | staff | WAPE per model / per SKU | `router.py:27-45` |
| GET | `/v1/slotting/plan?store_id=` | staff | homes and planned moves | `app/modules/slotting/router.py:28-37` |
| GET | `/v1/stores/{id}/assortment/recommendations` | staff | add/drop suggestions and zone room | `app/modules/assortment/router.py:49-53` |
| GET | `/metrics` | open unless `METRICS_TOKEN` | Prometheus: `http_request_duration_seconds`, `reservations`, `events_published`, `scans`, `atp_cache_lookups`, `holds_in_progress`, `outbox_lag_seconds`, `store_seconds_since_last_event` | `app/monitoring.py:114-128`, `app/metrics.py:7-16` |
| GET | `/health` | open | `{"status":"ok"}` | `app/main.py:86-88` |

### 6.5 Live events

- `GET /v1/events?store_id=&limit=20` (staff; no `store_id` = all hubs, city-wide staff only): newest first,
  `{id, type, store_id, payload, ts}` (`app/modules/dashboard/router.py:36-40`, `app/events.py:53-55`).
- `WS /v1/ws/events?store_id=N` (`app/modules/dashboard/router.py:43-73`): send the staff bearer token as the first text
  message within 5 s; receive `{"type":"connected","store_id":N}`, then events, `{"type":"ping"}` after 20 s idle;
  closed with code 1008 on a bad token or at token expiry. One store per socket; at-least-once delivery
  (`app/events.py:9-12`); a viewer more than 100 events behind skips events.
- Event types and payloads (publisher):
  - `order.paid` `{order_id, reservation_id}` (`app/modules/inventory/service.py:229`)
  - `fulfilment.state_changed` `{job_id, order_id, state[, reason, picker_id, rider_id]}` (`app/modules/pickpack/service.py:52, 383`; `app/modules/fulfilment/service.py:39, 185, 356`; `app/modules/fulfilment/riders.py:85, 137`)
  - `order.ready_for_pickup` `{job_id, order_id, crate_slot}` (`app/modules/pickpack/service.py:386`); `rider.assigned` `{job_id, order_id, rider_id}` (`app/modules/fulfilment/riders.py:36`)
  - `trip.formed` `{trip_id, agent_id, km, orders[]}` (`app/modules/delivery/service.py:143`); `trip.left` `{trip_id, agent_id, orders[]}` (`:282`); `trip.done` `{trip_id, agent_id, delivered, failed}` (`:300`). Per-order delivered/failed is not an event; read `/v1/orders/{id}` or `/v1/agent`.
  - `stock.changed` `{sku_id, cause}` (11 publishers, e.g. `app/modules/inventory/service.py:206, 466, 644`); `stock.low` `{sku_id, atp, reorder_point}` (`app/modules/replenishment/service.py:45`); `item.near_expiry` (`app/modules/inventory/service.py:680`)
  - `order.line_dropped`, `order.line_substituted`, `order.cancelled` (`app/modules/fulfilment/service.py:71, 189`; `app/modules/pickpack/service.py:261`)
  - `listing.created` `{listing_id, item, qty_kg, farm, drop_from}` (`app/modules/farms/service.py:201`); `listing.received` `{listing_id, item, grade, accepted_kg, rejected_kg, receipt_id}` (`:324`); `goods.received` (`app/modules/inbound/service.py:300`)
  - `transfer_order.created` / `.dispatched`, `replenishment.capped`, `reordering.changed`, `forecast.updated` (`app/modules/replenishment/service.py:118, 234, 110, 176`; `app/modules/forecasting/service.py:78`)
  - `store.opened` `{name, city, lat, lng, radius_km, by}` (`app/modules/serviceability/service.py:172`); `store.status_changed` `{status, backlog}` (`app/modules/fulfilment/service.py:98`); `count.needs_approval` (`app/modules/inventory/counts.py:128`)

### 6.6 Write endpoints a driving simulator would call (for completeness)

Holds `POST /v1/reservations`, `.../{id}/confirm`, `DELETE /v1/reservations/{id}` (open; `app/modules/inventory/router.py:83-103`);
customer bill and order `GET /v1/reservations/{id}/bill`, `POST /v1/orders` (`app/modules/orders/router.py:28-46`);
picker `GET /v1/pickers/{p}/next-batch`, `POST /v1/pick-tasks/{t}/scans`, `.../short`, `POST /v1/fulfilment-jobs/{j}/packed`
(`app/modules/pickpack/router.py:51-101`); agent `POST /v1/agent/hub`, `/v1/agent/duty`, `/v1/agent/trip/bags/{o}/load`,
`/v1/agent/trip/stops/{o}/deliver`, `.../fail` (`app/modules/delivery/router.py:45-75`); farmer `POST /v1/farms`,
`/v1/listings`; receiver `POST /v1/listings/{id}/intake` + goods-receipt putaway/close (`app/modules/farms/router.py:62-115`,
`app/modules/inbound/router.py:57-130`); admin `POST /v1/admin/stores`, `/v1/admin/reset`, `/v1/admin/demo-supply`,
`/v1/admin/rebuild-zones` (`app/modules/serviceability/router.py:36-67`, `app/main.py:91-103`); `POST /v1/service-requests`
(customer). App-user sign-in: `POST /v1/auth/otp/request`, `/v1/auth/otp/verify` (`app/modules/accounts/router.py:43-56`).

---

## 7. Reuse map for the 3D simulator (summary)

1. **Data to load as-is:** cities and hubs (`app/seed.py:30-39, 107-112`), bin layout and capacities
   (`app/modules/serviceability/service.py:25, 107-119`), SKUs, case sizes, produce and units (`app/seed.py:43-96`),
   demo farms and lot shapes (`app/demo_supply.py:34-64`), preset areas (`mobile/src/features/location/presetAreas.ts:13-32`),
   demand clusters (`scripts/generate_demand.py:30-44`). Add Raipur (and, if wanted, a separate Durg city) as new city
   rows; the backend would need the same rows to accept hubs there.
2. **Pure functions to port (no database):** `distance_km`, `eta_minutes` (`app/modules/serviceability/service.py:28-34, 74-78`);
   zone build (`81-104`); `due`, `bearing`, `one_load`, `route` (`app/modules/delivery/service.py:54-100`); `door_code`
   (`app/modules/orders/service.py:61-66`); `in_rescue`, `rescue_price` (`app/modules/catalogue/service.py:24-31`);
   forecast models and WAPE (`app/modules/forecasting/service.py:103-129`); ROP/target (`:73-74`); `_whole_cases` and the
   space-cap order (`app/modules/replenishment/service.py:73-76, 195-217`); `_offer_for` (`app/modules/pickpack/service.py:201-207`);
   `next_drop_slot`, `_units` arithmetic (`app/modules/farms/service.py:143-149, 257-275`); `suggest_sites`
   (`app/modules/network_planning/service.py:63-103`); `draw_history` (`scripts/generate_sales.py:52-82`).
3. **Replay mode through the real backend:** `scripts/scratch.py` + FastAPI `TestClient` + minted tokens
   (`scripts/simulate_orders.py:107-125`, `tests/test_delivery.py:19-32`); actors already exist for pickers
   (`simulate_orders.work`, `app/demo_hub.py`), farms (`app/demo_supply.py`) and receivers (`scripts/hub_intake.py`);
   customers and agents must be added (needs `User` rows; see 0.6).
4. **Live mode:** poll `/v1/stores`, `/v1/stores/{id}/kpis`, `/v1/dashboard/overview`, `/v1/stores/{id}/dispatch`,
   `/v1/fulfilment-jobs`, `/v1/stores/{id}/stock`, `/v1/network-planning/heatmap`; subscribe to `/v1/ws/events` per hub
   (protocol in `web/ops.js:146-182`). Expect no agent positions and no stop coordinates on staff endpoints.
5. **Map layer:** Leaflet 1.9.4 + OSM tiles config and H3 boundary drawing from `web/network.js:14-25, 44-80`; the
   project's chosen future provider is Amazon Location with MapLibre (`docs/DESIGN.md:35-41`), whose tile key is not in
   the repository (`docs/DESIGN.md:114`).
