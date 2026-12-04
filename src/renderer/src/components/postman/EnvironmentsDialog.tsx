import { useEffect, useState } from "react";
import type { HttpKeyValue } from "../../../../shared/postman";
import { makeKeyValue } from "../../../../shared/postman";
import { KeyValueEditor } from "./KeyValueEditor";
import type { PostmanEnvironment } from "./postmanStorage";

interface Props {
  open: boolean;
  environments: PostmanEnvironment[];
  activeId: string | null;
  onChange: (environments: PostmanEnvironment[]) => void;
  onActiveChange: (id: string | null) => void;
  onClose: () => void;
}

export function EnvironmentsDialog({
  open,
  environments,
  activeId,
  onChange,
  onActiveChange,
  onClose,
}: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(activeId);

  useEffect(() => {
    if (open) setSelectedId(activeId);
  }, [open, activeId]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const selected =
    environments.find((environment) => environment.id === selectedId) ?? null;

  function patchVariables(variables: HttpKeyValue[]): void {
    if (!selected) return;
    onChange(
      environments.map((environment) =>
        environment.id === selected.id
          ? { ...environment, variables }
          : environment,
      ),
    );
  }

  function addEnvironment(): void {
    const id = `env_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const environment = {
      id,
      name: "New Environment",
      variables: [makeKeyValue("baseUrl", "")],
    };
    onChange([...environments, environment]);
    setSelectedId(id);
  }

  function deleteEnvironment(): void {
    if (!selected) return;
    const next = environments.filter(
      (environment) => environment.id !== selected.id,
    );
    onChange(next);
    if (activeId === selected.id) onActiveChange(null);
    setSelectedId(next[0]?.id ?? null);
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal postman-variables-modal">
        <h2>Environments</h2>
        <p className="muted postman-dialog-hint">
          Environment variables override collection and global variables for
          the active environment.
        </p>
        <div className="postman-variables-scroll">
          <div className="postman-environment-toolbar">
            <select
              className="input"
              value={selectedId ?? ""}
              onChange={(event) => setSelectedId(event.target.value || null)}
            >
              <option value="">Select environment</option>
              {environments.map((environment) => (
                <option key={environment.id} value={environment.id}>
                  {environment.name}
                </option>
              ))}
            </select>
            <button type="button" className="btn" onClick={addEnvironment}>
              New
            </button>
            {selected && (
              <button
                type="button"
                className="btn danger"
                onClick={deleteEnvironment}
              >
                Delete
              </button>
            )}
          </div>
          {selected ? (
            <>
              <label className="field">
                <span>Name</span>
                <input
                  className="input"
                  value={selected.name}
                  onChange={(event) =>
                    onChange(
                      environments.map((environment) =>
                        environment.id === selected.id
                          ? { ...environment, name: event.target.value }
                          : environment,
                      ),
                    )
                  }
                />
              </label>
              <KeyValueEditor
                items={selected.variables}
                onChange={patchVariables}
                keyPlaceholder="Variable"
                valuePlaceholder="Value"
                addLabel="Add variable"
              />
              <label className="checkbox postman-option">
                <input
                  type="checkbox"
                  checked={activeId === selected.id}
                  onChange={(event) =>
                    onActiveChange(event.target.checked ? selected.id : null)
                  }
                />
                Active
              </label>
            </>
          ) : (
            <div className="postman-tab-empty">No environment selected.</div>
          )}
        </div>
        <div className="modal-footer">
          <span className="spacer" />
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
