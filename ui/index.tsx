import { lifecycle, paneActivity } from "./lifetime";
import type { ManagedPlugin, SurfaceRenderProps } from "@lens/plugin";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ProjectFiles } from "./project";
import { mount, type Viewport } from "./viewport";
import template from "./pane.html?raw";
import style from "./pane.css?raw";
import wasmUrl from "../core/edit.wasm?url&inline";

function ModelPane({ surfaceInstanceId, contextScopeBinding, params }: SurfaceRenderProps) {
  const ref =
    contextScopeBinding?.mode === "fixed"
      ? contextScopeBinding.target
      : contextScopeBinding?.scope;
  const project =
    (ref?.kind === "lens.project"
      ? ref.id
      : typeof params?.projectId === "string"
        ? params.projectId
        : "") || "local";
  const host = useRef<HTMLDivElement>(null);
  const [pane, setPane] = useState<{ target: Element; view: Viewport }>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    const el = host.current!;
    const root = el.shadowRoot ?? el.attachShadow({ mode: "open" });
    let view: Viewport | undefined;
    let closed = false;
    const activity = paneActivity(surfaceInstanceId ?? crypto.randomUUID());
    const ready = activity.begin();
    async function open() {
      const bytes = await (await fetch(wasmUrl)).arrayBuffer();
      const { instance } = await WebAssembly.instantiate(bytes);
      if (closed) return;
      root.innerHTML = "<style>" + style + "</style>" + template;
      view = mount(root, instance.exports, activity);
      setPane({ target: root.querySelector("#projects")!, view });
    }
    open().catch((e) => {
      if (!closed) setError(String(e));
    }).finally(ready);
    return () => {
      activity.close();
      closed = true;
      view?.dispose();
      root.replaceChildren();
    };
  }, []);
  useLayoutEffect(() => {
    pane?.view.switchProject(project);
  }, [pane, project]);
  if (error) return <div role="alert">Could not open Wander. {error}</div>;
  return (
    <div ref={host} style={{ height: "100%", width: "100%", minHeight: 0 }}>
      {pane &&
        createPortal(
          <ProjectFiles
            key={project}
            project={project}
            serialize={pane.view.serialize}
            begin={pane.view.begin}
            saved={pane.view.saved}
            load={(text) => pane.view.load(text, project)}
          />,
          pane.target,
        )}
    </div>
  );
}
const plugin: ManagedPlugin = {
  lifecycle,
  activate(ctx) {
    ctx.panePicker?.bind("model", {
      read: () => ({ rows: [] }),
      subscribe: () => () => {},
      window: ({ projectId }) => ({
        surfaceId: "model",
        title: "Wander",
        params: { projectId: projectId ?? "" },
      }),
    });
    ctx.surfaces.bind("model", ModelPane);
  },
};
export default plugin;
