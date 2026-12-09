import type {
  HttpKeyValue,
  PostmanVariableScope,
} from "../../../../shared/postman";
import { makeKeyValue } from "../../../../shared/postman";
import { VariableInput } from "./VariableInput";

interface Props {
  items: HttpKeyValue[];
  onChange: (items: HttpKeyValue[]) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  addLabel?: string;
  variables?: PostmanVariableScope;
  onEditVariable?: (name: string) => void;
}

/** Checkbox + key + value table used by params, headers and form bodies. */
export function KeyValueEditor({
  items,
  onChange,
  keyPlaceholder = "Key",
  valuePlaceholder = "Value",
  addLabel = "Add",
  variables,
  onEditVariable,
}: Props) {
  function update(id: string, patch: Partial<HttpKeyValue>): void {
    onChange(items.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function remove(id: string): void {
    onChange(items.filter((item) => item.id !== id));
  }

  function add(): void {
    onChange([...items, makeKeyValue()]);
  }

  return (
    <div className="postman-kv-editor">
      <div className="postman-kv-head">
        <span aria-hidden="true" />
        <span>Key</span>
        <span>Value</span>
        <span aria-hidden="true" />
      </div>
      {items.length === 0 && (
        <div className="postman-kv-empty">No entries yet</div>
      )}
      {items.map((item) => (
        <div
          className={`postman-kv-row${item.enabled ? "" : " postman-kv-disabled"}`}
          key={item.id}
        >
          <input
            type="checkbox"
            checked={item.enabled}
            title="Enable entry"
            onChange={(event) => update(item.id, { enabled: event.target.checked })}
          />
          {variables ? (
            <VariableInput
              className="input mono"
              value={item.key}
              variables={variables}
              placeholder={keyPlaceholder}
              onChange={(key) => update(item.id, { key })}
              onEditVariable={onEditVariable}
            />
          ) : (
            <input
              className="input mono"
              value={item.key}
              placeholder={keyPlaceholder}
              onChange={(event) => update(item.id, { key: event.target.value })}
            />
          )}
          {variables ? (
            <VariableInput
              className="input mono"
              value={item.value}
              variables={variables}
              placeholder={valuePlaceholder}
              onChange={(value) => update(item.id, { value })}
              onEditVariable={onEditVariable}
            />
          ) : (
            <input
              className="input mono"
              value={item.value}
              placeholder={valuePlaceholder}
              onChange={(event) => update(item.id, { value: event.target.value })}
            />
          )}
          <button
            type="button"
            className="icon-btn postman-kv-remove"
            title="Remove"
            onClick={() => remove(item.id)}
          >
            ✕
          </button>
        </div>
      ))}
      <button type="button" className="btn btn-sm postman-kv-add" onClick={add}>
        + {addLabel}
      </button>
    </div>
  );
}
