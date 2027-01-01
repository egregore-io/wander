import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { encodeScene } from "./encode.mjs";

// https://github.com/wrong-nebula/sculta/tree/b7079ac750f59270f8466f65af9dbf2e28db71de
// wasm/sculta.wasm, lib/edge.mjs and LICENSE are verbatim from the v0.6.0 Git tag.
test("the pinned offline engine exports both objects as GLB and binary STL", async () => {
  const wasm = readFileSync(new URL("./wasm/sculta.wasm", import.meta.url));
  const digest = createHash("sha256").update(wasm).digest("hex");
  assert.equal(
    digest,
    "9e923607191d44b9928927f1a94df6a74a9fc29715e7d245ec73e5c5582c7fda",
  );
  const adapter = readFileSync(new URL("./lib/edge.mjs", import.meta.url));
  assert.equal(
    createHash("sha256").update(adapter).digest("hex"),
    "0f79eba526c56752499ee632ff3d18a3949c7395691748521f999bfae6779fe9",
  );
  const cube = {
    v: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
    f: [
      [3, 2, 1, 0],
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
      [3, 0, 4, 7],
    ],
  };
  const objects = [
    cube,
    { v: cube.v.map(([x, y, z]) => [x + 3, y, z]), f: cube.f },
  ];
  const glb = Buffer.from(await encodeScene(wasm, objects, "glb"));
  assert.equal(glb.toString("ascii", 0, 4), "glTF");
  assert.equal(glb.readUInt32LE(8), glb.length);
  const scene = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
  assert.equal(scene.nodes.filter((node) => node.mesh !== undefined).length, 2);

  const stl = Buffer.from(await encodeScene(wasm, objects, "stl"));
  assert.equal(stl.readUInt32LE(80), 24);
  assert.equal(stl.length, 84 + 24 * 50);
});

test("a pulled box face stays a quad with four new walls in the saved mesh", async () => {
  const { start, apply } = await import("../ui/gesture.js");
  const { instance } = await WebAssembly.instantiate(
    readFileSync(new URL("../core/edit.wasm", import.meta.url)),
  );
  const m = {
    v: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
    f: [
      [3, 2, 1, 0],
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
      [3, 0, 4, 7],
    ],
  };
  assert.ok(start(instance.exports, [m], new Set([1])));
  const gesture = {
    kind: "extrude",
    pivot: [0.5, 0.5, 1],
    list: m.v.map((_, j) => ({ j, w: Number(m.f[1].includes(j)) })),
  };
  for (const dz of [3, 1]) {
    apply(
      instance.exports,
      gesture,
      { v: [0, 0, dz], n: dz },
      { m },
      [],
      false,
    );
    assert.deepEqual(
      m.f[1].map((i) => m.v[i][2]),
      Array(4).fill(1 + dz),
    );
    assert.equal(m.f.length, 10);
    assert.equal(m.v.length, 12);
  }
  const wasm = readFileSync(new URL("./wasm/sculta.wasm", import.meta.url));
  const stl = Buffer.from(await encodeScene(wasm, [m], "stl"));
  assert.equal(stl.readUInt32LE(80), 20);
});

test("a script returns editable named quads and rejects broken input", async () => {
  const { evaluateModel, sceneSource } = await import("./encode.mjs");
  const wasm = readFileSync(new URL("./wasm/sculta.wasm", import.meta.url));
  const scene = await evaluateModel(
    wasm,
    'units("cm")\nseat = box(40,32,5)\nleg = box(4,4,25)',
  );
  assert.deepEqual(scene.map((o) => o.name).sort(), ["leg", "seat"]);
  for (const { m } of scene) {
    assert.equal(m.f.length, 6);
    assert.ok(m.f.every((f) => f.length === 4 && f.every((i) => m.v[i])));
  }
  const copy = await evaluateModel(wasm, sceneSource(scene.map((o) => o.m)));
  // Sculta enumerates points in first-face order. Compare oriented polygons.
  const polygons = ({ m }) =>
    m.f
      .map(
        (face) =>
          face
            .map((_, i) =>
              JSON.stringify(
                face
                  .slice(i)
                  .concat(face.slice(0, i))
                  .map((j) => m.v[j]),
              ),
            )
            .sort()[0],
      )
      .sort();
  assert.deepEqual(copy.map(polygons), scene.map(polygons));
  await assert.rejects(evaluateModel(wasm, "bad = box("));
});

