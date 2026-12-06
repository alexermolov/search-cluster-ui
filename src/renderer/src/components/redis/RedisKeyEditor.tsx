import { useEffect, useState } from "react";
import type { RedisKeySaveInput, RedisKeyType } from "../../../../shared/types";
import { errorMessage } from "../../api";

export interface KeyEditorState {
  key: string;
  type: Exclude<RedisKeyType, "stream" | "other">;
  value: string;
  ttlMs: number;
}

interface KeyEditorProps {
  initial: KeyEditorState;
  onClose: () => void;
  onSave: (input: RedisKeySaveInput) => Promise<void>;
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((item) => typeof item === "string")
  );
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

function isSortedSet(
  value: unknown,
): value is Array<{ member: string; score: number }> {
  return (
    Array.isArray(value) &&
    value.every(
      (item): item is { member: string; score: number } =>
        typeof item === "object" &&
        item !== null &&
        typeof item.member === "string" &&
        typeof item.score === "number",
    )
  );
}

function parseKeyInput(draft: KeyEditorState): RedisKeySaveInput {
  const value: unknown = JSON.parse(draft.value);
  switch (draft.type) {
    case "string":
      if (typeof value !== "string")
        throw new Error("String values must be JSON strings");
      return { key: draft.key, type: draft.type, value, ttlMs: draft.ttlMs };
    case "hash":
      if (!isStringRecord(value))
        throw new Error(
          "Hash values must be a JSON object of string field/value pairs",
        );
      return { key: draft.key, type: draft.type, value, ttlMs: draft.ttlMs };
    case "list":
    case "set":
      if (!isStringArray(value))
        throw new Error(`${draft.type} values must be a JSON array of strings`);
      return { key: draft.key, type: draft.type, value, ttlMs: draft.ttlMs };
    case "zset":
      if (!isSortedSet(value))
        throw new Error(
          "Sorted set values must be a JSON array of {member, score} objects",
        );
      return { key: draft.key, type: draft.type, value, ttlMs: draft.ttlMs };
  }
}

export function RedisKeyEditor({ initial, onClose, onSave }: KeyEditorProps) {
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function submit(): Promise<void> {
    setSaving(true);
    setError(null);
    try {
      await onSave(parseKeyInput(draft));
      onClose();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal redis-key-modal">
        <h2>
          {initial.key ? `Edit key · ${initial.key}` : "Create Redis key"}
        </h2>
        <div className="field-row">
          <label className="field">
            <span>Key</span>
            <input
              className="input mono"
              autoFocus
              value={draft.key}
              onChange={(event) =>
                setDraft({ ...draft, key: event.target.value })
              }
              disabled={Boolean(initial.key)}
            />
          </label>
          <label className="field">
            <span>Type</span>
            <select
              className="input"
              value={draft.type}
              disabled={Boolean(initial.key)}
              onChange={(event) => {
                const type = event.target.value;
                if (
                  type !== "string" &&
                  type !== "hash" &&
                  type !== "list" &&
                  type !== "set" &&
                  type !== "zset"
                )
                  return;
                const value =
                  type === "string" ? '""' : type === "hash" ? "{}" : "[]";
                setDraft({ ...draft, type, value });
              }}
            >
              <option value="string">String</option>
              <option value="hash">Hash</option>
              <option value="list">List</option>
              <option value="set">Set</option>
              <option value="zset">Sorted set</option>
            </select>
          </label>
          <label className="field redis-ttl-field">
            <span>TTL, ms (-1 = no expiry)</span>
            <input
              className="input"
              type="number"
              min={-1}
              step={1000}
              value={draft.ttlMs}
              onChange={(event) =>
                setDraft({ ...draft, ttlMs: Number(event.target.value) })
              }
            />
          </label>
        </div>
        <label className="field">
          <span>Value (JSON)</span>
          <textarea
            className="input redis-value-editor"
            value={draft.value}
            onChange={(event) =>
              setDraft({ ...draft, value: event.target.value })
            }
            spellCheck={false}
          />
        </label>
        <div className="muted redis-editor-hint">
          Use a string for String, an object for Hash, an array of strings for
          List/Set, or an array of {"{ member, score }"} for Sorted set.
        </div>
        {error && <div className="banner banner-error">{error}</div>}
        <div className="modal-footer">
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={() => void submit()}
            disabled={saving}
          >
            {saving ? "Saving…" : "Save key"}
          </button>
        </div>
      </div>
    </div>
  );
}
