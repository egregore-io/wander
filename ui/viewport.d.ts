export interface Viewport {
  serialize(): string;
  switchProject(project: string): void;
  load(text: string, project: string): void;
  dispose(): void;
}
export function mount(root: ShadowRoot, core: WebAssembly.Exports): Viewport;
