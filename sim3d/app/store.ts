// UI state. The 3D stage reads the worker's pictures directly; React panels read this store, refreshed a few
// times a second, so panels never slow the frame rate.
import { create } from 'zustand';
import type { HubSnap, StaticWorld, ZoneCells } from '../engine/snapshot';
import type { DetailMsg, MetricsMsg } from './worker/protocol';

export interface Ev { seq: number; t: number; type: string; hubId: number; text: string }
export interface UiState {
  world: StaticWorld | null; zones: ZoneCells | null;
  t: number; playing: boolean; speed: number; actualSpeed: number; jumping: boolean;
  view: 'region' | 'hub' | 'compare'; level: string; hubId: number | null;
  metrics: MetricsMsg | null; detailMetric: number | null; detail: DetailMsg | null;
  events: Ev[]; active: { id: string; until: number }[];
  hub: HubSnap | null; story: any; follow: string | null | undefined;
  toasts: { id: number; text: string; bad?: boolean }[];
  fps: number; detailLevel: number; contextLost: boolean; error: string | null;
  tab: string; panel: 'none' | 'credits' | 'graph' | 'help' | 'sizing'; demo: number;      // demo: -1 off, else the step
  set(p: Partial<UiState>): void;
  toast(text: string, bad?: boolean): void;
}
let toastId = 0;
export const useUi = create<UiState>((set, get) => ({
  world: null, zones: null, t: 0, playing: false, speed: 60, actualSpeed: 0, jumping: false,
  view: 'region', level: 'region', hubId: null, metrics: null, detailMetric: null, detail: null,
  events: [], active: [], hub: null, story: null, follow: undefined, toasts: [], fps: 60, detailLevel: 1, contextLost: false, error: null,
  tab: 'board', panel: 'none', demo: -1,
  set: (p) => set(p),
  toast: (text, bad) => {
    const id = ++toastId;
    set({ toasts: [...get().toasts.slice(-3), { id, text, bad }] });
    setTimeout(() => set({ toasts: get().toasts.filter((x) => x.id !== id) }), 6000);
  },
}));
