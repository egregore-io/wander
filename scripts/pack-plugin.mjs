#!/usr/bin/env node
/**
 * Build a deterministic, pure-Node `.tgz` plugin archive and `.sha256` file in `dist/`.
 * Works identically on Windows and Linux with zero external archive tools.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, "lens-plugin.json"), "utf8"));
const pluginId = manifest.id;
const version = manifest.version;

const INCLUDE_FILES = ["lens-plugin.json", "LICENSE", "README.md","THIRD_PARTY.md"];
const INCLUDE_DIRS = ["assets", "engine", "core", "notices", "ui"];
const BLOCK = 512;

function writeOctal(buf, offset, length, value) {
  buf.write(value.toString(8).padStart(length - 1, "0") + "\0", offset, length, "ascii");
}

function makeTarHeader(relPosixPath, size, mode = 0o644) {
  const header = Buffer.alloc(BLOCK, 0);
  let name = relPosixPath;
  let prefix = "";
  if (Buffer.byteLength(name, "utf8") > 100) {
    const idx = name.lastIndexOf("/");
    prefix = name.slice(0, idx);
    name = name.slice(idx + 1);
  }
  header.write(name, 0, 100, "utf8");
  writeOctal(header, 100, 8, mode);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, 0);
  header.fill(0x20, 148, 156);
  header[156] = "0".charCodeAt(0);
  header.write("ustar\0", 257, 6, "utf8");
  header.write("00", 263, 2, "utf8");
  if (prefix) header.write(prefix, 345, 155, "utf8");
  let sum = 0;
  for (let i = 0; i < BLOCK; i += 1) sum += header[i];
  writeOctal(header, 148, 7, sum);
  header[155] = 0x20;
  return header;
}

const entries = [];

function addFile(relPosix) {
  const full = path.join(repoRoot, ...relPosix.split("/"));
  entries.push({ path: relPosix, data: fs.readFileSync(full) });
}

function walkDir(relDir) {
  const fullDir = path.join(repoRoot, ...relDir.split("/"));
  for (const item of fs.readdirSync(fullDir, { withFileTypes: true })) {
    if (item.name === "__pycache__" || item.name.endsWith(".pyc") || item.name.endsWith(".pyo")) {
      continue;
    }
    const rel = `${relDir}/${item.name}`;
    if (item.isDirectory()) {
      walkDir(rel);
      continue;
    }
    if (item.name.endsWith(".test.mjs")) {
      continue;
    }
    addFile(rel);
  }
}

for (const file of INCLUDE_FILES) {
  if (fs.existsSync(path.join(repoRoot, file))) addFile(file);
}
for (const dir of INCLUDE_DIRS) {
  if (fs.existsSync(path.join(repoRoot, dir))) walkDir(dir);
}

entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

const chunks = [];
for (const entry of entries) {
  chunks.push(makeTarHeader(entry.path, entry.data.length, 0o644));
  chunks.push(entry.data);
  const rem = entry.data.length % BLOCK;
  if (rem !== 0) chunks.push(Buffer.alloc(BLOCK - rem, 0));
}
chunks.push(Buffer.alloc(BLOCK * 2, 0));

const gz = zlib.gzipSync(Buffer.concat(chunks), { level: 9, mtime: 0 });
const sha = crypto.createHash("sha256").update(gz).digest("hex");

const outIdx = process.argv.indexOf("--out-dir");
const outDir = outIdx !== -1 && process.argv[outIdx + 1]
  ? path.resolve(process.argv[outIdx + 1])
  : path.join(repoRoot, "dist");

fs.mkdirSync(outDir, { recursive: true });
const archiveName = `${pluginId}-${version}.tgz`;
const archivePath = path.join(outDir, archiveName);
fs.writeFileSync(archivePath, gz);
fs.writeFileSync(`${archivePath}.sha256`, `${sha}  ${archiveName}\n`, "utf8");

console.log(`Packed ${entries.length} files -> ${archivePath}`);
console.log(`SHA-256: ${sha}`);
