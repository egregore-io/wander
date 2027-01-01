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
