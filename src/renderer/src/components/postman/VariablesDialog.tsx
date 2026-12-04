import { useEffect } from "react";
import type {
  HttpKeyValue,
  PostmanCollection,
} from "../../../../shared/postman";
import { DYNAMIC_VARIABLES } from "../../../../shared/postman";
import { KeyValueEditor } from "./KeyValueEditor";

interface Props {
  open: boolean;
  globals: HttpKeyValue[];
  collection: PostmanCollection | null;
  onGlobalsChange: (items: HttpKeyValue[]) => void;
  onCollectionChange: (items: HttpKeyValue[]) => void;
  onClose: () => void;
}

const DYNAMIC_EXAMPLES = DYNAMIC_VARIABLES.slice(0, 8)
  .map((name) => `{{${name}}}`)
  .join(", ");

/**
 * Editor for the two variable scopes supported by the request resolver:
 * application-wide globals and the active collection's own variables.
 */
export function VariablesDialog({
  open,
  globals,
  collection,
  onGlobalsChange,
  onCollectionChange,
  onClose,
}: Props) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal postman-variables-modal">
        <h2>Variables</h2>
        <p className="muted postman-dialog-hint">
          Use <code>{"{{name}}"}</code> in the URL, params, headers, body and
          auth. Collection variables take precedence over global ones. Dynamic
          variables such as {DYNAMIC_EXAMPLES} are generated on every send.
        </p>

        <div className="postman-variables-scroll">
          <section className="postman-variables-section">
            <h3>Global variables</h3>
            <p className="muted postman-variables-hint">
              Shared by every collection in the app.
            </p>
            <KeyValueEditor
              items={globals}
              onChange={onGlobalsChange}
              keyPlaceholder="Name"
              valuePlaceholder="Value"
              addLabel="Add global variable"
            />
          </section>

          {collection !== null && (
            <section className="postman-variables-section">
              <h3>Collection variables · {collection.name}</h3>
              <p className="muted postman-variables-hint">
                Available to requests in this collection and override globals
                with the same name.
              </p>
              <KeyValueEditor
                items={collection.variables}
                onChange={onCollectionChange}
                keyPlaceholder="Name"
                valuePlaceholder="Value"
                addLabel="Add collection variable"
              />
            </section>
          )}

          {collection === null && (
            <p className="muted postman-variables-hint">
              Select a collection to edit its collection variables.
            </p>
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
