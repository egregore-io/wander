// Reuse the viewport shader and interleaved position, normal, tint format.
// Unlit points carry their screen diameter in normal.x.
const base = [0.8, 0.82, 0.84, 2],
  selected = [0.5, 0.66, 1, 2];
const wire = [0.05, 0.055, 0.06, 0.85],
  highlight = [0.54, 0.71, 1, 1],
  white = [1, 1, 1, 1];

function prepare({ m, type, sel, edit }) {
  const edges = new Map();
  let count = 0;
  for (let i = 0; i < m.f.length; i++) {
    const face = m.f[i];
    count += Math.max(0, face.length - 2) * 3;
    for (let j = 0; j < face.length; j++) {
      const x = face[j],
        y = face[(j + 1) % face.length];
      const a = Math.min(x, y),
        b = Math.max(x, y);
      const key = a * m.v.length + b;
      let edge = edges.get(key);
      if (!edge) {
        const lit =
          !edit ||
          (type === "edge" && sel.has(a + "_" + b)) ||
          (type === "point" && sel.has(a) && sel.has(b));
        edge = { a, b, first: i, second: -1, lit };
        edges.set(key, edge);
      } else {
        edge.second = edge.second === -1 ? i : -2;
      }
      if (type === "face" && sel.has(i)) edge.lit = true;
    }
  }
  const points = !edit
    ? 0
    : type === "point"
      ? m.v.length
      : type === "face"
        ? m.f.length
        : 0;
  const data = new Float32Array((count + edges.size * 2 + points) * 10);
  let offset = 6;
  for (let i = 0; i < m.f.length; i++) {
    const tint = edit && type === "face" && sel.has(i) ? selected : base;
    for (let j = 2; j < m.f[i].length; j++) {
      data.set(tint, offset);
      data.set(tint, offset + 10);
      data.set(tint, offset + 20);
      offset += 30;
    }
  }
  return {
    data,
    count,
    edges: [...edges.values()],
    normals: new Float32Array(m.f.length * 3),
    faces: m.f,
    vertices: m.v.length,
    type,
    edit,
    selection: new Set(sel),
  };
}

function distanceSquared(a, b) {
  const x = a[0] - b[0],
    y = a[1] - b[1],
    z = a[2] - b[2];
  return x * x + y * y + z * z;
}

function vertex(data, offset, p, x, y, z) {
  data[offset] = p[0];
  data[offset + 1] = p[1];
  data[offset + 2] = p[2];
  data[offset + 3] = x;
  data[offset + 4] = y;
  data[offset + 5] = z;
}

function updateFaces({ data, normals }, { v, f }) {
  let offset = 0;
  for (let i = 0; i < f.length; i++) {
    const face = f[i];
    if (face.length < 3) continue;
    // Newell normal stays finite on collapsed walls at the start of an extrusion.
    let x = 0,
      y = 0,
      z = 0;
    let a = v[face[face.length - 1]];
    for (let j = 0; j < face.length; j++) {
      const b = v[face[j]];
      x += (a[1] - b[1]) * (a[2] + b[2]);
      y += (a[2] - b[2]) * (a[0] + b[0]);
      z += (a[0] - b[0]) * (a[1] + b[1]);
      a = b;
    }
    const length = Math.sqrt(x * x + y * y + z * z) || 1;
    x /= length;
    y /= length;
    z /= length;
    normals[i * 3] = x;
    normals[i * 3 + 1] = y;
    normals[i * 3 + 2] = z;
    const rotate =
      face.length === 4 &&
      distanceSquared(v[face[0]], v[face[2]]) >
        distanceSquared(v[face[1]], v[face[3]])
        ? 1
        : 0;
    for (let j = 2; j < face.length; j++) {
      vertex(data, offset, v[face[rotate]], x, y, z);
      vertex(data, offset + 10, v[face[j - 1 + rotate]], x, y, z);
      vertex(data, offset + 20, v[face[(j + rotate) % face.length]], x, y, z);
      offset += 30;
    }
  }
}

