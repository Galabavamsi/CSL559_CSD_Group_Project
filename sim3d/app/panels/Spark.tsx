// Sparklines and the detail chart, on plain canvas. One measure, one axis. The live run is a 2px line in ink;
// the baseline twin is a thin grey ghost behind it. Identity is never by colour alone: the legend and the
// tooltip name both lines.
import { useEffect, useRef, useState } from 'react';
import { fmt } from '../util';

function draw(cv: HTMLCanvasElement, live: ArrayLike<number>, base: ArrayLike<number>, target: number | undefined, big: boolean, hover: number): { lo: number; hi: number } {
  const dpr = Math.min(window.devicePixelRatio || 1, 2), w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  let lo = Infinity, hi = -Infinity;
  for (const s of [live, base]) for (let i = 0; i < s.length; i++) { const v = s[i]; if (!Number.isNaN(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
  if (target !== undefined && big) { lo = Math.min(lo, target); hi = Math.max(hi, target); }
  if (!Number.isFinite(lo)) { g.fillStyle = '#82796B'; g.font = '11px system-ui'; g.fillText('No data yet', 4, h / 2 + 4); return { lo: 0, hi: 1 }; }
  if (hi - lo < 1e-9) { hi += Math.abs(hi) * 0.1 + 0.5; lo -= Math.abs(lo) * 0.1 + 0.5; }
  const pad = big ? 6 : 2, n = Math.max(live.length, base.length);
  const X = (i: number) => pad + (i / Math.max(1, n - 1)) * (w - pad * 2), Y = (v: number) => h - pad - ((v - lo) / (hi - lo)) * (h - pad * 2);
  if (big) { g.strokeStyle = '#E6DFD1'; g.lineWidth = 1; for (let k = 0; k <= 3; k++) { const y = pad + (k / 3) * (h - pad * 2); g.beginPath(); g.moveTo(pad, y); g.lineTo(w - pad, y); g.stroke(); } }
  if (target !== undefined && target >= lo && target <= hi) { g.strokeStyle = '#C7402A'; g.lineWidth = 1; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(pad, Y(target)); g.lineTo(w - pad, Y(target)); g.stroke(); g.setLineDash([]); }
  const line = (s: ArrayLike<number>, colour: string, width: number, dash: number[]) => {
    g.strokeStyle = colour; g.lineWidth = width; g.setLineDash(dash); g.lineJoin = 'round'; g.beginPath();
    let pen = false;
    for (let i = 0; i < s.length; i++) { const v = s[i]; if (Number.isNaN(v)) { pen = false; continue; } const x = X(i + (n - s.length)), y = Y(v); if (pen) g.lineTo(x, y); else g.moveTo(x, y); pen = true; }
    g.stroke(); g.setLineDash([]);
  };
  line(base, '#A89F8F', big ? 1.5 : 1, [4, 3]);
  line(live, '#1F1B16', 2, []);
  if (hover >= 0 && big) { g.strokeStyle = '#82796B'; g.lineWidth = 1; g.beginPath(); g.moveTo(X(hover), pad); g.lineTo(X(hover), h - pad); g.stroke(); }
  return { lo, hi };
}

export function Spark({ live, base, target }: { live: Float32Array; base: Float32Array; target?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (ref.current) draw(ref.current, live, base, target, false, -1); });
  return <canvas ref={ref} className="spark" aria-hidden="true" />;
}

export function BigChart({ live, base, target, unit, endT }: { live: Float32Array; base: Float32Array; target?: number; unit: string; endT: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState(-1);
  const [range, setRange] = useState({ lo: 0, hi: 1 });
  const n = Math.max(live.length, base.length);
  useEffect(() => { if (ref.current) { const r = draw(ref.current, live, base, target, true, hover); if (r.lo !== range.lo || r.hi !== range.hi) setRange(r); } });
  const at = (s: Float32Array, i: number) => { const k = i - (n - s.length); return k >= 0 && k < s.length ? s[k] : NaN; };
  const tAt = (i: number) => endT - (n - 1 - i) * 300;
  const hm = (t: number) => { const s = ((t % 86400) + 86400) % 86400; return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`; };
  return (
    <div className="bigchart">
      <div className="legend"><span><i className="sw live" /> This run</span><span><i className="sw base" /> Baseline twin (same seed, no levers)</span>{target !== undefined && <span><i className="sw target" /> Target</span>}</div>
      <div className="plot">
        <div className="yaxis"><span>{fmt(range.hi, unit)}</span><span>{fmt(range.lo, unit)}</span></div>
        <canvas ref={ref} onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - 6) / (r.width - 12)) * (n - 1))))); }} onPointerLeave={() => setHover(-1)} />
      </div>
      <div className="xaxis"><span>{n ? hm(tAt(0)) : ''}</span><span>{hover >= 0 ? `${hm(tAt(hover))}: this run ${fmt(at(live, hover), unit)} · baseline ${fmt(at(base, hover), unit)}` : 'Hover the chart to read a value. One point every 5 simulated minutes.'}</span><span>{n ? hm(tAt(n - 1)) : ''}</span></div>
    </div>
  );
}
