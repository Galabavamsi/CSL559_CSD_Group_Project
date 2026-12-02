// The page's side of the engine worker: sends commands, and routes what comes back to the 3D stage and the store.
import type { Stage } from './scene/scene';
import { useUi, type Ev } from './store';
import type { FromWorker, ToWorker } from './worker/protocol';

let worker: Worker;
let stage: Stage | null = null;
let lastUi = 0;
let pendingEvents: Ev[] = [];
export const send = (m: ToWorker) => worker?.postMessage(m);
export const setStage = (s: Stage | null) => { stage = s; const { world, zones } = useUi.getState(); if (s && world && zones) s.setWorld(world, zones, openSite); };
let sites: { lat: number; lng: number; gain: number }[] = [];
function openSite(i: number): void {
  const s = sites[i]; if (!s) return;
  const n = (useUi.getState().world?.hubs.length ?? 7) + 1;
  // Risali is the area the code's own demand script leaves unserved (scripts/generate_demand.py:40)
  const name = s.lat < 21.18 && s.lng < 81.4 ? `BH-0${n - 3} Risali` : s.lng > 81.45 && s.lng < 81.56 ? `BH-0${n - 3} Kumhari` : `NEW-${n} Hub`;
  send({ type: 'openHub', name, lat: s.lat, lng: s.lng });
}
export function openBestSite(): boolean { if (!sites.length) return false; openSite(0); return true; }

export function startWorker(seed: number): void {
  worker?.terminate();
  worker = new Worker(new URL('./worker/engine.worker.ts', import.meta.url), { type: 'module' });
  worker.onerror = (e) => useUi.getState().set({ error: `The engine stopped: ${e.message}. Reload the page to start again from the same seed.` });
  worker.onmessage = (ev: MessageEvent<FromWorker>) => {
    const m = ev.data, ui = useUi.getState();
    switch (m.type) {
      case 'static':
        ui.set({ world: m.world, zones: m.zones });
        stage?.setWorld(m.world, m.zones, openSite);
        break;
      case 'snap': {
        stage?.setSnap(m.snap, m.base, m.hub, m.speed, m.playing || m.jumping);
        for (const e of m.snap.events) if (!pendingEvents.length || e.seq > pendingEvents[pendingEvents.length - 1].seq) pendingEvents.push(e);
        const now = performance.now();
        if (now - lastUi > 240 || m.playing !== ui.playing) {
          lastUi = now;
          const events = pendingEvents.length ? [...ui.events, ...pendingEvents].slice(-60) : ui.events;
          pendingEvents = [];
          ui.set({ t: m.snap.t, playing: m.playing, speed: m.speed, actualSpeed: m.actualSpeed, jumping: m.jumping, active: m.snap.active, events, hub: m.hub, story: m.story });
        }
        break;
      }
      case 'metrics': ui.set({ metrics: m }); break;
      case 'detail': ui.set({ detail: m }); break;
      case 'heat': sites = m.sites; stage?.setHeat(m); break;
      case 'toast': ui.toast(m.text, m.bad); break;
      case 'error': ui.set({ error: m.text }); break;
    }
  };
  send({ type: 'init', seed });
}
/** Tell the worker what the page is looking at. */
export function syncView(): void {
  const u = useUi.getState();
  send({ type: 'view', level: u.level, hubId: u.view === 'hub' ? u.hubId : null, compare: u.view === 'compare', followOrder: u.follow });
}
export function showHub(hubId: number): void {
  const u = useUi.getState();
  u.set({ view: 'hub', hubId, level: `hub:${hubId}` });
  const info = u.world?.hubs.find((h) => h.id === hubId) ?? null;
  stage?.setMode('hub', info); syncView();
}
export function showRegion(compare = false): void {
  const u = useUi.getState();
  u.set({ view: compare ? 'compare' : 'region', level: u.view === 'hub' ? 'region' : u.level });
  stage?.setMode(compare ? 'compare' : 'region', null); syncView();
}
export const focusOn = (x: number, z: number, dist?: number) => stage?.focus(x, z, dist);
export const overview = () => stage?.overview();
