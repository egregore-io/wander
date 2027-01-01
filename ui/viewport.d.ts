export interface Viewport {
  serialize(): string;
  begin(): () => void;
  saved(project: string, text: string): void;
  switchProject(project: string): void;
  load(text: string, project: string): void;
  dispose(): void;
}
export function mount(root: ShadowRoot, core: WebAssembly.Exports, activity: import("./lifetime").PaneActivity): Viewport;
