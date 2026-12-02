// Messages between the page and the engine worker.
import type { HubSnap, RegionSnap, StaticWorld, ZoneCells } from '../../engine/snapshot';
import type { Capacity, Fleet } from '../../engine/sizing';
import type { Accounts } from '../../engine/accounts';

export type ToWorker =
  | { type: 'init'; seed: number }
  | { type: 'play'; on: boolean }
  | { type: 'speed'; speed: number }
  | { type: 'step'; seconds: number }
  | { type: 'jump'; hour: number; then?: ToWorker[] }       // `then`: commands to run when the clock gets there
  | { type: 'lever'; key: string; value: number; hubId: number | null }
  | { type: 'case'; id: string; on: boolean; intensity?: number; hours?: number; hubId?: number }
  | { type: 'clearAll' }
  | { type: 'openHub'; name: string; lat: number; lng: number }
  | { type: 'view'; level: string; hubId: number | null; compare: boolean; followOrder: string | null | undefined }
  | { type: 'detail'; metric: number | null };

export interface MetricsMsg {
  type: 'metrics'; level: string; t: number;
  live: Float32Array; base: Float32Array;                // one value per metric; NaN = no data
  sparkLive: Float32Array; sparkBase: Float32Array;      // SPARK points per metric, oldest first
  sparkN: number;
  params: Record<string, number>; hubParams: Record<number, Record<string, number>>;
  recovery: { id: string; name: string; minutes: number | null; since: number }[];
  capacity: Capacity;                                    // what each station could handle a day, and which binds
  accounts: Accounts;                                    // profit and loss over the run
  fleet: Fleet;                                          // each vehicle: agents, trips, kg, cost per kg
}
export interface DetailMsg {
  type: 'detail'; metric: number; level: string;
  live: Float32Array; base: Float32Array;                // the long series, oldest first
  parts: { num: number; den: number; numLabel: string; denLabel: string } | null;
  byHub: { code: string; live: number; base: number }[];
}
export type FromWorker =
  | { type: 'static'; world: StaticWorld; zones: ZoneCells }
  | { type: 'snap'; snap: RegionSnap; base: RegionSnap | null; speed: number; playing: boolean; actualSpeed: number; hub: HubSnap | null; baseHub: HubSnap | null;
      story: ReturnType<typeof import('../../engine/snapshot').orderStory>; jumping: boolean }
  | MetricsMsg | DetailMsg
  | { type: 'heat'; cells: string[]; weight: Float32Array; sites: { x: number; z: number; lat: number; lng: number; radiusKm: number; gain: number }[]; orderCells: string[]; orderCount: Float32Array; households: Float32Array }
  | { type: 'toast'; text: string; bad?: boolean }
  | { type: 'error'; text: string };
export const SPARK = 72;      // points in a tile's sparkline: six hours at five minutes
