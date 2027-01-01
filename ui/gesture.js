// Upload once per gesture. Topology stays in the core while moving.
// Object gestures concatenate disjoint meshes in scene order.
export function start(core, meshes, faces) {
  let size = 0,
    count = 0;
  for (const m of meshes) {
    count += m.v.length;
    for (const f of m.f) size += 1 + f.length;
  }
  core.prepare(count, size);
  const coords = new Float64Array(core.memory.buffer, core.points(), count * 3);
  const data = new Uint32Array(core.memory.buffer, core.polygons(), size);
  let pos = 0,
    offset = 0;
  for (const m of meshes) {
    for (let i = 0; i < m.v.length; i++) coords.set(m.v[i], (offset + i) * 3);
    m.f.forEach((f, j) => {
      data[pos++] = f.length | (faces?.has(j) ? 0x80000000 : 0);
      for (const v of f) data[pos++] = v + offset;
    });
    offset += m.v.length;
  }
  const n = core.begin(!!faces);
  if (!n) return false;
  if (faces) {
    const m = meshes[0],
      out = new Uint32Array(core.memory.buffer, core.polygons(), core.length());
    m.f = [];
    for (let i = 0; i < out.length;) {
      const len = out[i++];
      m.f.push(Array.from(out.subarray(i, i + len)));
      i += len;
    }
    const p = new Float64Array(core.memory.buffer, core.points(), n * 3);
    while (m.v.length < n) {
      let j = m.v.length * 3;
      m.v.push([p[j], p[j + 1], p[j + 2]]);
    }
  }
  return true;
}
export function apply(core, g, x, me, objs, mirror) {
  const w = new Float64Array(core.memory.buffer, core.weights(), g.list.length);
  for (let i = 0; i < w.length; i++) w[i] = g.list[i].w;
  const op = { rotate: 1, scale: 2, inset: 3 }[g.kind] ?? 0;
  core.drag(
    op,
    ...g.pivot,
    ...(x.A ?? x.v ?? [0, 0, 0]),
    x.a ?? x.k ?? x.n,
    g.axis ?? -1,
    mirror ? (g.flank ?? 0) : 0,
  );
  const out = new Float64Array(core.memory.buffer, core.points(), 3 * w.length);
  for (let i = 0; i < w.length; i++) {
    if (!w[i]) {
      // A shrinking soft radius can release a point before the drag ends.
      if (g.soft) {
        const { j, p } = g.list[i];
        const target = me.m.v[j];
        for (let k = 0; k < 3; k++) target[k] = p[k];
      }
      continue;
    }
    const item = g.list[i],
      p = (objs[item.i] ?? me).m.v[item.j];
    p[0] = out[3 * i];
    p[1] = out[3 * i + 1];
    p[2] = out[3 * i + 2];
  }
}