test("shaping a box preserves closed edge loops and exportable faces", async () => {
  const { SHAPES, edges, bevel, loopCut, fill, merge, smoother, tidy } =
    await import("../ui/mesh.js");
  const wasm = readFileSync(new URL("./wasm/sculta.wasm", import.meta.url));
  const cut = SHAPES.box();
  assert.equal(loopCut(cut, "0_1", 0.5).length, 4);
  assert.equal(cut.f.length, 10);
  const rounded = SHAPES.box();
  assert.ok(bevel(rounded, new Set(["4_5"]), 2, 3).length);
  tidy(rounded);
  const open = SHAPES.box();
  const [rim] = open.f.splice(1, 1);
  assert.equal(fill(open, new Set(rim.slice(0, 3))), false);
  assert.equal(fill(open, new Set(rim)), true);
  const joined = SHAPES.box();
  assert.equal(merge(joined, new Set(joined.v.keys())), null);
  assert.equal(merge(joined, new Set([0, 1])), 0);
  tidy(joined);
  assert.equal(joined.v.length, 7);
  const smooth = smoother(smoother(open));
  assert.equal(smooth.f.length, 96);
  for (const m of [cut, rounded, open, joined, smooth]) {
    assert.ok([...edges(m).values()].every((e) => e.f.length === 2));
    const bytes = await encodeScene(wasm, [m], "stl");
    assert.equal(Buffer.from(bytes).readUInt32LE(80), m.f.reduce((n,f) => n + f.length - 2, 0));
  }
});

test("shrinking soft reach returns released points to their initial positions", async () => {
  const { start, apply } = await import("../ui/gesture.js");
  const { SHAPES } = await import("../ui/mesh.js");
  const { instance: { exports: core } } = await WebAssembly.instantiate(
    readFileSync(new URL("../core/edit.wasm", import.meta.url)),
  );
  const m = SHAPES.box();
  start(core, [m], null);
  const list = m.v.map((p,j) => ({p: [...p], j, w: j ? 0.5 : 1}));
  const pull = () => apply(core, {kind:"move", soft:true, list, pivot:[0,0,0]},
    {v:[0,0,10], n:10}, {m}, [], false);
  pull();
  assert.equal(m.v[1][2], 5);
  list[1].w = 0;
  pull();
  assert.deepEqual(m.v[1], list[1].p);
  assert.equal(m.v[0][2], 10);
});

test("a bevel cannot collapse or reverse a box rim", async () => {
  const { SHAPES, bevel, tidy, V, normalOf } = await import("../ui/mesh.js");
  const rim = new Set(["4_5", "5_6", "6_7", "4_7"]);
  for (const width of [19, 19.99, 20, 21, 40]) {
    const m = SHAPES.box();
    const faces = bevel(m, rim, width);
    if (width >= 20) {
      assert.deepEqual(faces, []);
      assert.deepEqual(m, SHAPES.box());
      continue;
    }
    assert.ok(faces.length);
    tidy(m);
    for (const f of m.f) assert.ok(V.len(normalOf(m, f)) > 0);
    const top = m.f[1].map((i) => m.v[i]);
    const r = 20 - width;
    assert.deepEqual(top, [[-r,-r,40],[r,-r,40],[r,r,40],[-r,r,40]]);
  }
});

test("a saved pane still protects unsaved work in another project", async () => {
  const { lifecycle, paneActivity } = await import("../ui/lifetime.js");
  const reports = new Map();
  const controller = new AbortController();
  lifecycle.start({
    signal: controller.signal,
    reportActivity: (key, value) => value ? reports.set(key, value) : reports.delete(key),
    onDispose: fn => controller.signal.addEventListener("abort", fn),
  });
  const pane = paneActivity("model");
  const draft = {};
  pane.change("garden", draft);
  pane.saved("house", {});
  const finish = pane.begin();
  assert.deepEqual(reports.get("model"), {busy:true, unsaved:true});
  finish();
  pane.saved("garden", draft);
  assert.deepEqual(reports.get("model"), {busy:false, unsaved:false});
  pane.change("garden", {});
  assert.equal(reports.get("model").unsaved, true);
  pane.change("garden", draft);
  assert.equal(reports.get("model").unsaved, false);
  pane.close();
  lifecycle.stop("disabled");
  controller.abort();
  assert.equal(reports.size, 0);
});
