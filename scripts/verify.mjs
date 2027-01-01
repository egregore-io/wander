import {execFileSync} from "node:child_process";
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import assert from "node:assert/strict";
import {fileURLToPath, pathToFileURL} from "node:url";
import {join} from "node:path";
import {Worker} from "node:worker_threads";
import {once} from "node:events";
import * as react from "react";
import * as reactDOM from "react-dom";
import * as jsxRuntime from "react/jsx-runtime";

process.chdir(fileURLToPath(new URL("../",import.meta.url)));
execFileSync(process.execPath, ["--test", "engine/export.test.mjs"], {stdio:"inherit"});
const { worker } = await import("./pack-plugin.mjs");
const {id,version,logo} = JSON.parse(readFileSync("lens-plugin.json","utf8"));
const bytes = gunzipSync(readFileSync("dist/"+id+"-"+version+".tgz"));
const files = new Map();
for (let i=0; i<bytes.length && bytes[i];) {
  const name = bytes.toString("utf8",i,i+100).split("\0")[0];
  const length = parseInt(bytes.toString("ascii",i+124,i+136),8);
  assert.ok(Number.isSafeInteger(length) && length > 0 && i+512+length <= bytes.length);
  assert.ok(!files.has(name), name);
  const data = bytes.subarray(i+512,i+512+length);
  if (name !== "ui/index.mjs") {
    assert.ok(/^(lens-(plugin|package)\.json|README\.md|THIRD_PARTY\.md|((core|engine)\/)?LICENSE|notices\/[\w.-]+\.txt|assets\/logo\.svg)$/.test(name), name);
    assert.deepEqual(data, readFileSync(name));
  }
  files.set(name, data);
  i += 512+512*Math.ceil(length/512);
}
for (const name of ["lens-plugin.json","lens-package.json",logo,"LICENSE","engine/LICENSE","core/LICENSE","THIRD_PARTY.md","notices/compiler-builtins.txt"])
  assert.ok(files.has(name),name);
const descriptor = JSON.parse(files.get("lens-package.json"));
assert.deepEqual(descriptor,{ format:1, mode:"reviewed-ui", apiMajor:1, entry:"ui/index.mjs" });
const work = mkdtempSync("dist/check-");
try {
  const entry = join(work,"index.mjs");
  writeFileSync(entry, files.get(descriptor.entry));
  const { default: createPlugin } = await import(pathToFileURL(entry));
  const plugin = createPlugin({react, reactDOM, jsxRuntime});
  assert.equal(typeof plugin.activate, "function");
  for (const method of ["start", "health", "stop"]) assert.equal(typeof plugin.lifecycle[method], "function");

  // Exercise the compiled browser worker with a real message port and the
  // bundled engine. No Lens checkout or local Wasm lookup in the worker.
  const workerPath = join(work,"worker.mjs");
  writeFileSync(workerPath, worker);
  const adapter = join(work,"port.mjs");
  writeFileSync(adapter, `
    import { parentPort } from "node:worker_threads";
    globalThis.self = globalThis;
    self.postMessage = (data, transfer) => parentPort.postMessage(data, transfer);
    await import("./worker.mjs");
    parentPort.on("message", data => self.onmessage({data}));
  `);
  const thread = new Worker(pathToFileURL(adapter));
  async function call(data) {
    const reply = once(thread, "message", {signal: AbortSignal.timeout(15000)});
    thread.postMessage(data);
    const [out] = await reply;
    assert.ifError(out.error);
    return out;
  }
  try {
    const {scene} = await call({source:'units("cm")\nseat = box(40, 32, 5)'});
    assert.equal(scene[0].name,"seat");
    assert.equal(scene[0].m.f.length,6);
    const {bytes} = await call({format:"glb",objects:[scene[0].m]});
    assert.equal(Buffer.from(bytes).toString("ascii",0,4),"glTF");
  } finally {
    await thread.terminate();
  }
  console.log("Verified archive, UI factory and worker GLB export", files.size);
} finally {
  rmSync(work,{recursive:true,force:true});
}
