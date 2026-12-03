// The engine worker. Two engines with the same seed run here: `live`, which takes the levers, and `base`, the
// baseline twin that is never touched. The page only draws what this worker reports.
// Simulation speed never depends on the page's frame rate: time advances by wall-clock time here.
/// <reference lib="webworker" />
import { Engine, METRICS, WARM_END, DAY, HOUR } from '../../engine/index';
import { followStory, heat, hubSnap, regionSnap, staticWorld, zoneCells } from '../../engine/snapshot';
import { checkInvariants } from '../../engine/invariants';
import { capacity, fleet } from '../../engine/sizing';
import { accounts } from '../../engine/accounts';
import { cellOf } from '../../engine/geo/zones';
import type { ParamKey } from '../../engine/params';
import { SPARK, type FromWorker, type ToWorker } from './protocol';

let live: Engine, base: Engine;
let seed = 42, speed = 60, playing = false, target = 0, jumpTo = -1;
let afterJump: ToWorker[] = [];
let level = 'region', hubId: number | null = null, compare = false, followOrder: string | null | undefined = undefined, detail: number | null = null;
let lastWall = 0, lastSnap = 0, lastMetrics = 0, lastHeat = 0, lastZones = -1, lastHubCount = 0;
let evSeq = 0, orderN = 0, evSeqB = 0, orderNB = 0, actualSpeed = 0;
const post = (m: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
// when each case was cleared, to time the recovery
const cleared: { id: string; name: string; since: number; watch: number[]; done: number | null }[] = [];
const orderCells = new Map<string, number>();

function init(s: number): void {
  seed = s;
  live = new Engine({ seed }); base = new Engine({ seed });
  target = live.now(); playing = false; jumpTo = -1; afterJump = []; evSeq = live.sim.eventSeq; orderN = live.sim.ids.order; evSeqB = base.sim.eventSeq; orderNB = base.sim.ids.order;
  cleared.length = 0; orderCells.clear(); lastZones = -1;
  sendStatic(); sendSnap(true); sendMetrics();
}
function sendStatic(): void {
  post({ type: 'static', world: staticWorld(live), zones: zoneCells(live) });
  lastZones = live.sim.zonesVersion; lastHubCount = live.sim.hubs.length;
}

function tick(): void {
  if (!live) return;
  const now = performance.now();
  const dt = Math.min(0.1, (now - lastWall) / 1000);            // a hidden or stalled tab cannot build up a backlog
  lastWall = now;
  const before = live.now();
  if (jumpTo > 0) {
    // fast forward: as much as fits in a slice of real time, so the page stays responsive
    const end = now + 24;
    while (live.now() < jumpTo && performance.now() < end) { const t = Math.min(jumpTo, live.now() + 120); live.runUntil(t); base.runUntil(t); }
    if (live.now() >= jumpTo) { jumpTo = -1; target = live.now(); const todo = afterJump; afterJump = []; for (const m of todo) handle(m); }
  } else if (playing) {
    target = Math.min(target + speed * dt, live.now() + speed * 0.25);
    const end = now + 12;
    while (live.now() < target && performance.now() < end) {     // if the machine cannot keep up, time slows; it never freezes
      const t = Math.min(target, live.now() + Math.max(1, speed * 0.02));
      live.runUntil(t); base.runUntil(t);
    }
    if (live.now() < target) target = live.now();
  }
  actualSpeed = dt > 0 ? (live.now() - before) / dt : 0;
  if (import.meta.env.DEV && live.now() !== before && Math.random() < 0.02) { const bad = checkInvariants(live.sim); if (bad.length) post({ type: 'error', text: 'Invariant broken: ' + bad[0] }); }
  if (live.sim.zonesVersion !== lastZones || live.sim.hubs.length !== lastHubCount) sendStatic();
  if (now - lastSnap > 70) { sendSnap(false); lastSnap = now; }
  if (now - lastMetrics > 500) { sendMetrics(); lastMetrics = now; }
  if (now - lastHeat > 1500) { sendHeat(); lastHeat = now; }
}

function sendSnap(first: boolean): void {
  for (let i = live.sim.recentOrders.length - 1; i >= 0; i--) {    // orders paid since the last picture, for the demand columns
    const o = live.sim.recentOrders[i];
    if (o.n <= orderN) break;
    orderCells.set(o.cell, (orderCells.get(o.cell) ?? 0) + 1);
  }
  const snap = regionSnap(live, first ? live.sim.eventSeq : evSeq, orderN);
  evSeq = snap.eventSeq; orderN = snap.orderN;
  let b = null;
  if (compare) { b = regionSnap(base, evSeqB, orderNB); evSeqB = b.eventSeq; orderNB = b.orderN; }
  const followed = followStory(live, followOrder);
  followOrder = followed.follow;
  post({ type: 'snap', snap, base: b, speed, playing, actualSpeed, jumping: jumpTo > 0,
    hub: hubId ? hubSnap(live, hubId) : null, baseHub: hubId && compare ? hubSnap(base, hubId) : null,
    story: followed.story });
}

function sendMetrics(): void {
  const lv = live.levels().includes(level) ? level : 'region';
  const lb = base.levels().includes(lv) ? lv : 'region';
  const n = METRICS.length;
  const a = new Float32Array(n), b = new Float32Array(n), sa = new Float32Array(n * SPARK).fill(NaN), sb = new Float32Array(n * SPARK).fill(NaN);
  METRICS.forEach((m, k) => {
    const x = live.value(m, lv), y = base.value(m, lb);
    a[k] = x === null ? NaN : x; b[k] = y === null ? NaN : y;
    const s1 = live.seriesOf(k, lv, SPARK), s2 = base.seriesOf(k, lb, SPARK);
    sa.set(s1, k * SPARK + (SPARK - s1.length)); sb.set(s2, k * SPARK + (SPARK - s2.length));
  });
  // recovery: after a case is removed, how long until each watched metric is back within 10% of the baseline twin
  for (const c of cleared) {
    if (c.done !== null) continue;
    const back = c.watch.every((k) => { const x = live.value(METRICS[k], 'region'), y = base.value(METRICS[k], 'region'); if (x === null || y === null) return true; return Math.abs(x - y) <= 0.1 * Math.max(Math.abs(y), 1e-9) + 1e-9; });
    if (back) c.done = live.now();
  }
  const hubParams: Record<number, Record<string, number>> = {};
  for (const h of live.sim.hubs) { const own: Record<string, number> = {}; for (const k of Object.keys(h.p)) own[k] = (h.p as any)[k]; if (Object.keys(own).length) hubParams[h.id] = own; }
  post({ type: 'metrics', level: lv, t: live.now(), live: a, base: b, sparkLive: sa, sparkBase: sb, sparkN: SPARK, params: { ...live.sim.p }, hubParams,
    recovery: cleared.slice(-6).map((c) => ({ id: c.id, name: c.name, since: c.since, minutes: c.done === null ? null : (c.done - c.since) / 60 })),
    capacity: capacity(live, lv), accounts: accounts(live, lv), fleet: fleet(live, lv) }, [a.buffer, b.buffer, sa.buffer, sb.buffer]);
  if (detail !== null) sendDetail();
}
function sendDetail(): void {
  if (detail === null) return;
  const m = METRICS[detail];
  const lv = live.levels().includes(level) ? level : 'region', lb = base.levels().includes(lv) ? lv : 'region';
  const a = live.seriesOf(detail, lv, 576), b = base.seriesOf(detail, lb, 576);
  post({ type: 'detail', metric: detail, level: lv, live: a, base: b, parts: live.parts(m, lv),
    byHub: live.sim.hubs.map((h) => { const x = live.value(m, `hub:${h.id}`), y = base.sim.hubById.has(h.id) ? base.value(m, `hub:${h.id}`) : null; return { code: h.code, live: x ?? NaN, base: y ?? NaN }; }) });
}
function sendHeat(): void {
  const h = heat(live);
  const cells = [...orderCells.keys()];
  post({ type: 'heat', ...h, orderCells: cells, orderCount: Float32Array.from(cells.map((c) => orderCells.get(c)!)) });
}

self.onmessage = (ev: MessageEvent<ToWorker>) => handle(ev.data);
function handle(m: ToWorker): void {
  try {
    switch (m.type) {
      case 'init': init(m.seed); break;
      case 'play': playing = m.on; target = live.now(); lastWall = performance.now(); break;
      case 'speed': speed = Math.min(3600, Math.max(1, m.speed)); target = live.now(); break;
      case 'step': playing = false; { const t = live.now() + m.seconds; live.runUntil(t); base.runUntil(t); target = t; } break;
      case 'jump': { const d = Math.floor(live.now() / DAY); let t = d * DAY + m.hour * HOUR; if (t <= live.now() + 1) t += DAY; jumpTo = t; afterJump = m.then ?? []; } break;
      case 'lever': live.setLever(m.key as ParamKey, m.value, m.hubId); break;
      case 'case':
        if (m.on) live.applyCase(m.id, m.intensity ?? 1, m.hours, m.hubId);
        else {
          live.clearCase(m.id);
          const def = live && (staticCases.get(m.id));
          if (def) cleared.push({ id: m.id, name: def.name, since: live.now(), done: null, watch: [...def.up, ...def.down].map((id) => METRICS.findIndex((x) => x.id === id)).filter((k) => k >= 0 && METRICS[k].window !== 'run') });
        }
        break;
      case 'clearAll': for (const id of [...live.active.keys()]) { live.clearCase(id); } break;
      case 'openHub': {
        const r = live.sim.openHub(m.name, m.lat, m.lng);
        if (r.ok) { post({ type: 'toast', text: `${r.hub.name} opened: 18 bins, zones rebuilt, first lots on the way.` }); sendStatic(); }
        else post({ type: 'toast', bad: true, text: `The hub was refused: ${r.error}.` });
        break;
      }
      case 'view': level = m.level; hubId = m.hubId; compare = m.compare; followOrder = m.followOrder; sendMetrics(); break;
      case 'detail': detail = m.metric; sendDetail(); break;
    }
    if (m.type !== 'detail' && m.type !== 'view') sendSnap(false);
  } catch (err) { post({ type: 'error', text: String((err as Error)?.stack ?? err) }); }
}
import { CASE_BY_ID } from '../../engine/levers/cases';
const staticCases = CASE_BY_ID;
void cellOf; void WARM_END;
setInterval(tick, 16);
