// "Why is this red?": the formula, today's numerator and denominator, the targets, the chart against the baseline
// twin, the hubs, and the upstream causes that have moved most (from the causal graph, SIM_SPEC section 5).
import { send } from '../client';
import { useUi } from '../store';
import { upstream } from '../../engine/metrics/causal';
import { fmt, statusOf, STATUS_WORD, targetText, WINDOW_WORD } from '../util';
import { BigChart } from './Spark';

export function MetricDetail() {
  const { world, metrics, detail, detailMetric, set, level } = useUi();
  if (!world || detailMetric === null || !metrics) return null;
  const m = world.metrics[detailMetric], v = metrics.live[detailMetric], b = metrics.base[detailMetric];
  const st = statusOf(m, v);
  const idx = new Map(world.metrics.map((x, i) => [x.id, i]));
  // rank the upstream nodes by how far each has moved from the baseline twin
  const causes = upstream(m.id).map((u) => {
    let moved = 0, text = '';
    if (u.node.startsWith('p:')) {
      const key = u.node.slice(2), d = world.params[key], now = metrics.params[key];
      const hubs = Object.entries(metrics.hubParams).filter(([, p]) => key in p);
      const val = hubs.length ? hubs[0][1][key] : now;
      moved = Math.abs(val - d.value) / Math.max(Math.abs(d.value), d.step || 1e-9);
      text = `${d.label}: ${+val.toFixed(3)} (default ${d.value})${hubs.length ? ` at ${world.hubs.find((h) => h.id === Number(hubs[0][0]))?.code}` : ''}`;
    } else {
      const k = idx.get(u.node)!, x = metrics.live[k], y = metrics.base[k], mi = world.metrics[k];
      if (!Number.isNaN(x) && !Number.isNaN(y)) moved = Math.abs(x - y) / Math.max(Math.abs(y), Math.abs(x) * 0.5, 1e-9);
      text = `${mi.name}: ${fmt(x, mi.unit)} (baseline ${fmt(y, mi.unit)})`;
    }
    return { ...u, moved, text };
  }).filter((c) => c.moved > 0.02).sort((x, y) => y.moved / y.hops - x.moved / x.hops).slice(0, 6);
  const close = () => { set({ detailMetric: null, detail: null }); send({ type: 'detail', metric: null }); };
  const d = detail && detail.metric === detailMetric ? detail : null;
  const stress = world.stress[m.id];
  return (
    <div className="drawer" role="dialog" aria-label={m.name}>
      <div className="drawer-head">
        <div><small>{m.code} · {m.stage} · {WINDOW_WORD[m.window]} · {world.levels.find((l) => l.key === level)?.name}</small><h2>{m.name}</h2></div>
        <button onClick={close} aria-label="Close">Close</button>
      </div>
      <div className="drawer-body">
        <div className="big-value"><span>{fmt(v, m.unit)}</span>{st !== 'none' && <span className={`chip ${st}`}>{STATUS_WORD[st]}</span>}<small>baseline twin: {fmt(b, m.unit)}</small></div>
        <dl>
          <dt>Formula</dt><dd>{m.formula}</dd>
          {d?.parts && d.parts.denLabel && <><dt>Right now</dt><dd>{d.parts.numLabel}: <b>{+d.parts.num.toFixed(2)}</b><br />{d.parts.denLabel}: <b>{+d.parts.den.toFixed(2)}</b></dd></>}
          <dt>Targets</dt><dd>{m.build ? `Build ${targetText(m.build, m.unit)}` : 'No build target'}{m.hld ? ` · HLD ${targetText(m.hld, m.unit)}` : ''}</dd>
          <dt>Source</dt><dd>{m.source}</dd>
          {m.note && <><dt>Note</dt><dd>{m.note}</dd></>}
        </dl>
        {d && <BigChart live={d.live} base={d.base} unit={m.unit} target={(m.build ?? m.hld)?.value} endT={metrics.t} />}
        <h3>What moved it</h3>
        {causes.length ? <ol className="causes">{causes.map((c) => <li key={c.node}><b>{c.text}</b><span>{c.edge.sign === '+' ? 'raises' : 'lowers'} the next link ({c.edge.delay}): {c.edge.why}</span></li>)}</ol>
          : <p className="muted">Nothing upstream differs from the baseline twin by more than 2%. {st === 'bad' ? 'So this miss is part of the baseline itself: see the note above, or docs/MODEL.md.' : ''}</p>}
        {d && <><h3>By hub</h3><table className="mini"><thead><tr><th>Hub</th><th>This run</th><th>Baseline</th></tr></thead><tbody>{d.byHub.map((h) => <tr key={h.code}><td>{h.code}</td><td>{fmt(h.live, m.unit)}</td><td>{fmt(h.base, m.unit)}</td></tr>)}</tbody></table></>}
        {stress && <button className="primary" onClick={() => send({ type: 'case', id: stress, on: true })}>Stress this metric (case {stress}: {world.cases.find((c) => c.id === stress)?.name})</button>}
      </div>
    </div>
  );
}
