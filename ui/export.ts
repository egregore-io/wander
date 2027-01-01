import ExportWorker from "./exportWorker?worker&inline";
import type {
  ExportFormat,
  ExportMesh,
  SceneObject,
} from "../engine/encode.mjs";

export async function exportModel(
  objects: ExportMesh[],
  format: ExportFormat,
): Promise<Uint8Array> {
  return runWorker({ objects, format });
}

export function runScript(source: string): Promise<SceneObject[]> {
  return runWorker({ source });
}

async function runWorker<T>(input: unknown): Promise<T> {
  // A job owns its heap. Releasing the worker also releases the Wasm high-water mark.
  const worker = new ExportWorker();
  let timer: number | undefined;
  try {
    return await new Promise<T>((resolve, reject) => {
      timer = window.setTimeout(
        () => reject(new Error("Sculta operation timed out.")),
        60_000,
      );
      worker.onerror = (event) =>
        reject(new Error(event.message || "Sculta operation failed."));
      worker.onmessageerror = () =>
        reject(new Error("Could not read the Sculta operation."));
      worker.onmessage = ({ data }) => {
        if (data.error) reject(new Error(data.error));
        else resolve(data.scene ?? data.bytes);
      };
      worker.postMessage(input);
    });
  } finally {
    window.clearTimeout(timer);
    worker.terminate();
  }
}
