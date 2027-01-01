import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
process.chdir(fileURLToPath(new URL("../",import.meta.url)));
execFileSync(process.execPath,["--test","engine/export.test.mjs"],{stdio:"inherit"});
await import("./pack-plugin.mjs");
const {id,version}=JSON.parse(readFileSync("lens-plugin.json","utf8"));
const bytes=gunzipSync(readFileSync("dist/"+id+"-"+version+".tgz"));
const files=new Set();
for(let i=0;i<bytes.length&&bytes[i];){
  const name=bytes.toString("utf8",i,i+100).split("\0")[0];
  const length=parseInt(bytes.toString("ascii",i+124,i+136),8);
  assert.ok(Number.isFinite(length));
  assert.ok(bytes.subarray(i+512,i+512+length).equals(readFileSync(name)));
  files.add(name);
  i+=512+512*Math.ceil(length/512);
}
for(const required of ["core/edit.wasm","engine/wasm/sculta.wasm","ui/index.tsx","lens-plugin.json","LICENSE","engine/LICENSE","core/LICENSE","THIRD_PARTY.md","notices/compiler-builtins.txt"])assert.ok(files.has(required),required);
console.log("Verified archived files",files.size);
