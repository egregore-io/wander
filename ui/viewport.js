import { start, apply } from "./gesture";
import { createFastRenderer } from "./fast";
import { sceneSource } from "../engine/encode.mjs";
import { exportModel, runScript } from "./export";
export function mount(root, core) {
  let disposed = false;
  const events = new AbortController();
  const listen = (name, handler) =>
    root.addEventListener(name, handler, { signal: events.signal });
  const V = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    add: (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k],
    mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    len: (a) => Math.hypot(a[0], a[1], a[2]),
    unit: (a) => {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
    mid: (l) => {
      const o = [0, 0, 0];
      for (const p of l) {
        o[0] += p[0];
        o[1] += p[1];
        o[2] += p[2];
      }
      return o.map((x) => x / (l.length || 1));
    },
  };
  const K = (a, b) => (a < b ? a + "_" + b : b + "_" + a),
    ends = (k) => k.split("_").map(Number);
  const copy = (m) => ({
    v: m.v.map((p) => [...p]),
    f: m.f.map((f) => [...f]),
  });
  const normalOf = (m, f) => {
    const n = [0, 0, 0];
    for (let i = 0; i < f.length; i++) {
      const a = m.v[f[i]],
        b = m.v[f[(i + 1) % f.length]];
      n[0] += (a[1] - b[1]) * (a[2] + b[2]);
      n[1] += (a[2] - b[2]) * (a[0] + b[0]);
      n[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    return V.unit(n);
  };
  const centre = (m, f) => V.mid(f.map((i) => m.v[i]));
  function edges(m) {
    const o = new Map();
    m.f.forEach((f, i) =>
      f.forEach((a, j) => {
        const b = f[(j + 1) % f.length],
          k = K(a, b),
          e = o.get(k);
        e
          ? e.f.push(i)
          : o.set(k, { a: Math.min(a, b), b: Math.max(a, b), f: [i] });
      }),
    );
    return o;
  }
  /* leaves no unused points behind; gives the new number of each old one */
  function tidy(m) {
    const used = new Set(m.f.flat()),
      to = new Map();
    m.v = m.v.filter((p, i) => used.has(i) && (to.set(i, to.size), true));
    m.f = m.f.map((f) => f.map((i) => to.get(i)));
    return to;
  }
  const clean = (f) => {
    const o = f.filter((a, i) => a !== f[(i + 1) % f.length]);
    return new Set(o).size === o.length && o.length > 2 ? o : null;
  };
  const SHAPES = {
    box: (x = 40, y = 40, z = 40) => ({
      v: [
        [-x / 2, -y / 2, 0],
        [x / 2, -y / 2, 0],
        [x / 2, y / 2, 0],
        [-x / 2, y / 2, 0],
        [-x / 2, -y / 2, z],
        [x / 2, -y / 2, z],
        [x / 2, y / 2, z],
        [-x / 2, y / 2, z],
      ],
      f: [
        [3, 2, 1, 0],
        [4, 5, 6, 7],
        [0, 1, 5, 4],
        [1, 2, 6, 5],
        [2, 3, 7, 6],
        [3, 0, 4, 7],
      ],
    }),
    cylinder: (r = 20, h = 40, n = 16) => {
      const v = [],
        f = [
          [...Array(n).keys()].reverse(),
          [...Array(n).keys()].map((i) => i + n),
        ];
      for (const z of [0, h])
        for (let i = 0; i < n; i++)
          v.push([
            r * Math.cos((i * 2 * Math.PI) / n),
            r * Math.sin((i * 2 * Math.PI) / n),
            z,
          ]);
      for (let i = 0; i < n; i++)
        f.push([i, (i + 1) % n, ((i + 1) % n) + n, i + n]);
      return { v, f };
    },
    ball: (r = 20, n = 16, q = 8) => {
      const v = [
          [0, 0, 0],
          [0, 0, 2 * r],
        ],
        f = [],
        at = (i, j) => 2 + (j - 1) * n + (i % n);
      for (let j = 1; j < q; j++)
        for (let i = 0; i < n; i++) {
          const t = (Math.PI * j) / q,
            a = (i * 2 * Math.PI) / n;
          v.push([
            r * Math.sin(t) * Math.cos(a),
            r * Math.sin(t) * Math.sin(a),
            r - r * Math.cos(t),
          ]);
        }
      for (let i = 0; i < n; i++) {
        f.push(
          [0, at(i + 1, 1), at(i, 1)],
          [1, at(i, q - 1), at(i + 1, q - 1)],
        );
        for (let j = 1; j < q - 1; j++)
          f.push([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]);
      }
      return { v, f };
    },
  };
  const facing = (m, F) =>
    V.unit([...F].reduce((n, i) => V.add(n, normalOf(m, m.f[i])), [0, 0, 0]));
  /* the ring of faces across an edge, and a cut all the way through it */
  function strip(m, key) {
    const e = edges(m),
      walk = (k, from) => {
        const o = [];
        let [a, b] = from ? [...from].reverse() : ends(k),
          at = e.get(k)?.f[from ? 1 : 0];
        const seen = new Set();
        while (at !== undefined && m.f[at].length === 4 && !seen.has(at)) {
          seen.add(at);
          const f = m.f[at],
            i = f.indexOf(a),
            j = f.indexOf(b),
            step = f[(i + 1) % 4] === b ? -1 : 1,
            c = f[(i + step + 4) % 4],
            d = f[(j - step + 4) % 4];
          o.push({ at, a, b, c, d });
          [a, b] = [c, d];
          k = K(a, b);
          if (k === key) return { o, closed: true };
          at = e.get(k).f.find((x) => x !== at);
        }
        return { o, end: [a, b] };
      };
    const [a, b] = ends(key),
      one = walk(key);
    if (one.closed)
      return { quads: one.o, lines: one.o.map((q) => [q.a, q.b]) };
    const two = walk(key, [b, a]),
      l = two.o
        .reverse()
        .map((q) => ({ at: q.at, a: q.c, b: q.d, c: q.a, d: q.b }));
    return {
      quads: [...l, ...one.o],
      lines: [
        ...l.map((q) => [q.a, q.b]),
        [a, b],
        ...one.o.map((q) => [q.c, q.d]),
      ],
    };
  }
  function loopCut(m, key, t) {
    const s = strip(m, key),
      mid = new Map();
    if (!s.quads.length) return null;
    const at = (a, b) => {
      const k = K(a, b);
      if (!mid.has(k)) {
        mid.set(k, m.v.length);
        m.v.push(V.add(m.v[a], V.sub(m.v[b], m.v[a]), t));
      }
      return mid.get(k);
    };
    for (const [a, b] of s.lines) at(a, b);
    const done = new Set(s.quads.map((q) => q.at)),
      add = [],
      made = [];
    for (const q of s.quads) {
      const x = at(q.a, q.b),
        y = at(q.c, q.d),
        f = m.f[q.at],
        fwd = f[(f.indexOf(q.a) + 1) % 4] === q.b;
      add.push(
        fwd ? [q.a, x, y, q.c] : [q.a, q.c, y, x],
        fwd ? [x, q.b, q.d, y] : [x, y, q.d, q.b],
      );
      made.push(K(x, y));
    }
    m.f = m.f
      .map((f, i) =>
        done.has(i)
          ? null
          : f.flatMap((a, j) => {
              const k = K(a, f[(j + 1) % f.length]);
              return mid.has(k) ? [a, mid.get(k)] : [a];
            }),
      )
      .filter(Boolean);
    m.f.push(...add);
    return made;
  }
  function edgeLoop(m, key) {
    const e = edges(m),
      by = new Map();
    for (const [k, x] of e)
      for (const q of [x.a, x.b]) (by.get(q) ?? by.set(q, []).get(q)).push(k);
    const o = new Set([key]);
    for (const from of ends(key)) {
      let k = key,
        at = from;
      for (;;) {
        const l = by.get(at);
        if (l.length !== 4) break;
        const f = new Set(e.get(k).f),
          n = l.find((x) => x !== k && e.get(x).f.every((q) => !f.has(q)));
        if (!n || o.has(n)) break;
        o.add(n);
        const [a, b] = ends(n);
        at = a === at ? b : a;
        k = n;
      }
    }
    return o;
  }
  /* bevel: cuts the edges off, in one step or rounded in several */
  function bevel(m, sel, w, segs = 1) {
    const e = edges(m);
    sel = new Set([...sel].filter((k) => e.get(k)?.f.length === 2));
    if (!sel.size) return [];
    let room = 1e9;
    const near = new Map();
    for (const [k, x] of e)
      for (const q of [x.a, x.b])
        (near.get(q) ?? near.set(q, []).get(q)).push([k, x]);
    for (const k of sel)
      for (const q of ends(k))
        for (const [j, x] of near.get(q))
          if (!sel.has(j)) {
            const o = x.a === q ? x.b : x.a;
            room = Math.min(
              room,
              V.len(V.sub(m.v[x.a], m.v[x.b])) *
                (near.get(o).some(([i]) => sel.has(i)) ? 0.48 : 0.95),
            );
          }
    w = Math.min(w, room);
    const v = m.v,
      slid = new Map(),
      corner = new Map(),
      put = (p) => v.push(p) - 1,
      hot = new Set([...sel].flatMap(ends)),
      arcs = new Map();
    const slide = (q, to, bend) => {
      const k = q + ">" + to;
      if (!slid.has(k)) {
        const d = V.sub(v[to], v[q]),
          l = V.len(d);
        slid.set(
          k,
          put(V.add(v[q], d, Math.min(0.95, w / Math.max(0.35, bend) / l))),
        );
      }
      return slid.get(k);
    };
    const was = m.f,
      at = (i, q) => corner.get(i + ":" + q),
      out = [];
    was.forEach((f, i) => {
      const g = [];
      f.forEach((q, j) => {
        if (!hot.has(q)) {
          g.push(q);
          return;
        }
        const a = f[(j + f.length - 1) % f.length],
          b = f[(j + 1) % f.length],
          A = sel.has(K(a, q)),
          B = sel.has(K(q, b)),
          da = V.unit(V.sub(v[a], v[q])),
          db = V.unit(V.sub(v[b], v[q])),
          s = V.len(V.cross(da, db));
        let p;
        if (A && B) {
          p = put(
            s < 0.05
              ? V.add(
                  v[q],
                  V.cross(normalOf(m, f), V.unit(V.sub(v[b], v[a]))),
                  w,
                )
              : V.add(V.add(v[q], da, w / s), db, w / s),
          );
          g.push(p);
          corner.set(i + ":" + q, p);
        } else if (A) {
          p = slide(q, b, s);
          g.push(p);
          corner.set(i + ":" + q, p);
        } else if (B) {
          p = slide(q, a, s);
          g.push(p);
          corner.set(i + ":" + q, p);
        } else {
          const touch = (x) =>
              e.get(K(q, x)).f.some((z) => {
                const h = was[z],
                  n = h.indexOf(q);
                return [
                  h[(n + 1) % h.length],
                  h[(n + h.length - 1) % h.length],
                ].some((y) => y !== x && sel.has(K(q, y)));
              }),
            x = touch(a) ? slide(q, a, 1) : null,
            y = touch(b) ? slide(q, b, 1) : null;
          const l = [x, ...(x === null || y === null ? [q] : []), y].filter(
            (z) => z !== null,
          );
          g.push(...l);
          corner.set(i + ":" + q, l);
        }
      });
      out.push(g);
    });
    const fresh = [];
    for (const k of sel) {
      const x = e.get(k),
        f = was[x.f[0]],
        i = f.indexOf(x.a),
        [a, b] = f[(i + 1) % f.length] === x.b ? [x.a, x.b] : [x.b, x.a],
        [F, G] = x.f,
        pa = at(F, a),
        pb = at(F, b),
        qa = at(G, a),
        qb = at(G, b);
      const line = (p, q, c) => {
        if (arcs.has(p + ">" + q)) return [p, ...arcs.get(p + ">" + q), q];
        const o = [p];
        for (let j = 1; j < segs; j++) {
          const t = j / segs,
            h = (1 - t) ** 2 + 1.414 * t * (1 - t) + t * t;
          o.push(
            put(
              [0, 1, 2].map(
                (n) =>
                  ((1 - t) ** 2 * v[p][n] +
                    1.414 * t * (1 - t) * v[c][n] +
                    t * t * v[q][n]) /
                  h,
              ),
            ),
          );
        }
        o.push(q);
        if (segs > 1) {
          arcs.set(p + ">" + q, o.slice(1, -1));
          arcs.set(q + ">" + p, o.slice(1, -1).reverse());
        }
        return o;
      };
      const A = line(pa, qa, a),
        B = line(pb, qb, b);
      for (let j = 0; j < A.length - 1; j++)
        fresh.push([B[j], A[j], A[j + 1], B[j + 1]]);
    }
    // what is left open around each point
    const caps = [];
    for (const q of hot) {
      const around = was
        .map((f, i) => (f.includes(q) ? i : -1))
        .filter((i) => i >= 0);
      let i = around[0];
      const loop = [],
        seen = new Set();
      while (i !== undefined && !seen.has(i)) {
        seen.add(i);
        const c = at(i, q),
          f = was[i],
          b = f[(f.indexOf(q) + f.length - 1) % f.length];
        loop.push(...(Array.isArray(c) ? [...c].reverse() : [c]));
        i = e.get(K(q, b)).f.find((x) => x !== i);
      }
      const c = clean(loop.filter((x, n) => x !== loop[(n + 1) % loop.length]));
      if (c && seen.size === around.length) caps.push(c);
    }
    const arced = (g) =>
      g.flatMap((p, j) => [
        p,
        ...(arcs.get(p + ">" + g[(j + 1) % g.length]) ?? []),
      ]);
    m.f = [...out.map(arced), ...fresh, ...caps.map(arced)]
      .map(clean)
      .filter(Boolean);
    return [...Array(m.f.length).keys()].slice(out.length);
  }
  function merge(m, S) {
    const l = [...S];
    if (l.length < 2) return null;
    m.v[l[0]] = V.mid(l.map((i) => m.v[i]));
    m.f = m.f
      .map((f) => clean(f.map((i) => (S.has(i) ? l[0] : i))))
      .filter(Boolean);
    return l[0];
  }
  function fill(m, S) {
    const next = new Map();
    for (const [, x] of edges(m))
      if (x.f.length === 1 && S.has(x.a) && S.has(x.b)) {
        const f = m.f[x.f[0]],
          i = f.indexOf(x.a);
        f[(i + 1) % f.length] === x.b ? next.set(x.b, x.a) : next.set(x.a, x.b);
      }
    const s = next.keys().next().value;
    if (s === undefined) return false;
    const o = [s];
    let q = next.get(s);
    while (q !== undefined && q !== s && o.length < 500) {
      o.push(q);
      q = next.get(q);
    }
    if (q !== s) {
      const open = [...S];
      if (open.length < 3 || open.length > 4) return false;
    }
    if (o.length < 3) return false;
    m.f.push(o);
    return true;
  }
  function bridge(m, F) {
    const [i, j] = F;
    if (F.length !== 2 || m.f[i].length !== m.f[j].length) return false;
    const a = m.f[i],
      b = [...m.f[j]].reverse(),
      n = a.length;
    let best = 0,
      d = 1e18;
    for (let s = 0; s < n; s++) {
      let t = 0;
      for (let k = 0; k < n; k++)
        t += V.len(V.sub(m.v[a[k]], m.v[b[(k + s) % n]]));
      if (t < d) {
        d = t;
        best = s;
      }
    }
    m.f = m.f.filter((_, k) => k !== i && k !== j);
    for (let k = 0; k < n; k++)
      m.f.push([
        a[k],
        a[(k + 1) % n],
        b[(k + 1 + best) % n],
        b[(k + best) % n],
      ]);
    return true;
  }
  function remove(m, type, S) {
    if (type === "face") m.f = m.f.filter((_, i) => !S.has(i));
    else if (type === "point")
      m.f = m.f.filter((f) => !f.some((i) => S.has(i)));
    else
      for (const k of S) {
        const x = edges(m).get(k);
        if (!x || x.f.length !== 2) continue;
        const [p, q] = x.f.map((i) => m.f[i]),
          i = p.indexOf(x.a),
          fw = p[(i + 1) % p.length] === x.b,
          [a, b] = fw ? [x.a, x.b] : [x.b, x.a],
          P = [...p.slice(p.indexOf(b)), ...p.slice(0, p.indexOf(b))],
          Q = [...q.slice(q.indexOf(a)), ...q.slice(0, q.indexOf(a))],
          g = clean([...P, ...Q.slice(1, -1)]);
        if (!g) continue;
        m.f = m.f.filter((_, n) => !x.f.includes(n));
        m.f.push(g);
      }
    if (type === "edge") {
      const e = edges(m),
        n = new Map();
      for (const [, x] of e)
        for (const q of [x.a, x.b]) n.set(q, (n.get(q) ?? 0) + 1);
      const gone = new Set([...S].flatMap(ends).filter((q) => n.get(q) === 2));
      m.f = m.f.map((f) => {
        const g = f.filter((q) => !gone.has(q));
        return g.length > 2 ? g : f;
      });
    }
    tidy(m);
  }
  /* Catmull-Clark, the same rule Sculta's subsurf uses */
  function smoother(m) {
    const e = edges(m),
      c = m.f.map((f) => centre(m, f)),
      v = [...m.v.map((p) => [...p])],
      mid = new Map(),
      n = m.v.length,
      F = m.v.map(() => []),
      E = m.v.map(() => []),
      rim = m.v.map(() => []);
    m.f.forEach((f, i) => f.forEach((q) => F[q].push(c[i])));
    for (const [k, x] of e) {
      const h = V.mid([m.v[x.a], m.v[x.b]]);
      for (const q of [x.a, x.b]) {
        E[q].push(h);
        if (x.f.length !== 2) rim[q].push(h);
      }
      mid.set(
        k,
        v.push(
          x.f.length === 2
            ? V.mid([m.v[x.a], m.v[x.b], c[x.f[0]], c[x.f[1]]])
            : h,
        ) - 1,
      );
    }
    for (let i = 0; i < n; i++) {
      if (rim[i].length) {
        const r = V.mid(rim[i].slice(0, 2));
        v[i] = V.add(V.mul(m.v[i], 0.5), r, 0.5);
        continue;
      }
      const k = F[i].length;
      if (!k) continue;
      const a = V.mid(F[i]),
        b = V.mid(E[i]);
      v[i] = [0, 1, 2].map((j) => (a[j] + 2 * b[j] + (k - 3) * m.v[i][j]) / k);
    }
    const f = [];
    m.f.forEach((g, i) => {
      const x = v.push(c[i]) - 1;
      g.forEach((q, j) =>
        f.push([
          q,
          mid.get(K(q, g[(j + 1) % g.length])),
          x,
          mid.get(K(g[(j + g.length - 1) % g.length], q)),
        ]),
      );
    });
    return { v, f };
  }
  const volume = (m) =>
    m.f.reduce((a, f) => {
      for (let i = 1; i < f.length - 1; i++)
        a += V.dot(m.v[f[0]], V.cross(m.v[f[i]], m.v[f[i + 1]])) / 6;
      return a;
    }, 0);
  /* bevel is for simple edges: one line, or one round, without a crossing */
  function simple(m, sel) {
    const n = new Map(),
      v = new Map();
    for (const k of sel) for (const q of ends(k)) n.set(q, (n.get(q) ?? 0) + 1);
    for (const [, x] of edges(m))
      for (const q of [x.a, x.b]) v.set(q, (v.get(q) ?? 0) + 1);
    return [...n].every(([q, c]) => c <= 2 && v.get(q) <= 4);
  }
  const $ = (s) => root.querySelector(s),
    esc = (t) => String(t).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const I = {
    note: '<path d="M21 14a2 2 0 0 1-2 2H8l-5 5V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    rail: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 6h7v12H3z" fill="currentColor"/>',
    select: '<path d="M4 4l6.5 16 2.4-7.1L20 10.5z" fill="currentColor"/>',
    move: '<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/>',
    rotate: '<path d="M21 12a9 9 0 1 1-3-6.700L21 8"/><path d="M21 3v5h-5"/>',
    scale:
      '<path d="M14 4h6v6M20 4l-8 8"/><rect x="4" y="12" width="8" height="8" rx="1"/>',
    extrude: '<path d="M12 13V3M8 7l4-4 4 4"/><path d="M5 13h14v7H5z"/>',
    inset:
      '<rect x="3" y="3" width="18" height="18" rx="1"/><rect x="8" y="8" width="8" height="8" rx="1" fill="currentColor"/>',
    bevel: '<path d="M4 20V11l7-7h9v16z"/>',
    loop: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M12 4v16" stroke-dasharray="2.500 2.500"/>',
    add: '<path d="M12 5v14M5 12h14"/>',
    dots: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    point:
      '<rect x="4" y="4" width="16" height="16" rx="1" opacity=".45"/><circle cx="4.500" cy="19.500" r="3" fill="currentColor"/>',
    edge: '<rect x="4" y="4" width="16" height="16" rx="1" opacity=".45"/><path d="M4 4v16" stroke-width="4"/>',
    face: '<rect x="4" y="4" width="16" height="16" rx="1" fill="currentColor"/>',
    soft: '<circle cx="12" cy="12" r="2.500" fill="currentColor"/><circle cx="12" cy="12" r="6" opacity=".7"/><circle cx="12" cy="12" r="10" opacity=".4"/>',
    mirror:
      '<path d="M12 3v18" stroke-dasharray="2.500 2.500"/><path d="M9 7v10H3zM15 7v10h6z"/>',
    smooth: '<path d="M4 20c0-9 5-16 16-16"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
    ask: '<path d="m12 3 1.900 5.800a2 2 0 0 0 1.300 1.300L21 12l-5.800 1.900a2 2 0 0 0-1.300 1.300L12 21l-1.900-5.800a2 2 0 0 0-1.300-1.300L3 12l5.800-1.900a2 2 0 0 0 1.300-1.300z"/>',
    code: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>',
    out: '<path d="M12 3v12M7 8l5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
  };
  const icon = (n, s = 17) =>
    `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${I[n]}</svg>`;
  root
    .querySelectorAll("[data-i]")
    .forEach((e) => (e.innerHTML = icon(e.dataset.i, 16)));
  const canvas = $("#view"),
    stage = $("#stage"),
    AX = ["#e8857c", "#9ccb86", "#86aef0"],
    LIT = [0.54, 0.71, 1];
  let objs = [],
    active = 0,
    picked = new Set([0]),
    mode = "edit",
    type = "face",
    sel = new Set(),
    tool = "move",
    soft = false,
    radius = 22,
    mirror = false,
    modal = null,
    past = [],
    future = [],
    hover = null,
    ghost = null,
    box = null,
    press = null,
    asking = false,
    told = null,
    before = null,
    script = false,
    screen = "try",
    mouse = [0, 0],
    busy = false;
  const me = () => objs[active],
    mesh = () => me().m;

  const editor = $("#script textarea"),
    status = $("#result");
  let original = "",
    matches = false,
    versions = [],
    pending = null,
    draft = null,
    revision = 0;
  // Snapshots share immutable source strings. The pre-gesture snapshot
  // survives a cancelled gesture without creating a project version.
  function changed() {
    if (matches && original && versions.at(-1) !== original)
      versions = [...versions, original];
    if (draft !== null && draft !== original) pending = draft;
    draft = null;
    revision++;
    matches = false;
    message("");
  }
  function message(text, error = false) {
    status.setAttribute("role", error ? "alert" : "status");
    status.textContent = text;
  }
  function liveSource() {
    if (matches && original) return original;
    if (!objs.length) return 'units("cm")\nbody = box(40, 40, 40)';
    return sceneSource(objs.map((o) => shownMesh(o)));
  }
  let shownRevision = -1;
  function refresh() {
    $("#pane").classList.toggle("coding", script);
    $("#code").setAttribute("aria-pressed", String(script));
    $("#script").hidden = !script;
    if (!script) return;
    $("#shaped").hidden = $("#source").hidden = !original || matches;
    $("#resume").hidden = pending === null;
    $("#current").textContent = matches ? "Reset" : "Current mesh";
    if (shownRevision !== revision) {
      editor.value = draft ?? liveSource();
      shownRevision = revision;
    }
  }
  editor.oninput = () => {
    draft = editor.value;
    message("Unapplied edits");
  };
  $("#current").onclick = () => {
    draft = null;
    editor.value = liveSource();
    message("");
    editor.focus();
  };
  $("#resume").onclick = () => {
    editor.value = draft = pending;
    pending = null;
    refresh();
    message("Unapplied edits");
    editor.focus();
  };
  $("#source").onclick = () => {
    if (draft !== null && draft !== original) pending = draft;
    refresh();
    editor.value = draft = original;
    message("Applying replaces hand edits.");
    editor.focus();
  };
  $("#code").onclick = () => {
    if (modal) finish();
    script = !script;
    refresh();
    if (script) editor.focus();
    else canvas.focus();
  };
  editor.onkeydown = (e) => {
    e.stopPropagation();
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };
  $("#apply").onclick = submit;
  async function submit() {
    if (busy || modal) return;
    const text = editor.value,
      base = revision;
    if (original && !matches && text !== liveSource()) {
      const dialog = $("#replace");
      if (dialog.open) return;
      dialog.returnValue = "";
      await new Promise((resolve) => {
        dialog.addEventListener("close", resolve, { once: true });
        dialog.showModal();
      });
      if (
        disposed ||
        dialog.returnValue !== "apply" ||
        base !== revision ||
        text !== editor.value
      )
        return;
    }
    busy = true;
    $("#apply").disabled = true;
    message("Running locally…");
    try {
      const scene = await runScript(text);
      if (disposed || base !== revision) return;
      if (base !== revision || text !== editor.value || modal)
        throw Error("Model or code changed. Apply again.");
      for (const o of scene) validate(o.m);
      // A model undo restores the previous committed source, not the
      // newly submitted text that was in the editor just before Apply.
      draft = null;
      keep(false);
      objs = scene;
      active = 0;
      mode = "object";
      picked = new Set([0]);
      sel = new Set();
      type = "face";
      tool = "move";
      ghost = null;
      soft = mirror = false;
      original = text;
      matches = true;
      draft = null;
      all();
      fly(whole());
      message("Applied");
      canvas.focus();
    } catch (error) {
      if (!disposed && revision === base)
        message(String(error.message || error).slice(0, 600), true);
    } finally {
      busy = false;
      $("#apply").disabled = false;
      draw();
    }
  }

  const shot = () => ({
      original,
      versions,
      pending,
      matches,
      draft,
      objs: objs.map((o) => ({ ...o, m: copy(o.m) })),
      active,
      picked: new Set(picked),
      mode,
      type,
      sel: new Set(sel),
    }),
    put = (s) => {
      objs = s.objs.map((o) => ({ ...o, m: copy(o.m) }));
      ({ active, mode, type, original, versions, pending, matches, draft } = s);
      revision++;
      message("");
      picked = new Set(s.picked);
      sel = new Set(s.sel);
    };
  const keep = (hand = true) => {
    past.push(shot());
    if (hand) changed();
    else revision++;
    if (past.length > 80) past.shift();
    future = [];
    before = null;
    told = null;
  };
  function step(a, b) {
    if (modal || !a.length) return;
    const wasEmpty = !objs.length;
    b.push(shot());
    put(a.pop());
    if (wasEmpty && objs.length) {
      flight++;
      Object.assign(cam, whole());
    }
    before = null;
    told = null;
    all();
  }
  /* ---- the view ---- */
  const gl = canvas.getContext("webgl", {
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    }),
    sh = (t, s) => {
      const o = gl.createShader(t);
      gl.shaderSource(o, s);
      gl.compileShader(o);
      return o;
    };
  let pr;
  function setup() {
    pr = gl.createProgram();
    gl.attachShader(
      pr,
      sh(
        gl.VERTEX_SHADER,
        "attribute vec3 p;attribute vec3 n;attribute vec4 c;uniform mat4 m;uniform vec3 r,u,f;varying vec4 k;void main(){gl_PointSize=max(n.x,1.);gl_Position=m*vec4(p,1.);if(c.a<2.){k=c;}else{vec3 e=vec3(dot(n,r),dot(n,u),dot(n,f));float a=max(dot(e,normalize(vec3(-.45,.75,.6))),0.),b=max(dot(e,normalize(vec3(.8,.1,.5))),0.);k=vec4(c.rgb*(.26+.66*a+.26*b),1.);}}",
      ),
    );
    gl.attachShader(
      pr,
      sh(
        gl.FRAGMENT_SHADER,
        "precision mediump float;varying vec4 k;void main(){gl_FragColor=vec4(k.rgb*k.a,k.a);}",
      ),
    );
    gl.linkProgram(pr);
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    ["p", "n", "c"].forEach((a, i) => {
      const l = gl.getAttribLocation(pr, a);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, i === 2 ? 4 : 3, gl.FLOAT, false, 40, i * 12);
    });
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  setup();
  const cam = { yaw: -0.62, tilt: 0.4, far: 330, at: [0, 0, 42] },
    F = 1 / Math.tan(0.26);
  let M,
    axes,
    eye,
    W = 1,
    H = 1;
  const fit = () => F * Math.min(1, (W / H) * 1.05);
  function aim() {
    const d = [
        Math.sin(cam.yaw) * Math.cos(cam.tilt),
        -Math.cos(cam.yaw) * Math.cos(cam.tilt),
        Math.sin(cam.tilt),
      ],
      r = [Math.cos(cam.yaw), Math.sin(cam.yaw), 0],
      u = V.cross(d, r);
    eye = V.add(cam.at, d, cam.far);
    axes = { r, u, f: d };
    const f = fit(),
      n = cam.far / 20,
      z = cam.far * 6,
      a = (f * H) / W,
      e = -(z + n) / (z - n),
      g = (-2 * z * n) / (z - n),
      t = [-V.dot(r, eye), -V.dot(u, eye), -V.dot(d, eye)];
    M = [
      a * r[0],
      f * u[0],
      e * d[0],
      -d[0],
      a * r[1],
      f * u[1],
      e * d[1],
      -d[1],
      a * r[2],
      f * u[2],
      e * d[2],
      -d[2],
      a * t[0],
      f * t[1],
      e * t[2] + g,
      -t[2],
    ];
  }
  const clip = (p) =>
      [0, 1, 2, 3].map(
        (i) => M[i] * p[0] + M[4 + i] * p[1] + M[8 + i] * p[2] + M[12 + i],
      ),
    flat = (p) => {
      const c = clip(p);
      return [((c[0] / c[3] + 1) / 2) * W, ((1 - c[1] / c[3]) / 2) * H];
    },
    unitPx = (p) => V.dot(V.sub(eye, p), axes.f) / (H / 2) / fit();
  const send = (a) => {
    if (!a.length) return;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(a), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, a.length / 10);
  };
  function stroke(out, a, b, px, c, lift = 0.0022) {
    const x = clip(a),
      y = clip(b);
    if (x[3] < 1 || y[3] < 1) return;
    let dx = (y[0] / y[3] - x[0] / x[3]) * W,
      dy = (y[1] / y[3] - x[1] / x[3]) * H;
    const l = Math.hypot(dx, dy) || 1;
    dx /= l;
    dy /= l;
    const e = (q, s, k) => {
      const w = (unitPx(q) * px) / 2,
        o = V.add(
          V.add(q, axes.r, (-dy * s + dx * k) * w),
          axes.u,
          (dx * s + dy * k) * w,
        ),
        p = V.add(o, V.sub(eye, o), lift);
      out.push(p[0], p[1], p[2], 0, 0, 0, ...c);
    };
    e(a, -1, -0.5);
    e(b, -1, 0.5);
    e(b, 1, 0.5);
    e(a, -1, -0.5);
    e(b, 1, 0.5);
    e(a, 1, -0.5);
  }
  function dot2(out, q, px, c, lift = 0.004) {
    const w = (unitPx(q) * px) / 2,
      n = 10;
    for (let i = 0; i < n; i++)
      for (const t of [null, i, i + 1]) {
        const a =
            t === null
              ? q
              : V.add(
                  V.add(q, axes.r, Math.cos((t * 6.2832) / n) * w),
                  axes.u,
                  Math.sin((t * 6.2832) / n) * w,
                ),
          p = V.add(a, V.sub(eye, a), lift);
        out.push(p[0], p[1], p[2], 0, 0, 0, ...c);
      }
  }
  function solid(out, m, tint, smooth = 0.8) {
    const n = m.f.map((f) => normalOf(m, f)),
      at = m.v.map(() => []);
    m.f.forEach((f, i) => f.forEach((q) => at[q].push(i)));
    m.f.forEach((f, i) => {
      const c = tint(i),
        ns = f.map((q) => {
          let s = [0, 0, 0];
          for (const k of at[q])
            if (V.dot(n[k], n[i]) > smooth) s = V.add(s, n[k]);
          return V.unit(s);
        });
      const put = (j) => out.push(...m.v[f[j]], ...ns[j], c[0], c[1], c[2], 2);
      if (
        f.length === 4 &&
        V.len(V.sub(m.v[f[0]], m.v[f[2]])) > V.len(V.sub(m.v[f[1]], m.v[f[3]]))
      ) {
        for (const j of [0, 1, 3, 1, 2, 3]) put(j);
      } else
        for (let j = 1; j < f.length - 1; j++) {
          put(0);
          put(j);
          put(j + 1);
        }
    });
  }
  const shownMesh = (o, lv = o.level) => {
    let m = o.m;
    for (let i = 0; i < lv; i++) m = smoother(m);
    return m;
  };
  let due = false;
  const draw = () => {
    if (!due) {
      due = true;
      requestAnimationFrame(() => {
        due = false;
        if (!disposed) paint();
      });
    }
  };
  const fast = createFastRenderer(gl);
  const now = () => (before ? before.objs : objs);
  function paint() {
    if (gl.isContextLost()) return;
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    if (!W || !H || !objs.length) return;
    const r = Math.min(devicePixelRatio || 1, 2),
      w = (W * r) | 0,
      h = (H * r) | 0;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    scene();
    overlay();
  }
  const uniforms = () => {
    const U = (n) => gl.getUniformLocation(pr, n);
    gl.uniformMatrix4fv(U("m"), false, M);
    for (const k of "ruf") gl.uniform3fv(U(k), axes[k]);
  };
  function scene(grid = true) {
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    aim();
    uniforms();
    let o = [];
    if (grid) {
      for (let i = -12; i <= 12; i++) {
        const c = [1, 1, 1, i % 5 ? 0.035 : 0.07];
        if (i) stroke(o, [i * 12, -144, 0], [i * 12, 144, 0], 1, c, 0);
        if (i) stroke(o, [-144, i * 12, 0], [144, i * 12, 0], 1, c, 0);
      }
      stroke(o, [-144, 0, 0], [144, 0, 0], 1.3, [0.72, 0.36, 0.33, 0.75], 0);
      stroke(o, [0, -144, 0], [0, 144, 0], 1.3, [0.42, 0.62, 0.36, 0.75], 0);
      gl.depthMask(false);
      send(o);
      gl.depthMask(true);
    }
    const list = now(),
      edit = mode === "edit" && grid && !before;
    list.forEach((q, n) => {
      if (grid && modal && n === active && !q.level && modal.kind !== "bevel") {
        fast({ m: q.m, M, axes, type, sel, edit, gesture: modal });
        return;
      }
      const S = edit && n === active && type === "face" ? sel : null,
        m = shownMesh(q),
        base =
          mode === "object" || n === active
            ? [0.8, 0.82, 0.84]
            : [0.5, 0.51, 0.53];
      o = [];
      solid(o, m, (i) => (S && !q.level && S.has(i) ? [0.5, 0.66, 1] : base));
      send(o);
      if (!grid) return;
      const e = edges(q.m);
      o = [];
      if (edit && n === active) {
        const P = pts(),
          deep = q.level ? [0.95, 0.96, 1, 0.55] : [0.05, 0.055, 0.06, 0.85];
        for (const [k, x] of e) {
          const a = q.m.v[x.a],
            b = q.m.v[x.b],
            lit =
              type === "edge"
                ? sel.has(k)
                : type === "point"
                  ? sel.has(x.a) && sel.has(x.b)
                  : x.f.some((i) => sel.has(i));
          stroke(o, a, b, lit ? 2.4 : 1.15, lit ? [...LIT, 1] : deep);
        }
        if (type === "point")
          q.m.v.forEach((p, i) =>
            dot2(
              o,
              p,
              sel.has(i) ? 9 : 5.5,
              sel.has(i) ? [...LIT, 1] : [0.04, 0.045, 0.05, 1],
            ),
          );
        if (type === "face")
          q.m.f.forEach(
            (f, i) =>
              V.len(V.sub(q.m.v[f[0]], q.m.v[f[2]])) / unitPx(q.m.v[f[0]]) >
                26 &&
              Math.min(
                V.len(V.sub(q.m.v[f[0]], q.m.v[f[1]])),
                V.len(V.sub(q.m.v[f[1]], q.m.v[f[2]])),
              ) /
                unitPx(q.m.v[f[0]]) >
                9 &&
              dot2(
                o,
                centre(q.m, f),
                sel.has(i) ? 6 : 3.5,
                sel.has(i) ? [1, 1, 1, 1] : [0.05, 0.055, 0.06, 0.8],
              ),
          );
        send(o);
        if (hover && !modal) {
          o = [];
          const c = [1, 1, 1, 0.95];
          if (type === "point") dot2(o, q.m.v[hover.k], 10, c, 0.006);
          else if (type === "edge") {
            const [a, b] = ends(hover.k);
            if (q.m.v[a] && q.m.v[b])
              stroke(o, q.m.v[a], q.m.v[b], 2.6, c, 0.005);
          } else
            q.m.f[hover.k]?.forEach((a, j, f) =>
              stroke(o, q.m.v[a], q.m.v[f[(j + 1) % f.length]], 2, c, 0.005),
            );
          send(o);
        }
        if (q.level && S) {
          o = [];
          for (const i of S)
            q.m.f[i]?.forEach((a, j, f) =>
              stroke(
                o,
                q.m.v[a],
                q.m.v[f[(j + 1) % f.length]],
                2.4,
                [...LIT, 1],
                0.006,
              ),
            );
          send(o);
        }
        if (ghost) {
          o = [];
          for (const [a, b] of ghost.lines)
            stroke(o, a, b, 2.6, [1, 0.84, 0.4, 1], 0.007);
          send(o);
        }
      } else {
        const on = mode === "object" && picked.has(n) && !before,
          hov = mode === "object" && hover?.obj === n;
        for (const [, x] of e) {
          const sharp =
            x.f.length !== 2 ||
            V.dot(normalOf(q.m, q.m.f[x.f[0]]), normalOf(q.m, q.m.f[x.f[1]])) <
              0.8;
          if (!sharp || (q.level && !on)) continue;
          if (!q.level || on)
            stroke(
              o,
              q.m.v[x.a],
              q.m.v[x.b],
              on ? 2.2 : 1.2,
              on
                ? [...LIT, q.level ? 0.5 : 1]
                : hov
                  ? [1, 1, 1, 0.9]
                  : [0.04, 0.045, 0.05, 0.85],
            );
        }
        send(o);
      }
    });
  }
  /* the chosen points, and the middle they turn around */
  function pts() {
    if (mode === "object") return new Set();
    const m = mesh();
    return type === "point"
      ? new Set([...sel].filter((i) => m.v[i]))
      : type === "edge"
        ? new Set([...sel].flatMap(ends))
        : new Set([...sel].flatMap((i) => m.f[i] ?? []));
  }
  const pivot = () => {
    const l =
      mode === "object"
        ? [...picked].flatMap((i) => objs[i]?.m.v ?? [])
        : side([...pts()]).map((i) => mesh().v[i]);
    return l.length ? V.mid(l) : null;
  };
  const side = (l) => {
      if (!mirror || mode === "object") return l;
      const s = flank(l),
        q = l.filter((i) => mesh().v[i][0] * s > -0.01);
      return q.length ? q : l;
    },
    flank = (l) =>
      (press?.p3?.[0] ?? modal?.flank ?? (axes ? axes.f[0] : 1)) >= 0 ? 1 : -1;
  /* handles on the model */
  const DIR = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    hand = () =>
      before || ghost || busy
        ? null
        : ["move", "rotate", "scale"].includes(tool)
          ? pivot()
          : null;
  function ringPts(c, a, r) {
    const u = DIR[(a + 1) % 3],
      v = DIR[(a + 2) % 3];
    return [...Array(49)].map((_, i) =>
      V.add(
        V.add(c, u, Math.cos((i * Math.PI) / 24) * r),
        v,
        Math.sin((i * Math.PI) / 24) * r,
      ),
    );
  }
  function overlay() {
    let o = "";
    const c = modal ? modal.pivot : hand();
    if (c) {
      const s = unitPx(c) * 74,
        p = flat(c);
      if (modal) {
        if (modal.axis !== null && modal.axis < 3) {
          const a = flat(V.add(c, DIR[modal.axis], -400)),
            b = flat(V.add(c, DIR[modal.axis], 400));
          o += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${AX[modal.axis]}" stroke-width="1.3"/>`;
        }
        if (soft && modal.soft)
          o += `<circle cx="${p[0]}" cy="${p[1]}" r="${radius / unitPx(c)}" fill="none" stroke="#fff" stroke-opacity=".5" stroke-dasharray="4 4"/>`;
      } else if (tool === "rotate")
        for (let a = 0; a < 3; a++) {
          const l = ringPts(c, a, s * 0.85),
            front = [];
          l.forEach((q, i) => {
            const z = V.dot(V.sub(q, c), axes.f) > -s * 0.06;
            if (z) {
              const f = flat(q);
              front.push(
                (front.length && front.last === i - 1 ? "L" : "M") +
                  f[0].toFixed(1) +
                  " " +
                  f[1].toFixed(1),
              );
              front.last = i;
            }
          });
          o += `<path d="${front.join("")}" fill="none" stroke="${AX[a]}" stroke-width="${hover?.hand === a ? 4 : 2.4}" stroke-linecap="round"/>`;
        }
      else
        for (let a = 0; a < 3; a++) {
          const q = flat(V.add(c, DIR[a], s)),
            l = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (l < 14) continue;
          const on = hover?.hand === a,
            t = (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI;
          o +=
            `<line x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}" stroke="${AX[a]}" stroke-width="${on ? 4 : 2.6}"/>` +
            (tool === "move"
              ? `<path d="M-3-7 13 0-3 7z" transform="translate(${q[0]} ${q[1]}) rotate(${t})" fill="${AX[a]}"/>`
              : `<rect x="-6" y="-6" width="12" height="12" rx="2" transform="translate(${q[0]} ${q[1]}) rotate(${t})" fill="${AX[a]}"/>`);
        }
      if (!modal)
        o += `<circle cx="${p[0]}" cy="${p[1]}" r="${hover?.hand === 3 ? 7 : 5}" fill="#f2f3f4" stroke="#08090a" stroke-width="1.5"/>`;
    }
    $("#over").innerHTML = o;
    if (!modal) {
      ball();
      facts();
    }
  }
  function ball() {
    const l = [];
    DIR.forEach((d, a) => {
      for (const s of [1, -1])
        l.push({
          a,
          s,
          x: V.dot(d, axes.r) * s * 30,
          y: -V.dot(d, axes.u) * s * 30,
          z: V.dot(d, axes.f) * s,
        });
    });
    l.sort((p, q) => p.z - q.z);
    $("#ball").innerHTML =
      '<circle class="bg" r="41"/>' +
      l
        .map(
          (p) =>
            (p.s > 0
              ? `<line x2="${p.x}" y2="${p.y}" stroke="${AX[p.a]}" stroke-width="2"/>`
              : "") +
            `<g data-eye="${p.a}${p.s > 0 ? "+" : "-"}" role="button" aria-label="${["Right", "Back", "Top", "Left", "Front", "Below"][p.a + (p.s > 0 ? 0 : 3)]}"><circle cx="${p.x}" cy="${p.y}" r="${p.s > 0 ? 9 : 6}" fill="${AX[p.a]}" fill-opacity="${p.s > 0 ? 1 : 0.4}"/>${p.s > 0 ? `<text x="${p.x}" y="${p.y}">${"XYZ"[p.a]}</text>` : ""}</g>`,
        )
        .join("");
  }
  const R = (x) => Math.round(x * 10) / 10 + 0;
  function facts() {
    let t = "";
    const l =
      mode === "object"
        ? [...picked].flatMap((i) => objs[i]?.m.v ?? [])
        : [...pts()].map((i) => mesh().v[i]);
    if (l.length) {
      const a = [0, 1, 2].map((i) =>
          l.reduce((a, q) => Math.min(a, q[i]), Infinity),
        ),
        b = [0, 1, 2].map((i) =>
          l.reduce((a, q) => Math.max(a, q[i]), -Infinity),
        );
      t = a.map((x, i) => R(b[i] - x)).join(" × ") + " cm";
    }
    $("#facts").textContent = t;
  }
  /* ---- what is under the pointer ---- */
  const ray = (q) => {
    const g = fit();
    return V.unit(
      V.add(
        V.add(V.mul(axes.f, -1), axes.r, (((q[0] / W) * 2 - 1) * W) / H / g),
        axes.u,
        (1 - (q[1] / H) * 2) / g,
      ),
    );
  };
  function strike(m, o, d) {
    let best = null;
    m.f.forEach((f, i) => {
      for (let j = 1; j < f.length - 1; j++) {
        const a = m.v[f[0]],
          e = V.sub(m.v[f[j]], a),
          g = V.sub(m.v[f[j + 1]], a),
          h = V.cross(d, g),
          z = V.dot(e, h);
        if (Math.abs(z) < 1e-9) continue;
        const s = V.sub(o, a),
          u = V.dot(s, h) / z;
        if (u < 0 || u > 1) continue;
        const q = V.cross(s, e),
          v = V.dot(d, q) / z;
        if (v < 0 || u + v > 1) continue;
        const r = V.dot(g, q) / z;
        if (r > 0 && (!best || r < best.r)) best = { r, i };
      }
    });
    return best;
  }
  const hidden = (m, p, slack = 0.012) => {
    const d = V.sub(p, eye),
      l = V.len(d),
      h = strike(m, eye, V.mul(d, 1 / l));
    return h && h.r < l * (1 - slack);
  };
  function nearEdge(q, max = 12) {
    const m = mesh(),
      l = [];
    for (const [k, x] of edges(m)) {
      const A = m.v[x.a],
        B = m.v[x.b],
        a = flat(A),
        b = flat(B),
        d = [b[0] - a[0], b[1] - a[1]],
        t = Math.max(
          0,
          Math.min(
            1,
            ((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1]) /
              (d[0] ** 2 + d[1] ** 2 || 1),
          ),
        ),
        e = Math.hypot(a[0] + d[0] * t - q[0], a[1] + d[1] * t - q[1]);
      if (e < max) l.push({ k, t, e, p: V.add(A, V.sub(B, A), t) });
    }
    l.sort((a, b) => a.e - b.e);
    return l.find((x) => !hidden(m, x.p)) ?? null;
  }
  function under(q) {
    const c = hand();
    if (c) {
      const s = unitPx(c) * 74,
        p = flat(c);
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 9) return { hand: 3 };
      let best = null,
        d = 9;
      for (let a = 0; a < 3; a++) {
        if (tool === "rotate") {
          for (const r of ringPts(c, a, s * 0.85)) {
            if (V.dot(V.sub(r, c), axes.f) < -s * 0.06) continue;
            const f = flat(r),
              e = Math.hypot(f[0] - q[0], f[1] - q[1]);
            if (e < d) {
              d = e;
              best = a;
            }
          }
        } else {
          const f = flat(V.add(c, DIR[a], s * 1.08)),
            l = [f[0] - p[0], f[1] - p[1]],
            k = l[0] ** 2 + l[1] ** 2;
          if (k < 196) continue;
          const t = Math.max(
              0.2,
              Math.min(1, ((q[0] - p[0]) * l[0] + (q[1] - p[1]) * l[1]) / k),
            ),
            e = Math.hypot(p[0] + l[0] * t - q[0], p[1] + l[1] * t - q[1]);
          if (e < d) {
            d = e;
            best = a;
          }
        }
      }
      if (best !== null) return { hand: best };
    }
    if (mode === "object") {
      let b = null;
      const d = ray(q);
      objs.forEach((o, i) => {
        const h = strike(shownMesh(o), eye, d);
        if (h && (!b || h.r < b.r)) b = { r: h.r, obj: i };
      });
      return b;
    }
    const m = mesh();
    if (type === "point") {
      const l = m.v
        .map((p, i) => {
          const f = flat(p);
          return { k: i, e: Math.hypot(f[0] - q[0], f[1] - q[1]) };
        })
        .filter((x) => x.e < 15)
        .sort((a, b) => a.e - b.e);
      const h = l.find((x) => !hidden(m, m.v[x.k]));
      return h ? { k: h.k } : null;
    }
    if (type === "edge") {
      const e = nearEdge(q);
      return e ? { k: e.k, t: e.t } : null;
    }
    const h = strike(m, eye, ray(q));
    return h ? { k: h.i } : null;
  }
  const twin = (S) => {
    if (!mirror || mode === "object") return S;
    const m = mesh(),
      key = (p) => p.map((x) => Math.round(x * 50)).join(),
      at = new Map(m.v.map((p, i) => [key(p), i])),
      t = (i) => at.get(key([-m.v[i][0] + 0, m.v[i][1], m.v[i][2]])),
      o = new Set(S);
    if (type === "point")
      for (const i of S) {
        const x = t(i);
        if (x !== undefined) o.add(x);
      }
    if (type === "edge") {
      const e = edges(m);
      for (const k of S) {
        const [a, b] = ends(k).map(t);
        if (a !== undefined && b !== undefined && e.has(K(a, b)))
          o.add(K(a, b));
      }
    }
    if (type === "face") {
      const f = new Map(
        m.f.map((f, i) => [[...f].sort((a, b) => a - b).join(), i]),
      );
      for (const i of S) {
        const l = m.f[i].map(t);
        const x = l.includes(undefined)
          ? undefined
          : f.get(l.sort((a, b) => a - b).join());
        if (x !== undefined) o.add(x);
      }
    }
    return o;
  };
  function loopAt(q) {
    const m = mesh();
    if (type === "face") {
      const e = nearEdge(q, 1e9),
        s = e && strip(m, e.k);
      return new Set(s ? s.quads.map((x) => x.at) : []);
    }
    const e = nearEdge(q, 40);
    if (!e) return new Set();
    const l = edgeLoop(m, e.k);
    return type === "edge" ? l : new Set([...l].flatMap(ends));
  }
  /* ---- grabbing: one way for keys, handles and tools ---- */
  const NAMES = {
    move: "Move",
    rotate: "Rotate",
    scale: "Scale",
    extrude: "Extrude",
    inset: "Inset",
    bevel: "Bevel",
  };
  function grab(kind, axis = null, drag = false) {
    if (modal || before || busy) return;
    if (mode === "object" && !["move", "rotate", "scale"].includes(kind))
      return;
    if (mode === "object" ? !picked.size : !pts().size) {
      tell("Select something first");
      return;
    }
    if (["extrude", "inset"].includes(kind) && type !== "face") {
      tell("Choose Faces first, key 3");
      return;
    }
    if (kind === "bevel" && type === "point") {
      tell("Choose Edges or Faces first");
      return;
    }
    const undoTo = shot();
    modal = {
      kind,
      axis,
      drag,
      typed: "",
      segs: 1,
      from: [...mouse],
      undoTo,
      soft:
        ["move", "rotate", "scale"].includes(kind) && mode === "edit" && soft,
    };
    press && (modal.p3 = press.p3);
    if (mode === "object") {
      start(
        core,
        [...picked].map((i) => objs[i].m),
      );
      modal.list = [...picked].flatMap((i) =>
        objs[i].m.v.map((p, j) => ({ i, j, p: [...p], w: 1 })),
      );
      modal.pivot = pivot();
    } else {
      const m = mesh();
      modal.flank = flank();
      const border = kind === "extrude" || kind === "inset";
      const r = start(core, [m], border ? sel : null);
      if (border) {
        const S = [...sel];
        if (!r) {
          modal = null;
          tell("There is no border to work on");
          return;
        }
        modal.normal = facing(
          m,
          mirror
            ? S.filter((i) => centre(m, m.f[i])[0] * modal.flank > -0.01)
            : S,
        );
        if (kind === "extrude") modal.axis = 3;
      }
      if (kind === "bevel") modal.start = copy(m);
      const S = pts();
      let list = [...S];
      modal.pivot =
        kind === "bevel"
          ? V.mid(list.map((i) => m.v[i]))
          : V.mid(side(list).map((i) => m.v[i]));
      const at = list.map((i) => m.v[i]);
      modal.list = m.v.map((p, j) => {
        let w = S.has(j) ? 1 : 0;
        if (!w && modal.soft) {
          let d = 1e9;
          for (const q of at) d = Math.min(d, V.len(V.sub(p, q)));
          const t = Math.max(0, 1 - d / radius);
          w = t * t * (3 - 2 * t);
          return { j, p: [...p], w, d };
        }
        return { j, p: [...p], w, d: 0 };
      });
      if (kind === "bevel") {
        modal.edges =
          type === "edge"
            ? new Set(sel)
            : new Set(
                [...edges(m)]
                  .filter(
                    ([, x]) =>
                      x.f.some((i) => sel.has(i)) &&
                      x.f.length === 2 &&
                      V.dot(
                        normalOf(m, m.f[x.f[0]]),
                        normalOf(m, m.f[x.f[1]]),
                      ) < 0.8,
                  )
                  .map(([k]) => k),
              );
        if (!modal.edges.size || !simple(m, modal.edges)) {
          modal = null;
          tell("Bevel works on a simple edge, like the rim of a mug");
          return;
        }
      }
    }
    told = null;
    stage.classList.add("busy");
    run();
  }
  function amount() {
    const g = modal,
      d = [mouse[0] - g.from[0], mouse[1] - g.from[1]],
      px = unitPx(g.pivot),
      c = flat(g.pivot),
      t = g.typed !== "" && isFinite(+g.typed) ? +g.typed : null,
      A = g.axis === 3 ? g.normal : g.axis !== null ? DIR[g.axis] : null;
    if (g.kind === "move" || g.kind === "extrude") {
      if (A) {
        let k = t;
        if (k === null) {
          const a = flat(g.pivot),
            b = flat(V.add(g.pivot, A, 10)),
            s = [(b[0] - a[0]) / 10, (b[1] - a[1]) / 10],
            q = s[0] ** 2 + s[1] ** 2;
          k = q < 0.02 ? -d[1] * px : (d[0] * s[0] + d[1] * s[1]) / q;
          const f = cam.far < 120 ? 10 : 2;
          k = Math.round(k * f) / f;
        }
        return { v: V.mul(A, k), n: k };
      }
      if (t !== null) return { v: [t, 0, 0], n: t };
      const v = V.add(V.mul(axes.r, d[0] * px), axes.u, -d[1] * px);
      return { v, n: V.len(v) };
    }
    if (g.kind === "rotate") {
      let a = t;
      const n = A ?? axes.f;
      if (a === null) {
        const x = Math.atan2(g.from[1] - c[1], g.from[0] - c[0]),
          y = Math.atan2(mouse[1] - c[1], mouse[0] - c[0]);
        a = (-(y - x) * 180) / Math.PI;
        a = ((a + 540) % 360) - 180;
        if (A && V.dot(A, axes.f) < 0) a = -a;
        a = Math.round(a);
      }
      return { a: (a * Math.PI) / 180, n: a, A: n };
    }
    const far = Math.hypot(g.from[0] - c[0], g.from[1] - c[1]),
      near = Math.hypot(mouse[0] - c[0], mouse[1] - c[1]);
    if (g.kind === "scale") {
      let k = t;
      if (k === null) {
        if (A && g.drag) {
          const b = flat(V.add(g.pivot, A, 10)),
            s = [b[0] - c[0], b[1] - c[1]],
            l = Math.hypot(...s) || 1;
          k = 1 + (d[0] * s[0] + d[1] * s[1]) / l / 74;
        } else
          k = g.drag
            ? 1 + (d[0] - d[1]) / 110
            : far < 12
              ? 1 + (near - far) / 90
              : near / far;
        k = Math.round(k * 100) / 100;
      }
      return { k, n: k };
    }
    return {
      n:
        t ??
        Math.max(
          0,
          Math.round(
            (g.kind === "inset" && far > 12
              ? far - near
              : Math.hypot(...d) * 0.6) *
              px *
              10,
          ) / 10,
        ),
    };
  }
  function run() {
    const g = modal,
      x = amount();
    g.now = x;

    if (g.kind === "bevel") {
      me().m = copy(g.start);
      if (x.n > 0) {
        const f = bevel(me().m, g.edges, x.n, g.segs);
        sel = new Set(f.filter((i) => me().m.f[i]));
        g.faces = true;
      }
    } else apply(core, g, x, me(), objs, mirror);
    const on = g.axis === 3 ? "" : g.axis !== null ? " " + "XYZ"[g.axis] : "",
      n = g.typed !== "" ? g.typed : R(x.n),
      u = g.kind === "rotate" ? "°" : g.kind === "scale" ? "×" : " cm";
    $("#say").hidden = false;
    $("#say").innerHTML =
      `<span>${NAMES[g.kind]}${on}</span><b>${g.kind === "scale" ? g.typed || x.k.toFixed(2) : n}${u}</b><small>${g.kind === "bevel" ? "Wheel makes it rounder" : g.soft ? "Wheel changes the reach" : ["move", "rotate", "scale"].includes(g.kind) && g.axis === null && !g.drag ? "X, Y or Z keeps it on a line" : g.drag ? "" : "Click to set, Esc to cancel"}</small>`;
    draw();
  }
  function finish(ok = true) {
    const g = modal;
    if (!g) return;
    modal = null;
    stage.classList.remove("busy");
    if (ok && g.kind === "bevel") tidy(mesh());
    if (!ok) put(g.undoTo);
    else {
      const moved = Math.abs(g.now.n - (g.kind === "scale" ? 1 : 0)) > 1e-6;
      if (!moved) {
        put(g.undoTo);
      } else {
        past.push(g.undoTo);
        changed();
        if (past.length > 80) past.shift();
        future = [];
        if (g.kind === "bevel" && g.faces) type = "face";
      }
    }
    all();
  }
  /* ---- tools that are not a grab ---- */
  function change(f, fail) {
    keep();
    const ok = f(mesh());
    if (ok === false) {
      put(past.pop());
      tell(fail);
    }
    all();
  }
  const OPS = {
    merge: () => {
      const S = pts();
      if (S.size < 2) return tell("Select two or more points");
      change((m) => {
        const i = merge(m, S);
        const to = tidy(m);
        type = "point";
        sel = new Set([to.get(i)]);
      });
    },
    fill: () => {
      const S = pts();
      change((m) => {
        const ok = fill(m, S);
        if (ok) {
          type = "face";
          sel = new Set([m.f.length - 1]);
        }
        return ok;
      }, "Select the edges around a hole first");
    },
    bridge: () => {
      const S = [...sel];
      if (type !== "face" || S.length !== 2)
        return tell("Select two faces with the same number of edges");
      change((m) => {
        const ok = bridge(m, S);
        if (ok) sel = new Set();
        return ok;
      }, "The two faces need the same number of edges");
    },
    remove: () => {
      if (mode === "object") {
        if (!picked.size) return;
        keep();
        objs = objs.filter((_, i) => !picked.has(i));
        picked = new Set();
        active = 0;
        if (!objs.length) {
          all();
          return;
        }
        all();
        return;
      }
      if (!sel.size) return tell("Select something first");
      change((m) => {
        remove(m, type, sel);
        sel = new Set();
        if (!m.f.length) {
          return false;
        }
      }, "Keep at least one face");
    },
    double: () => {
      keep();
      const n = [...picked].map((i) => {
        objs.push({
          ...objs[i],
          name: objs[i].name + " copy",
          m: copy(objs[i].m),
        });
        return objs.length - 1;
      });
      picked = new Set(n);
      active = n[0] ?? 0;
      all();
      grab("move");
    },
    join: () => {
      if (picked.size < 2)
        return tell("Select two or more objects, with Shift");
      keep();
      const [a, ...l] = [...picked].sort((x, y) => x - y),
        m = objs[a].m;
      for (const i of l) {
        const n = m.v.length;
        m.v.push(...objs[i].m.v);
        m.f.push(...objs[i].m.f.map((f) => f.map((q) => q + n)));
      }
      objs = objs.filter((_, i) => !l.includes(i));
      active = a;
      picked = new Set([a]);
      all();
    },
    every: () => {
      if (mode === "object") picked = new Set(objs.keys());
      else {
        const m = mesh(),
          l =
            type === "point"
              ? m.v.keys()
              : type === "edge"
                ? edges(m).keys()
                : m.f.keys();
        sel = sel.size ? new Set() : new Set(l);
      }
      all();
    },
  };
  function add(k) {
    keep();
    const m =
      k === "box"
        ? SHAPES.box()
        : k === "cylinder"
          ? SHAPES.cylinder()
          : SHAPES.ball();
    const x = objs.length
      ? objs.reduce(
          (a, o) => o.m.v.reduce((b, p) => Math.max(b, p[0]), a),
          -Infinity,
        ) + 30
      : 0;
    m.v.forEach((p) => (p[0] += x));
    let n = k,
      i = 2;
    while (objs.some((o) => o.name === n)) n = k + " " + i++;
    objs.push({ name: n, m, level: 0 });
    active = objs.length - 1;
    picked = new Set([active]);
    mode = "object";
    tool = "move";
    sel = new Set();
    all();
    if (x) fly(whole());
  }
  function setMode(n) {
    if (modal) return;
    if (n === "edit" && !objs.length) return;
    if (n === "edit" && picked.size) active = [...picked][0];
    if (n === "object") picked = new Set([active]);
    mode = n;
    sel = new Set();
    ghost = null;
    if (!["select", "move", "rotate", "scale"].includes(tool)) tool = "move";
    all();
  }
  function setType(n) {
    const S = pts(),
      m = mesh();
    type = n;
    sel =
      n === "point"
        ? S
        : n === "edge"
          ? new Set(
              [...edges(m)]
                .filter(([, x]) => S.has(x.a) && S.has(x.b))
                .map(([k]) => k),
            )
          : new Set(
              [...m.f.keys()].filter((i) => m.f[i].every((q) => S.has(q))),
            );
    all();
  }
  let timer;
  function tell(t) {
    if (disposed) return;
    const s = $("#say");
    s.textContent = t;
    s.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(hint, 2300);
  }
  function hint() {
    if (!modal) $("#say").hidden = true;
  }
  /* ---- pointer ---- */
  const spot = (e) => {
      const b = canvas.getBoundingClientRect();
      return [e.clientX - b.left, e.clientY - b.top];
    },
    fingers = new Map();
  canvas.onpointerdown = (e) => {
    mouse = spot(e);
    canvas.focus({ preventScroll: true });
    if (modal) {
      finish(e.button !== 2);
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, mouse);
    const touch = e.pointerType === "touch",
      turn = e.button === 1 || e.button === 2 || e.altKey;
    const u = turn ? null : under(mouse),
      d = ray(mouse),
      h = objs.length ? strike(mesh(), eye, d) : null;
    press = {
      q: mouse,
      last: mouse,
      moved: false,
      turn,
      touch,
      u,
      shift: e.shiftKey,
      alt: e.altKey,
      p3: h && u?.hand === undefined ? V.add(eye, d, h.r) : null,
    };
    if (u?.hand !== undefined && !before) {
      press.hand = true;
      grab(tool, u.hand === 3 ? null : u.hand, true);
    }
  };
  canvas.onpointermove = (e) => {
    const q = spot(e);
    mouse = q;
    if (modal) {
      run();
      return;
    }
    if (fingers.size === 2 && fingers.has(e.pointerId)) {
      const o = [...fingers].find(([i]) => i !== e.pointerId)[1],
        p = fingers.get(e.pointerId);
      zoom(
        Math.hypot(p[0] - o[0], p[1] - o[1]) /
          Math.hypot(q[0] - o[0], q[1] - o[1]),
      );
      fingers.set(e.pointerId, q);
      if (press) press.moved = true;
      return;
    }
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, q);
    if (!press) {
      if (!objs.length) return;
      if (mode === "edit" && tool === "loop") {
        const h = nearEdge(q, 40),
          t = h && (Math.abs(h.t - 0.5) < 0.07 ? 0.5 : h.t),
          s = h && strip(mesh(), h.k);
        ghost = s ? { k: h.k, t, lines: ghostLines(s, t) } : null;
        hover = null;
        draw();
        return;
      }
      const u = under(q);
      const same =
        u?.k === hover?.k && u?.obj === hover?.obj && u?.hand === hover?.hand;
      canvas.className =
        tool === "loop" ? "cut" : u?.hand !== undefined ? "grab" : "";
      if (!same) {
        hover = u;
        draw();
      }
      return;
    }
    if (Math.hypot(q[0] - press.q[0], q[1] - press.q[1]) > 4)
      press.moved = true;
    if (press.moved) {
      if (press.turn || press.touch) {
        canvas.className = "turn";
        hover = null;
        if (e.shiftKey && press.turn && !press.alt) {
          const k = unitPx(cam.at);
          cam.at = V.add(
            V.add(cam.at, axes.r, -(q[0] - press.last[0]) * k),
            axes.u,
            (q[1] - press.last[1]) * k,
          );
        } else orbit(q[0] - press.last[0], q[1] - press.last[1]);
        draw();
      } else if (tool !== "loop") {
        box = [
          Math.min(q[0], press.q[0]),
          Math.min(q[1], press.q[1]),
          Math.max(q[0], press.q[0]),
          Math.max(q[1], press.q[1]),
        ];
        const b = $("#box");
        b.hidden = false;
        b.style.cssText = `left:${box[0]}px;top:${box[1]}px;width:${box[2] - box[0]}px;height:${box[3] - box[1]}px`;
      }
    }
    press.last = q;
  };
  const ghostLines = (s, t) => {
    const m = mesh(),
      at = (l) => V.add(m.v[l[0]], V.sub(m.v[l[1]], m.v[l[0]]), t),
      p = s.lines.map(at);
    return p
      .slice(1)
      .map((x, i) => [p[i], x])
      .concat(
        s.closed !== false && s.quads.length === s.lines.length
          ? [[p.at(-1), p[0]]]
          : [],
      );
  };
  canvas.onpointerup = canvas.onpointercancel = (e) => {
    fingers.delete(e.pointerId);
    const p = press;
    if (!p) return;
    canvas.className = "";
    if (modal) {
      if (modal.drag) {
        finish(e.type !== "pointercancel");
        press = null;
      }
      return;
    }
    press = null;
    if (box) {
      boxed(box, p.shift);
      box = null;
      $("#box").hidden = true;
      all();
      return;
    }
    if (p.moved || before) return;
    if (mode === "edit" && tool === "loop") {
      const h = nearEdge(mouse, 40);
      if (h) {
        const t = ghost?.t ?? (Math.abs(h.t - 0.5) < 0.07 ? 0.5 : h.t);
        change((m) => {
          const n = loopCut(m, h.k, t);
          if (!n) return false;
          type = "edge";
          sel = new Set(n);
        }, "This edge has no ring of four-sided faces");
      }
      ghost = null;
      draw();
      return;
    }
    if (p.turn && !p.alt) return;
    if (mode === "object") {
      const i = p.u?.obj;
      if (i === undefined) {
        if (!p.shift) picked = new Set();
      } else if (p.shift) picked.has(i) ? picked.delete(i) : picked.add(i);
      else {
        picked = new Set([i]);
      }
      if (picked.size) active = [...picked].at(-1);
      all();
      return;
    }
    const k = p.u?.k;
    if (p.alt) {
      const l = twin(loopAt(mouse));
      sel = p.shift ? new Set([...sel, ...l]) : l;
    } else if (k === undefined) {
      if (!p.shift) sel = new Set();
    } else {
      const l = twin(new Set([k]));
      if (p.shift) {
        const off = sel.has(k);
        for (const x of l) off ? sel.delete(x) : sel.add(x);
      } else sel = l;
    }
    all();
  };
  canvas.ondblclick = (e) => {
    if (mode !== "edit" || modal || tool === "loop" || before) return;
    mouse = spot(e);
    const l = twin(loopAt(mouse));
    if (l.size) {
      sel = l;
      all();
    }
  };
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onpointerleave = () => {
    if (!press && !modal && (hover || ghost)) {
      hover = ghost = null;
      draw();
    }
  };
  function boxed(b, more) {
    const inside = (p) => {
      const f = flat(p);
      return f[0] >= b[0] && f[0] <= b[2] && f[1] >= b[1] && f[1] <= b[3];
    };
    if (mode === "object") {
      const l = [...objs.keys()].filter((i) => objs[i].m.v.some(inside));
      picked = new Set(more ? [...picked, ...l] : l);
      if (picked.size) active = [...picked][0];
      return;
    }
    const m = mesh(),
      see = (p) => inside(p) && !hidden(m, p),
      l =
        type === "point"
          ? [...m.v.keys()].filter((i) => see(m.v[i]))
          : type === "edge"
            ? [...edges(m)]
                .filter(
                  ([, x]) =>
                    inside(m.v[x.a]) &&
                    inside(m.v[x.b]) &&
                    !hidden(m, V.mid([m.v[x.a], m.v[x.b]])),
                )
                .map(([k]) => k)
            : [...m.f.keys()].filter((i) => see(centre(m, m.f[i])));
    sel = twin(new Set(more ? [...sel, ...l] : l));
  }
  const orbit = (x, y) => {
      cam.yaw -= x * 0.008;
      cam.tilt = Math.max(-1.5, Math.min(1.56, cam.tilt + y * 0.008));
    },
    zoom = (k) => {
      cam.far = Math.max(8, Math.min(1200, cam.far * k));
      draw();
    };
  stage.addEventListener(
    "wheel",
    (e) => {
      if (e.target.closest("#notes")) return;
      e.preventDefault();
      if (modal?.kind === "bevel") {
        modal.segs = Math.max(
          1,
          Math.min(6, modal.segs + (e.deltaY < 0 ? 1 : -1)),
        );
        run();
        return;
      }
      if (modal?.soft) {
        radius = Math.max(
          4,
          Math.min(150, radius * Math.exp(-e.deltaY * 0.0015)),
        );
        for (const l of modal.list)
          if (l.d) {
            const t = Math.max(0, 1 - l.d / radius);
            l.w = t * t * (3 - 2 * t);
          }
        run();
        return;
      }
      zoom(Math.exp(e.deltaY * 0.0012));
    },
    { passive: false },
  );
  let flight = 0;
  function fly(to) {
    const a = { ...cam },
      t0 = performance.now(),
      me = ++flight;
    let y = to.yaw ?? a.yaw;
    while (y - a.yaw > Math.PI) y -= 2 * Math.PI;
    while (y - a.yaw < -Math.PI) y += 2 * Math.PI;
    const b = { ...a, ...to, yaw: y },
      f = (t) => {
        if (me !== flight) return;
        const k = matchMedia("(prefers-reduced-motion:reduce)").matches
            ? 1
            : Math.min(1, (t - t0) / 280),
          e = 1 - (1 - k) ** 3;
        for (const n of ["yaw", "tilt", "far"])
          cam[n] = a[n] + (b[n] - a[n]) * e;
        cam.at = V.add(a.at, V.sub(b.at, a.at), e);
        paint();
        if (k < 1) requestAnimationFrame(f);
      };
    requestAnimationFrame(f);
  }
  function whole() {
    const p = objs.flatMap((o) => o.m.v),
      a = [0, 1, 2].map((i) => p.reduce((a, q) => Math.min(a, q[i]), Infinity)),
      b = [0, 1, 2].map((i) =>
        p.reduce((a, q) => Math.max(a, q[i]), -Infinity),
      ),
      h = canvas.clientHeight || 700;
    return {
      at: V.add(V.mid([a, b]), [0, 0, 1], -V.len(V.sub(b, a)) * 0.05),
      far: Math.max(12, V.len(V.sub(b, a)) * (h < 520 ? 3.5 : 2.75)),
    };
  }
  let spin = null;
  $("#ball").onpointerdown = (e) => {
    spin = {
      x: e.clientX,
      y: e.clientY,
      g: e.target.closest("[data-eye]")?.dataset.eye,
      moved: false,
    };
    $("#ball").setPointerCapture(e.pointerId);
  };
  $("#ball").onpointermove = (e) => {
    if (!spin) return;
    const x = e.clientX - spin.x,
      y = e.clientY - spin.y;
    if (Math.hypot(x, y) > 3 || spin.moved) {
      spin.moved = true;
      orbit(x * 1.6, y * 1.6);
      spin.x = e.clientX;
      spin.y = e.clientY;
      draw();
    }
  };
  $("#ball").onpointerup = () => {
    const s = spin;
    spin = null;
    if (s && !s.moved && s.g) look(s.g);
  };
  const look = (g) =>
    fly(
      {
        "0+": { yaw: Math.PI / 2, tilt: 0 },
        "0-": { yaw: -Math.PI / 2, tilt: 0 },
        "1+": { yaw: Math.PI, tilt: 0 },
        "1-": { yaw: 0, tilt: 0 },
        "2+": { yaw: 0, tilt: 1.5607 },
        "2-": { yaw: 0, tilt: -1.5 },
      }[g],
    );
  /* ---- keys, the same as in Blender ---- */
  listen("keydown", (e) => {
    if (e.target.closest("dialog")) return;
    if (/INPUT|TEXTAREA/.test(root.activeElement?.tagName)) {
      if (e.key === "Escape") {
        root.activeElement?.blur();
      }
      return;
    }
    if (
      screen === "empty" &&
      !((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z")
    )
      return;
    e.stopPropagation();
    const k = e.key.toLowerCase(),
      c = e.ctrlKey || e.metaKey;
    if (modal) {
      if ("xyz".includes(k) && k.length === 1) {
        const a = "xyz".indexOf(k);
        if (modal.kind === "inset" || modal.kind === "bevel") return;
        modal.axis =
          modal.axis === a ? (modal.kind === "extrude" ? 3 : null) : a;
        run();
      } else if (/^[0-9.\-]$/.test(e.key)) {
        modal.typed =
          e.key === "-"
            ? modal.typed.startsWith("-")
              ? modal.typed.slice(1)
              : "-" + modal.typed
            : modal.typed + e.key;
        run();
      } else if (k === "backspace") {
        modal.typed = modal.typed.slice(0, -1);
        run();
      } else if (k === "enter" || k === " ") finish();
      else if (k === "escape") finish(false);
      else return;
      e.preventDefault();
      return;
    }
    const on = e.target.closest?.("button");
    if (on && (k === "enter" || k === " ")) return;
    const go = {
      g: () => grab("move"),
      r: () => grab("rotate"),
      s: () => grab("scale"),
      e: () => grab("extrude"),
      i: () => grab("inset"),
      b: () => grab("bevel"),
      k: () => {
        if (mode === "edit") setTool("loop");
      },
      m: () => mode === "edit" && OPS.merge(),
      f: () => mode === "edit" && OPS.fill(),
      x: OPS.remove,
      delete: OPS.remove,
      a: OPS.every,
      o: () => {
        soft = !soft;
        all();
      },
      tab: () => setMode(mode === "edit" ? "object" : "edit"),
      1: () => mode === "edit" && setType("point"),
      2: () => mode === "edit" && setType("edge"),
      3: () => mode === "edit" && setType("face"),
      escape: () => {
        if (before) {
          before = null;
          all();
        } else {
          sel = new Set();
          if (mode === "object") picked = new Set();
          if (tool === "loop") tool = "move";
          ghost = null;
          all();
        }
      },
      home: () => fly(whole()),
    };
    if (c && k === "z") {
      e.preventDefault();
      e.shiftKey ? step(future, past) : step(past, future);
      return;
    }
    if (c && k === "r") {
      e.preventDefault();
      if (mode === "edit") setTool("loop");
      return;
    }
    if (c && k === "j") {
      e.preventDefault();
      if (mode === "object") OPS.join();
      return;
    }
    if (e.shiftKey && k === "d" && mode === "object") {
      e.preventDefault();
      OPS.double();
      return;
    }
    if (c || e.altKey) return;
    if (go[k]) {
      e.preventDefault();
      if (before) before = null;
      go[k]();
    }
  });
  function setTool(t) {
    if (modal) return;
    if (["extrude", "inset", "bevel"].includes(t)) {
      const r = canvas.getBoundingClientRect();
      const c = pts().size ? flat(pivot()) : null;
      if (c) mouse = [c[0] + 70, c[1] + (t === "inset" ? 0 : 0)];
      grab(t);
      return;
    }
    tool = t;
    ghost = hover = null;
    all();
  }
  const RAIL = {
    edit: [
      ["select", "Select", "click or drag a box"],
      ["move", "Move", "G"],
      ["rotate", "Rotate", "R"],
      ["scale", "Scale", "S"],
      0,
      ["extrude", "Extrude", "E"],
      ["inset", "Inset", "I"],
      ["bevel", "Bevel", "B"],
      0,
      ["loop", "Loop cut", "K"],
      ["dots", "More", ""],
    ],
    object: [
      ["select", "Select", "click or drag a box"],
      ["move", "Move", "G"],
      ["rotate", "Rotate", "R"],
      ["scale", "Scale", "S"],
      0,
      ["add", "Add", ""],
      ["dots", "More", ""],
    ],
  };
  const MENU = {
    edit: [
      ["merge", "Merge points", "M"],
      ["fill", "Fill a hole", "F"],
      ["bridge", "Connect two faces", ""],
      ["remove", "Delete", "X"],
    ],
    object: [
      ["double", "Duplicate", "Shift D"],
      ["join", "Join", "Ctrl J"],
      ["remove", "Delete", "X"],
    ],
    add: [
      ["box", "Box"],
      ["cylinder", "Cylinder"],
      ["ball", "Ball"],
      ["file", "From a file"],
    ],
  };
  function all() {
    refresh();
    screen = objs.length ? "edit" : "empty";
    $("#pane").classList.toggle("editing", !!objs.length);
    if (screen !== "empty") active = Math.min(active, objs.length - 1);
    hover = null;
    $("#rail").innerHTML = RAIL[mode]
      .map((x) =>
        x
          ? `<button data-tool="${x[0]}" data-name="${x[1]}" data-key="${x[2]}" aria-label="${x[1]}" aria-pressed="${tool === x[0]}">${icon(x[0])}</button>`
          : "<hr>",
      )
      .join("");
    const t = (id, n, k, on, i) =>
      `<button data-${id} data-name="${n}" data-key="${k}" aria-label="${n}" aria-pressed="${on}">${icon(i, 15)}<span>${n}</span></button>`;
    $("#dock").innerHTML =
      (mode === "edit"
        ? t('type="point"', "Points", "1", type === "point", "point") +
          t('type="edge"', "Edges", "2", type === "edge", "edge") +
          t('type="face"', "Faces", "3", type === "face", "face") +
          "<hr>" +
          t('flip="soft"', "Soft", "O", soft, "soft") +
          t('flip="mirror"', "Mirror", "left and right", mirror, "mirror")
        : "") +
      t('flip="smooth"', "Smooth", "rounder surface", !!me()?.level, "smooth") +
      `<hr><button data-do="undo" aria-label="Undo" data-name="Undo" data-key="Ctrl Z" ${past.length ? "" : "disabled"}>${icon("undo", 15)}</button><button data-do="redo" aria-label="Redo" data-name="Redo" data-key="Ctrl Shift Z" ${future.length ? "" : "disabled"}>${icon("redo", 15)}</button>`;
    root
      .querySelectorAll("[data-mode]")
      .forEach((b) => (b.ariaPressed = String(b.dataset.mode === mode)));
    $("#export").innerHTML = icon("out", 15) + "<span>Export</span>";
    $("#name").textContent =
      screen === "empty" ? "New model" : (me()?.name ?? "");
    for (const s of [".head .two", "#export"]) $(s).hidden = screen === "empty";
    $("#menu").hidden = true;
    $("#export").ariaExpanded = "false";
    empty();
    $("#blankHistory").hidden =
      !!objs.length || (!past.length && !future.length);
    $("#blankHistory [data-do=undo]").disabled = !past.length;
    $("#blankHistory [data-do=redo]").disabled = !future.length;
    clearTimeout(timer);
    hint();
    draw();
  }
  function openMenu(b, l, at) {
    const m = $("#menu"),
      p = $("#pane").getBoundingClientRect(),
      r = b.getBoundingClientRect();
    if (!m.hidden && m.dataset.of === at) {
      m.hidden = true;
      b.ariaExpanded = "false";
      return;
    }
    m.dataset.of = at;
    m.innerHTML = l
      .map(
        ([k, n, x = ""]) =>
          `<button role="menuitem" data-pick="${at}:${k}">${n}<span>${x}</span></button>`,
      )
      .join("");
    m.hidden = false;
    b.ariaExpanded = "true";
    m.style.cssText =
      at === "export"
        ? `right:${p.right - r.right}px;top:46px`
        : `left:${r.right - p.left + 10}px;top:${Math.min(r.top - p.top, p.height - l.length * 34 - 22)}px`;
  }
  let thumbs = null;
  function empty() {
    const el = $("#empty");
    el.hidden = screen !== "empty";
    if (el.hidden) return;
    if (el.firstChild) return;
    thumbs ??= pictures();
    el.innerHTML = `<div><button id="drop" data-do="file"><b>Open a 3D file</b><span>or drop it here</span><small>OBJ, STL</small></button><h2>Or start with a shape</h2><div class="egs">${[
      ["box", "Box"],
      ["cylinder", "Cylinder"],
      ["ball", "Ball"],
    ]
      .map(
        ([k, n]) =>
          `<button data-new="${k}"><img alt="" src="${thumbs[k]}">${n}</button>`,
      )
      .join("")}</div></div>`;
  }
  function pictures() {
    const o = {},
      c = { ...cam },
      q = objs,
      w = canvas.width,
      h = canvas.height,
      a = [W, H];
    canvas.width = 480;
    canvas.height = 384;
    W = 480;
    H = 384;
    gl.viewport(0, 0, 480, 384);
    const md = mode;
    mode = "object";
    for (const k of ["box", "cylinder", "ball"]) {
      objs = [
        {
          m:
            k === "box"
              ? SHAPES.box()
              : k === "cylinder"
                ? SHAPES.cylinder(20, 40, 48)
                : SHAPES.ball(20, 48, 24),
          level: 0,
        },
      ];
      Object.assign(cam, { at: [0, 0, 20], far: 215, yaw: -0.62, tilt: 0.42 });
      scene(false);
      o[k] = canvas.toDataURL();
    }
    objs = q;
    mode = md;
    [W, H] = a;
    Object.assign(cam, c);
    canvas.width = w;
    canvas.height = h;
    return o;
  }
  listen("click", (e) => {
    if (e.target.closest("#projects,#code,#script")) return;
    const b = e.target.closest("button");
    if (!e.target.closest("#menu,[aria-expanded=true]"))
      $("#menu").hidden = true;
    if (!b) return;
    const d = b.dataset;
    if (modal) finish();
    if (d.mode) setMode(d.mode);
    else if (d.type) setType(d.type);
    else if (d.tool === "dots") openMenu(b, MENU[mode], mode);
    else if (d.tool === "add") openMenu(b, MENU.add, "add");
    else if (d.tool) setTool(d.tool);
    else if (d.pick) {
      const [at, k] = d.pick.split(":");
      $("#menu").hidden = true;
      if (at === "add" && k === "file") $("#file").click();
      else if (at === "add") add(k);
      else if (at === "export") download(k);
      else OPS[k]();
    } else if (d.flip) {
      if (d.flip === "soft") soft = !soft;
      else if (d.flip === "mirror") {
        mirror = !mirror;
        sel = twin(sel);
      } else {
        keep();
        const l = mode === "object" && picked.size ? [...picked] : [active],
          v = objs[l[0]].level ? 0 : 2;
        for (const i of l) objs[i].level = v;
      }
      all();
    } else if (d.do === "file") $("#file").click();
    else if (b.id === "export")
      openMenu(
        b,
        [
          ["stl", "For printing", "STL"],
          ["glb", "For the web", "GLB"],
        ],
        "export",
      );
    else if (d.new) {
      add(d.new);
      fly(whole());
      mode = "edit";
      type = "face";
      all();
    } else if (d.do === "undo") step(past, future);
    else if (d.do === "redo") step(future, past);
    if (
      !e.target.closest("#menu,[aria-expanded=true]") &&
      (objs.length || past.length || future.length)
    )
      canvas.focus({ preventScroll: true });
  });
  /* ---- opening a file ---- */
  const MOST = 30000;
  function weld(tris) {
    const m = { v: [], f: [] },
      at = new Map();
    for (const t of tris) {
      const f = t.map((p) => {
        const k = p.map((x) => Math.round(x * 1e4)).join();
        if (!at.has(k)) {
          at.set(k, m.v.length);
          m.v.push(p);
        }
        return at.get(k);
      });
      if (new Set(f).size === f.length) m.f.push(f);
    }
    return m;
  }
  function readStl(b) {
    const d = new DataView(b),
      n = b.byteLength > 84 ? d.getUint32(80, true) : 0;
    if (b.byteLength === 84 + n * 50) {
      if (n > MOST) throw "big";
      return weld(
        Array.from({ length: n }, (_, i) =>
          [0, 1, 2].map((k) =>
            [0, 1, 2].map((a) =>
              d.getFloat32(96 + i * 50 + k * 12 + a * 4, true),
            ),
          ),
        ),
      );
    }
    const p = [
      ...new TextDecoder()
        .decode(b)
        .matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g),
    ].map((x) => x.slice(1).map(Number));
    if (!p.length || p.length % 3) throw "broken";
    if (p.length > MOST * 3) throw "big";
    return weld(
      Array.from({ length: p.length / 3 }, (_, i) => p.slice(i * 3, i * 3 + 3)),
    );
  }
  function readObj(b) {
    const m = { v: [], f: [] };
    for (const l of new TextDecoder().decode(b).split(/\r?\n/)) {
      const w = l.trim().split(/\s+/);
      if (w[0] === "v") {
        const [x, y, z] = w.slice(1, 4).map(Number);
        m.v.push([x, -z, y]);
      } else if (w[0] === "f") {
        const f = w.slice(1).map((x) => {
          const i = parseInt(x);
          return i < 0 ? m.v.length + i : i - 1;
        });
        if (f.length > 2) m.f.push(f);
      }
      if (m.f.length > MOST) throw "big";
    }
    return m;
  }
  async function openFile(file) {
    if (!file) return;
    if (modal) finish(false);
    const [, name, end] = /^(.*?)\.?([^.]*)$/.exec(file.name),
      kind = end.toLowerCase(),
      say = (t) => {
        const e = $("#drop small");
        if (screen === "empty" && e) e.textContent = t;
        else tell(t);
      };
    if (!["stl", "obj"].includes(kind))
      return say("Choose an OBJ or STL file.");
    if (file.size > 16000000) return say("Choose a model under 16 MB.");
    let m;
    try {
      const project = scope;
      const bytes = await file.arrayBuffer();
      if (disposed || project !== scope) return;
      m = (kind === "stl" ? readStl : readObj)(bytes);
      validate(m);
      if (
        !m.f.length ||
        m.v.some((p) => p.some((x) => !Number.isFinite(x))) ||
        m.f.some((f) => f.some((i) => !(i >= 0 && i < m.v.length)))
      )
        throw "broken";
    } catch (e) {
      say(
        e === "big"
          ? "This file is too large (30,000 faces maximum)."
          : "This file cannot be read.",
      );
      return;
    }
    const lo = [0, 1, 2].map((i) =>
        m.v.reduce((a, p) => Math.min(a, p[i]), 1 / 0),
      ),
      hi = [0, 1, 2].map((i) =>
        m.v.reduce((a, p) => Math.max(a, p[i]), -1 / 0),
      ),
      big = Math.max(...hi.map((x, i) => x - lo[i])),
      k = big > 400 || big < 4 ? 60 / big : 1;
    keep();
    const x = objs.length
      ? objs.reduce(
          (a, o) => o.m.v.reduce((b, p) => Math.max(b, p[0]), a),
          -Infinity,
        ) + 15
      : (-(hi[0] - lo[0]) * k) / 2;
    m.v = m.v.map((p) => [
      (p[0] - lo[0]) * k + x,
      (p[1] - (lo[1] + hi[1]) / 2) * k,
      (p[2] - lo[2]) * k,
    ]);
    let n = name,
      i = 2;
    while (objs.some((o) => o.name === n)) n = `${name} ${i++}`;
    objs.push({ name: n, m, level: 0 });
    active = objs.length - 1;
    picked = new Set([active]);
    mode = "object";
    tool = "move";
    sel = new Set();
    all();
    fly(whole());
  }
  $("#file").addEventListener("change", (e) => {
    openFile(e.target.files[0]);
    e.target.value = "";
  });
  {
    const p = $("#pane");
    let t;
    p.addEventListener("dragover", (e) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      e.stopPropagation();
      p.classList.add("over");
      clearTimeout(t);
      t = setTimeout(() => p.classList.remove("over"), 250);
    });
    p.addEventListener("drop", (e) => {
      e.preventDefault();
      e.stopPropagation();
      p.classList.remove("over");
      openFile(e.dataTransfer.files[0]);
    });
  }
  function validate(m) {
    if (
      !Array.isArray(m?.v) ||
      !Array.isArray(m.f) ||
      !m.f.length ||
      m.v.length > 100000 ||
      m.f.length > 100000
    )
      throw Error("Invalid model size");
    if (
      m.v.some(
        (p) =>
          !Array.isArray(p) ||
          p.length !== 3 ||
          p.some((x) => !Number.isFinite(x) || Math.abs(x) > 1e9),
      ) ||
      m.f.some(
        (f) =>
          !Array.isArray(f) ||
          f.length < 3 ||
          f.length > 4096 ||
          f.some((i) => !Number.isInteger(i) || i < 0 || i >= m.v.length),
      )
    )
      throw Error("Invalid mesh");
    if (!m.v.some((p) => V.len(V.sub(p, m.v[0])) > 1e-10))
      throw Error("Empty mesh");
  }
  async function download(format) {
    try {
      const bytes = await exportModel(
        objs.map((o) => shownMesh(o)),
        format,
      );
      if (disposed) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob([bytes], {
          type: format === "glb" ? "model/gltf-binary" : "model/stl",
        }),
      );
      a.download = "model." + format;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch (error) {
      tell(error.message || "Export failed");
    }
  }
  const observer = new ResizeObserver(draw);
  observer.observe(stage);
  canvas.addEventListener("webglcontextrestored", () => {
    if (!disposed) {
      setup();
      all();
    }
  });
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    if (!disposed) tell("Restoring graphics…");
  });
  // Lens reuses the same pane when the picker opens it for another project.
  // Keep unsaved edits, camera and undo stacks scoped to that pane and project.
  let scope = null;
  const sessions = new Map();
  const initial = shot();
  const defaultCamera = { ...cam };
  all();
  return {
    switchProject(next) {
      if (scope === next) return;
      if (scope !== null) {
        if (modal) finish(false);
        sessions.set(scope, {
          state: shot(),
          past,
          future,
          cam: { ...cam },
          tool,
          mirror,
          soft,
          script,
        });
        const previous = sessions.get(next);
        sessions.delete(next);
        flight++;
        Object.assign(cam, previous?.cam ?? defaultCamera);
        past = previous?.past ?? [];
        future = previous?.future ?? [];
        tool = previous?.tool ?? "move";
        mirror = previous?.mirror ?? false;
        soft = previous?.soft ?? false;
        script = previous?.script ?? false;
        press = hover = ghost = box = spin = null;
        fingers.clear();
        $("#box").hidden = true;
        $("#replace").close();
        put(previous?.state ?? initial);
        all();
      }
      scope = next;
    },
    serialize() {
      if (modal) finish();
      if (!objs.length) throw Error("Open or add a shape first");
      for (const o of objs) validate(o.m);
      return JSON.stringify({
        objs,
        active,
        original,
        versions,
        pending,
        matches,
        draft,
      });
    },
    load(text, project) {
      if (project !== scope || disposed) return;
      const saved = JSON.parse(text);
      if (
        !Array.isArray(saved.objs) ||
        !saved.objs.length ||
        !saved.objs[saved.active] ||
        !Number.isInteger(saved.active)
      )
        throw Error("Invalid scene");
      const scene = saved.objs.map(({ m, name, level }) => {
        validate(m);
        if (typeof name !== "string" || ![0, 2].includes(level))
          throw Error("Invalid object");
        return { m: { v: m.v, f: m.f }, name, level };
      });
      if (modal) finish(false);
      keep(false);
      versions = Array.isArray(saved.versions)
        ? saved.versions.filter((v) => typeof v === "string")
        : [];
      pending = typeof saved.pending === "string" ? saved.pending : null;
      original = typeof saved.original === "string" ? saved.original : "";
      matches = !!original && saved.matches === true;
      draft = typeof saved.draft === "string" ? saved.draft : null;
      message("");
      objs = scene;
      active = saved.active;
      mode = "object";
      picked = new Set([active]);
      sel = new Set();
      tool = "move";
      mirror = soft = false;
      ghost = null;
      all();
      fly(whole());
    },
    dispose() {
      disposed = true;
      flight++;
      events.abort();
      observer.disconnect();
      clearTimeout(timer);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
