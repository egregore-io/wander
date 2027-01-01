import { useEffect, useRef, useState, type CSSProperties } from "react";

// Local to this Lens profile. Compound keys keep names independent across projects.
async function models<T>(
  mode: IDBTransactionMode,
  request: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    // Keep the original database name so existing projects survive the plugin rename.
    const open = indexedDB.open("lens.model");
    open.onupgradeneeded = () => open.result.createObjectStore("models");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction("models", mode);
      const result = request(transaction.objectStore("models"));
      transaction.oncomplete = () => resolve(result.result);
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("Model storage unavailable"));
    });
  } finally {
    db.close();
  }
}

const control: CSSProperties = {
  color: "var(--lens-text-primary)",
  background: "var(--lens-bg-secondary)",
  border: "1px solid var(--lens-border-default)",
  borderRadius: 5,
  padding: "4px 9px",
  font: "inherit",
  minWidth: 0,
};

export function ProjectFiles({
  project,
  serialize,
  begin,
  saved,
  load,
}: {
  project: string;
  serialize: () => string;
  begin: () => () => void;
  saved: (project: string, text: string) => void;
  load: (text: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [action, setAction] = useState<"Open" | "Save" | null>(null);
  const [name, setName] = useState("Untitled");
  const [names, setNames] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!action) return;
    let active = true;
    dialog.current?.showModal();
    setError("");
    setNames(null);
    const range = IDBKeyRange.bound([project], [project, []], false, true);
    void models("readonly", (store) => store.getAllKeys(range))
      .then((keys) => {
        if (!active) return;
        const values = keys.map((key) => String((key as IDBValidKey[])[1]));
        setNames(values);
        if (action === "Open")
          setName((old) => (values.includes(old) ? old : (values[0] ?? "")));
      })
      .catch(() => {
        if (active) setError("Could not read saved models.");
      });
    return () => {
      active = false;
    };
  }, [action, project]);

  const title = name.trim();
  const replace = action === "Save" && names?.includes(title);
  async function apply() {
    if (!project || !title || !names || busy) return;
    const end = begin();
    setBusy(true);
    setError("");
    try {
      const key = [project, title];
      if (action === "Save") {
        const text = serialize();
        await models("readwrite", (store) =>
          replace ? store.put(text, key) : store.add(text, key),
        );
        saved(project, text);
      } else {
        const text = await models("readonly", (store) => store.get(key));
        if (typeof text !== "string") throw new Error("Model unavailable.");
        load(text);
      }
      dialog.current?.close();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Model operation failed.",
      );
    } finally {
      end();
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" style={control} onClick={() => setAction("Open")}>
        Open
      </button>
      <button type="button" style={control} onClick={() => setAction("Save")}>
        Save
      </button>
      <dialog
        ref={dialog}
        aria-label={action + " model"}
        onClose={() => {
          setAction(null);
        }}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        style={{
          ...control,
          background: "var(--lens-bg-primary)",
          padding: 18,
          width: 320,
        }}
      >
        <form
          style={{ display: "grid", gap: 10 }}
          onSubmit={(event) => {
            event.preventDefault();
            void apply();
          }}
        >
          <strong>
            {action} model ·{" "}
            {project === "local" ? "This device" : "Current project"}
          </strong>
          {action === "Open" ? (
            <select
              aria-label="Saved model"
              style={control}
              disabled={busy}
              value={name}
              onChange={(event) => setName(event.target.value)}
            >
              {names?.length === 0 && (
                <option value="">No models in this project</option>
              )}
              {names?.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          ) : (
            <input
              aria-label="Model name"
              style={control}
              disabled={busy}
              value={name}
              maxLength={120}
              onChange={(event) => setName(event.target.value)}
            />
          )}
          {error && <span role="alert">{error}</span>}
          <div style={{ display: "flex", gap: 6, justifyContent: "end" }}>
            <button
              type="button"
              style={control}
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </button>
            <button
              style={control}
              disabled={busy || !project || !title || !names}
            >
              {replace ? "Replace saved model" : action}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