function updateEdges({ edges, normals, data, count, edit }, v) {
  let offset = count * 10;
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    if (!edit && edge.second >= 0) {
      const a = edge.first * 3,
        b = edge.second * 3;
      if (
        normals[a] * normals[b] +
          normals[a + 1] * normals[b + 1] +
          normals[a + 2] * normals[b + 2] >=
        0.8
      )
        continue;
    }
    const tint = edge.lit ? highlight : wire;
    vertex(data, offset, v[edge.a], 0, 0, 0);
    vertex(data, offset + 10, v[edge.b], 0, 0, 0);
    data.set(tint, offset + 6);
    data.set(tint, offset + 16);
    offset += 20;
  }
  return offset / 10;
}

function updateMarkers(
  { data, type, edit, selection },
  { v, f },
  M,
  canvas,
  start,
) {
  if (!edit || type === "edge") return start;
  const ratio = canvas.width / canvas.clientWidth;
  let offset = start * 10;
  if (type === "point") {
    for (let i = 0; i < v.length; i++) {
      const lit = selection.has(i);
      vertex(data, offset, v[i], (lit ? 9 : 5.5) * ratio, 0, 0);
      data.set(lit ? highlight : wire, offset + 6);
      offset += 10;
    }
  } else {
    const factor =
      2 / (canvas.clientHeight * Math.sqrt(M[1] ** 2 + M[5] ** 2 + M[9] ** 2));
    for (let i = 0; i < f.length; i++) {
      const face = f[i];
      if (face.length < 3) continue;
      const a = v[face[0]],
        b = v[face[1]],
        c = v[face[2]];
      const unit = (M[3] * a[0] + M[7] * a[1] + M[11] * a[2] + M[15]) * factor;
      if (
        distanceSquared(a, c) <= 26 * 26 * unit * unit ||
        Math.min(distanceSquared(a, b), distanceSquared(b, c)) <=
          9 * 9 * unit * unit
      )
        continue;
      let x = 0,
        y = 0,
        z = 0;
      for (let j = 0; j < face.length; j++) {
        const p = v[face[j]];
        x += p[0];
        y += p[1];
        z += p[2];
      }
      const lit = selection.has(i);
      data[offset] = x / face.length;
      data[offset + 1] = y / face.length;
      data[offset + 2] = z / face.length;
      data[offset + 3] = (lit ? 6 : 3.5) * ratio;
      data.set(lit ? white : wire, offset + 6);
      offset += 10;
    }
  }
  return offset / 10;
}

function sameSelection(sel, cached) {
  if (sel.size !== cached.size) return false;
  for (const key of sel) if (!cached.has(key)) return false;
  return true;
}

export function createFastRenderer(gl) {
  // A drag owns fixed topology. Releasing it also releases the cached arrays.
  const cache = new WeakMap();
  return function drawFast(input) {
    const { m, M, type, sel, edit, gesture } = input;
    let batch = cache.get(gesture);
    if (
      !batch ||
      batch.faces !== m.f ||
      batch.vertices !== m.v.length ||
      batch.type !== type ||
      batch.edit !== edit ||
      !sameSelection(sel, batch.selection)
    ) {
      batch = prepare(input);
      cache.set(gesture, batch);
    }
    updateFaces(batch, m);
    const start = updateEdges(batch, m.v);
    const end = updateMarkers(batch, m, M, gl.canvas, start);
    gl.bufferData(gl.ARRAY_BUFFER, batch.data, gl.STREAM_DRAW);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 1);
    gl.drawArrays(gl.TRIANGLES, 0, batch.count);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(0, 0);
    gl.drawArrays(gl.LINES, batch.count, start - batch.count);
    if (end > start) {
      gl.depthFunc(gl.LEQUAL);
      gl.drawArrays(gl.POINTS, start, end - start);
      gl.depthFunc(gl.LESS);
    }
  };
}
