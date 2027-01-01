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
  if (!s.quads.length || !(t > 0 && t < 1)) return null;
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
  if (!(w > 0 && w <= room)) return [];
  const originalCount = m.v.length;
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
    // The two inset edges must still run in the original direction.
    // Checking area alone misses a rim that has passed through its center.
    const direction = V.sub(v[b], v[a]);
    const minimum = V.dot(direction, direction) * 1e-8;
    if (!(V.dot(V.sub(v[pb], v[pa]), direction) > minimum &&
          V.dot(V.sub(v[qb], v[qa]), direction) > minimum)) {
      v.length = originalCount;
      return [];
    }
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
  const faces = m.f
    .map((f) => clean(f.map((i) => (S.has(i) ? l[0] : i))))
    .filter(Boolean);
  if (!faces.some((f) => f.includes(l[0]))) return null;
  m.v[l[0]] = V.mid(l.map((i) => m.v[i]));
  m.f = faces;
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
  if (S.size < 3 || S.size > 4096 || next.size !== S.size) return false;
  const start = next.keys().next().value;
  const visited = new Set();
  let q = start;
  while (next.has(q) && !visited.has(q)) {
    visited.add(q);
    q = next.get(q);
  }
  if (q !== start || visited.size !== S.size) return false;
  const o = [...visited];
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
// The first subdivision makes one quad per face corner. The second
// splits each of those quads into four, even on mixed polygon meshes.
export function smoothFits(meshes) {
  let remaining = 100000;
  for (const m of meshes)
    for (const face of m.f) {
      remaining -= face.length * 4;
      if (remaining < 0) return false;
    }
  return true;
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

export { V, K, ends, copy, normalOf, centre, edges, tidy, SHAPES, facing, strip, loopCut, edgeLoop, bevel, merge, fill, bridge, remove, smoother, volume, simple };
