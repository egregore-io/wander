import { exportMesh } from "./lib/edge.mjs";

// Sculta-Pipe accepts tuples, including four-sided faces. Only validated
// numbers enter the script. Display names never become executable source.
function facets({ v, f }, index) {
  if (!v.length || !f.length)
    throw new Error("An object has no faces to export.");
  const points = v.map((point) => {
    if (point.length !== 3 || !point.every(Number.isFinite)) {
      throw new Error("A vertex has invalid coordinates.");
    }
    return "(" + point.join(",") + ")";
  });
  const faces = f.map((face) => {
    if (
      face.length < 3 ||
      !face.every((i) => Number.isInteger(i) && i >= 0 && i < v.length)
    ) {
      throw new Error("A face has invalid vertex references.");
    }
    return "(" + face.join(",") + ")";
  });
  return `part_${index} = facets([${points.join(",")}],[${faces.join(",")}])`;
}

export async function encodeScene(wasm, objects, format) {
  if (!objects.length) throw new Error("Add an object before exporting.");
  if (format !== "stl" && format !== "glb")
    throw new Error("Unsupported mesh format.");
  const script = sceneSource(objects);
  return exportMesh(script, format, { wasm, scene: true, strict: true });
}

// Sculta scene OBJ uses global indices and Z-up model units. Unlike the
// display triangle API, this preserves polygon loops and named parts.
export async function evaluateModel(wasm, source) {
  if (typeof source !== "string" || !source.trim() || source.length > 2000000)
    throw Error("Enter a script up to 2 million characters.");
  const unit =
    [...source.matchAll(/^\s*units\s*\(\s*"([^"]+)"\s*\)/gm)].at(-1)?.[1] ??
    "cm";
  const scale = { mm: 0.1, cm: 1, m: 100, in: 2.54, ft: 30.48, um: 0.0001 }[
    unit
  ];
  if (!Number.isFinite(scale)) throw Error("Use mm, cm, m, in, ft or um.");
  const bytes = await exportMesh(source, "obj", {
    wasm,
    scene: true,
    strict: true,
    unit: "cm",
  });
  if (bytes.length > 32000000) throw Error("Scene is too large to edit.");
  const objects = [];
  let current,
    count = 0,
    offset = 0,
    faces = 0;
  for (const line of new TextDecoder().decode(bytes).split("\n")) {
    if (line.startsWith("o ")) {
      offset = count;
      current = { name: line.slice(2), level: 0, m: { v: [], f: [] } };
      objects.push(current);
    } else if (line.startsWith("v ")) {
      if (++count > 100000) throw Error("Scene exceeds 100,000 points.");
      current.m.v.push(
        line
          .slice(2)
          .trim()
          .split(/\s+/)
          .map((x) => Number(x) * scale),
      );
    } else if (line.startsWith("f ")) {
      if (++faces > 30000) throw Error("Scene exceeds 30,000 faces.");
      current.m.f.push(
        line
          .slice(2)
          .trim()
          .split(/\s+/)
          .map((x) => parseInt(x, 10) - 1 - offset),
      );
    }
  }
  if (!objects.length || !faces) throw Error("The script produced no faces.");
  return objects;
}

export function sceneSource(objects) {
  return ['units("cm")', ...objects.map(facets)].join("\n");
}
