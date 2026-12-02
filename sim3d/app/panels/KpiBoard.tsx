// The KPI board: every metric of SIM_SPEC section 4 as a tile, at three levels (hub, city, region).
import { memo } from 'react';
import { send, syncView } from '../client';
import { useUi } from '../store';
import type { MetricInfo } from '../../engine/snapshot';
import { fmt, statusOf, STATUS_MARK, STATUS_WORD, targetText, WINDOW_WORD } from '../util';
import { Spark } from './Spark';

const TABS: [string, string][] = [['board', 'KPI board'], ['hld', 'HLD targets'], ['customer', 'Customer'], ['inventory', 'Inventory'], ['farm', 'Farm'],
  ['picking', 'Picking'], ['delivery', 'Delivery'], ['supply', 'Supply'], ['network', 'Network'], ['platform', 'Platform'], ['money', 'Money'], ['all', 'All']];
const KIND: Record<string, string> = { code: 'in the app\'s code', hld: 'HLD', docs: 'named in the docs only', gap: 'gap: fields exist, nothing computes it', sim: 'simulator estimate' };

const Tile = memo(function Tile({ m, k, v, b, sl, sb, stress }: { m: MetricInfo; k: number; v: number; b: number; sl: Float32Array; sb: Float32Array; stress?: string }) {
  const st = statusOf(m, v);
  const delta = !Number.isNaN(v) && !Number.isNaN(b) && Math.abs(v - b) > 1e-9 ? v - b : 0;
  const worse = delta !== 0 && m.better !== 'none' ? (m.better === 'up' ? delta < 0 : delta > 0) : false;
  return (
    <div className={`tile ${st}`} data-metric={m.id}>
      <div className="tile-top">
        <span className="tile-name" title={`${m.code}: ${m.formula}`}>{m.name}</span>
        {st !== 'none' && <span className={`chip ${st}`}><i>{STATUS_MARK[st]}</i> {STATUS_WORD[st]}</span>}
      </div>
      <div className="tile-mid">
        <span className="tile-value">{fmt(v, m.unit)}</span>
        <Spark live={sl} base={sb} />
      </div>
      <div className="tile-foot">
        <span className="targets">
          {m.build && <span title="The build's own target (the ops page judges this)">Build {targetText(m.build, m.unit)}</span>}
          {m.hld && <span title="The HLD's target (design document, p.18)">HLD {targetText(m.hld, m.unit)}</span>}
          {!m.build && !m.hld && <span className="muted">{KIND[m.kind]}</span>}
          <span className="muted">{WINDOW_WORD[m.window]}</span>
        </span>
        {delta !== 0 && <span className={`delta ${worse ? 'worse' : ''}`} title="Against the baseline twin: the same seed with no levers">{delta > 0 ? '▲' : '▼'} vs baseline {fmt(b, m.unit)}</span>}
      </div>
      <div className="tile-actions">
        <button onClick={() => { useUi.getState().set({ detailMetric: k }); send({ type: 'detail', metric: k }); }}>{st === 'bad' || st === 'near' ? 'Why is this red?' : 'Explain'}</button>
        {stress && <button onClick={() => { send({ type: 'case', id: stress, on: true }); useUi.getState().toast(`Stress applied: case ${stress}. Watch this tile and the cause-and-effect panel.`); }} title={`Applies case ${stress}, the lever that hinders this metric`}>Stress this metric</button>}
      </div>
    </div>
  );
});

export function KpiBoard() {
  const { world, metrics, level, tab, set } = useUi();
  if (!world) return null;
  const list = world.metrics.map((m, k) => ({ m, k })).filter(({ m }) => tab === 'all' ? true : tab === 'board' ? !!m.board : tab === 'hld' ? !!m.hld : m.stage === tab)
    .sort((a, b) => (tab === 'board' ? a.m.board! - b.m.board! : 0));
  const N = metrics?.sparkN ?? 0;
  return (
    <div className="kpi">
      <div className="kpi-head">
        <h2>Metrics</h2>
        <select value={level} onChange={(e) => { set({ level: e.target.value }); syncView(); }} aria-label="Level">
          {world.levels.map((l) => <option key={l.key} value={l.key}>{l.key.startsWith('hub:') ? 'Hub ' : l.key.startsWith('city:') ? 'City: ' : ''}{l.name}</option>)}
        </select>
      </div>
      <div className="tabs" role="tablist">{TABS.map(([id, name]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => set({ tab: id })}>{name}</button>)}</div>
      {tab === 'board' && <p className="lead">The 11 figures the ops page judges. Build target and HLD target are shown side by side where they differ. The grey dashed line in each sparkline is the baseline twin.</p>}
      {tab === 'hld' && <p className="lead">The HLD's own targets (p.18). Spoilage is the north star: micro-warehousing exists to cut it.</p>}
      <div className="tiles">
        {metrics ? list.map(({ m, k }) => (
          <Tile key={m.id} m={m} k={k} v={metrics.live[k]} b={metrics.base[k]} stress={world.stress[m.id]}
            sl={metrics.sparkLive.subarray(k * N, (k + 1) * N)} sb={metrics.sparkBase.subarray(k * N, (k + 1) * N)} />
        )) : <p className="lead">Waiting for the first readings…</p>}
      </div>
    </div>
  );
}
