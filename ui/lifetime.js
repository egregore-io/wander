// Each package factory owns its revision. A stopped revision cannot notify its successor.
let host;
export const lifecycle = {
  start(context) {
    host = context;
    context.onDispose(() => {
      if (host === context) host = undefined;
    });
  },
  health(signal) {
    signal.throwIfAborted();
    if (!host || typeof Worker !== "function" || typeof WebAssembly !== "object")
      return { ready: false, reason: "Wander needs browser workers and WebAssembly." };
    return { ready: true };
  },
  stop() {
    host = undefined;
  },
};

export function paneActivity(id) {
  const owner = host;
  const dirty = new Set();
  const saved = new Map();
  let operations = 0, dragging = false, closed = false;
  function report() {
    if (!closed && owner && owner === host)
      owner.reportActivity(id, { busy: operations > 0 || dragging, unsaved: dirty.size > 0 });
  }
  return {
    change(project, token) {
      if (token === (saved.get(project) ?? null)) dirty.delete(project);
      else dirty.add(project);
      report();
    },
    saved(project, token) {
      saved.set(project, token);
      dirty.delete(project);
      report();
    },
    drag(active) {
      dragging = active;
      report();
    },
    begin() {
      operations++;
      report();
      let done = false;
      return () => {
        if (done) return;
        done = true;
        operations--;
        report();
      };
    },
    close() {
      if (!closed && owner && owner === host) owner.reportActivity(id, null);
      closed = true;
    },
  };
}
