export type ExportMesh = { v: number[][]; f: number[][] };
export type ExportFormat = "glb" | "stl";

export function encodeScene(
  wasm: ArrayBuffer,
  objects: ExportMesh[],
  format: ExportFormat,
): Promise<Uint8Array>;
export type SceneObject = { name: string; level: number; m: ExportMesh };
export function evaluateModel(
  wasm: ArrayBuffer,
  source: string,
): Promise<SceneObject[]>;
export function sceneSource(objects: ExportMesh[]): string;
