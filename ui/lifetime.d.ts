import type { PluginLifecycle } from "@lens/plugin";
export const lifecycle: PluginLifecycle;
export interface PaneActivity {
  change(project: string, token: object | null): void;
  saved(project: string, token: object | null): void;
  drag(active: boolean): void;
  begin(): () => void;
  close(): void;
}
export function paneActivity(id: string): PaneActivity;
