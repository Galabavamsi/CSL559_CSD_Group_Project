// The event queue: a binary heap ordered by time, then by the order events were put in. That second key is the
// fixed tie-break that makes a run repeatable.
export interface Entry<T> { t: number; seq: number; item: T }

export class EventQueue<T> {
  private heap: Entry<T>[] = [];
  private seq = 0;
  get size(): number { return this.heap.length; }
  peekTime(): number { return this.heap.length ? this.heap[0].t : Infinity; }
  push(t: number, item: T): void {
    const e = { t, seq: this.seq++, item };
    const h = this.heap;
    let i = h.length;
    h.push(e);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (before(h[p], e)) break;
      h[i] = h[p]; i = p;
    }
    h[i] = e;
  }
  pop(): Entry<T> | undefined {
    const h = this.heap;
    if (!h.length) return undefined;
    const top = h[0], last = h.pop()!;
    if (h.length) {
      let i = 0;
      const n = h.length;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && before(h[c + 1], h[c])) c++;
        if (before(last, h[c])) break;
        h[i] = h[c]; i = c;
      }
      h[i] = last;
    }
    return top;
  }
}
function before<T>(a: Entry<T>, b: Entry<T>): boolean { return a.t < b.t || (a.t === b.t && a.seq < b.seq); }
