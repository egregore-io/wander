import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../core/", import.meta.url));
const work = mkdtempSync(join(tmpdir(), "mesh-"));
const run = (cmd,...args) => execFileSync(cmd,args,{cwd,stdio:"inherit"});
const tests = join(work, process.platform==="win32"?"tests.exe":"tests");
try {
  run("rustc","--edition=2021","--test","lib.rs","-o",tests);
  run(tests);
  run("rustc","--edition=2021","--crate-type=cdylib","--target","wasm32-unknown-unknown",
    "-C","opt-level=3","-C","strip=symbols","-C","panic=abort","lib.rs","-o","edit.wasm");
} finally {
  rmSync(work,{recursive:true,force:true});
}
