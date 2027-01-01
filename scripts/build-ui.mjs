import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const shared = new Map([
  ["react", "react"],
  ["react/jsx-runtime", "jsxRuntime"],
  ["react-dom", "reactDOM"],
  ["@lens/plugin", "plugin"],
]);

function assets(worker) {
  return {
    name: "browser-assets",
    setup(builder) {
      builder.onResolve({ filter: /\?(raw|url&inline)$/ }, ({path, resolveDir}) => ({
        path: resolve(resolveDir, path.split("?")[0]), namespace: "asset",
      }));
      builder.onLoad({filter: /.*/, namespace: "asset"}, async ({path}) => ({
        contents: await readFile(path),
        loader: path.endsWith(".wasm") ? "dataurl" : "text",
      }));
      if (!worker) return;
      builder.onResolve({filter: /\?worker&inline$/}, () => ({
        path: "export", namespace: "worker",
      }));
      builder.onLoad({filter: /.*/, namespace: "worker"}, () => ({
        contents: `
          export default function ExportWorker() {
            const url = URL.createObjectURL(new Blob([${JSON.stringify(worker)}], {type:"text/javascript"}));
            try { return new Worker(url, {type:"module"}); }
            finally { URL.revokeObjectURL(url); }
          }
        `,
      }));
      builder.onResolve({filter: /^(react|react-dom|react\/jsx-runtime|@lens\/plugin)$/},
        ({path}) => ({path, namespace:"host"}));
      builder.onLoad({filter: /.*/, namespace:"host"}, ({path}) => ({
        contents: "module.exports = shared." + shared.get(path),
      }));
    },
  };
}

async function bundle(entry, options) {
  const result = await build({
    absWorkingDir: root, entryPoints: [entry], bundle: true, write: false,
    platform: "browser", target: "es2022", metafile: true, minify: true,
    ...options,
  });
  const outputs = Object.values(result.metafile.outputs);
  if (outputs.length !== 1 || outputs[0].imports.length ||
      Object.keys(result.metafile.inputs).some(p => p.includes("node_modules/")))
    throw Error("The UI and worker must each be self-contained and use host libraries.");
  return result.outputFiles[0].text;
}

export async function buildUI() {
  const worker = await bundle("ui/exportWorker.ts", {
    format: "esm", plugins: [assets()],
  });
  const module = await bundle("ui/index.tsx", {
    format: "iife", globalName: "entry", jsx: "automatic", plugins: [assets(worker)],
    // The adapter always receives the pinned engine bytes in this package.
    define: { "import.meta.url": JSON.stringify("about:blank") },
    banner: { js: "export default function createPlugin(shared) {" },
    footer: { js: "return entry.default;\n}" },
  });
  return { module, worker };
}
