import wasmUrl from "../engine/wasm/sculta.wasm?url&inline";
import {
  evaluateModel,
  encodeScene,
  type ExportFormat,
  type ExportMesh,
} from "../engine/encode.mjs";

self.onmessage = async ({
  data,
}: MessageEvent<{
  objects: ExportMesh[];
  format: ExportFormat;
  source?: string;
}>) => {
  try {
    if (!wasmUrl.startsWith("data:"))
      throw new Error("The bundled 3D engine is missing.");
    const wasm = await (await fetch(wasmUrl)).arrayBuffer();
    if (data.source !== undefined) {
      self.postMessage({ scene: await evaluateModel(wasm, data.source) });
      return;
    }
    const bytes = await encodeScene(wasm, data.objects, data.format);
    self.postMessage({ bytes }, { transfer: [bytes.buffer] });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
