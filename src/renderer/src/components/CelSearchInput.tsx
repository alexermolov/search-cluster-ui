import { useCallback, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { celCompletions } from "../celCompletions";
import type { CelMessageFields, CelSuggestion } from "../celCompletions";

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  /** Enables the CEL suggestion dropdown (off while in plain-text mode). */
  enabled?: boolean;
  fields: CelMessageFields;
}

interface SuggestionState {
  from: number;
  to: number;
  options: CelSuggestion[];
  index: number;
}

/**
 * Single-line search box with inline CEL autocompletion. Suggestions are
 * derived from the fields of the currently loaded messages and the built-in
 * CEL identifiers/functions. Accept with Tab/Enter, navigate with the arrow
 * keys, dismiss with Esc.
 */
export function CelSearchInput({
  value,
  onChange,
  placeholder,
  disabled,
  enabled = true,
  fields,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [suggestions, setSuggestions] = useState<SuggestionState | null>(null);

  const refresh = useCallback(() => {
    const input = inputRef.current;
    if (!input || !enabled || disabled) {
      setSuggestions(null);
      return;
    }
    const caret = input.selectionStart ?? input.value.length;
    const result = celCompletions(input.value, caret, fields);
    if (!result || result.options.length === 0) {
      setSuggestions(null);
      return;
    }
    setSuggestions({
      from: result.from,
      to: result.to,
      options: result.options,
      index: 0,
    });
  }, [enabled, disabled, fields]);

  const accept = useCallback(
    (suggestion: CelSuggestion) => {
      const input = inputRef.current;
      if (!input || !suggestions) return;
      const insert = suggestion.insertText ?? suggestion.label;
      const next =
        input.value.slice(0, suggestions.from) +
        insert +
        input.value.slice(suggestions.to);
      const caret =
        suggestions.from + insert.length + (suggestion.caretOffset ?? 0);
      setSuggestions(null);
      onChange(next);
      requestAnimationFrame(() => {
        input.focus();
        input.setSelectionRange(caret, caret);
      });
    },
    [onChange, suggestions],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (!suggestions || suggestions.options.length === 0) return;
      switch (event.key) {
        case "ArrowDown":
          event.preventDefault();
          setSuggestions((current) =>
            current
              ? {
                  ...current,
                  index: (current.index + 1) % current.options.length,
                }
              : current,
          );
          break;
        case "ArrowUp":
          event.preventDefault();
          setSuggestions((current) =>
            current
              ? {
                  ...current,
                  index:
                    (current.index - 1 + current.options.length) %
                    current.options.length,
                }
              : current,
          );
          break;
        case "Tab":
        case "Enter": {
          const active = suggestions.options[suggestions.index];
          if (active) {
            event.preventDefault();
            accept(active);
          }
          break;
        }
        case "Escape":
          event.preventDefault();
          setSuggestions(null);
          break;
        default:
          break;
      }
    },
    [suggestions, accept],
  );

  const open = suggestions !== null && suggestions.options.length > 0;

  return (
    <div className="cel-search">
      <input
        ref={inputRef}
        className="input kafka-search-input"
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        spellCheck={false}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls="cel-search-suggestions"
        onChange={(event) => {
          onChange(event.target.value);
          refresh();
        }}
        onKeyDown={handleKeyDown}
        onKeyUp={(event) => {
          if (
            event.key === "ArrowUp" ||
            event.key === "ArrowDown" ||
            event.key === "Enter" ||
            event.key === "Tab" ||
            event.key === "Escape"
          ) {
            return;
          }
          refresh();
        }}
        onClick={refresh}
        onBlur={() => setSuggestions(null)}
      />
      {open && suggestions && (
        <div className="cel-suggestions" id="cel-search-suggestions" role="listbox">
          {suggestions.options.map((option, index) => (
            <button
              key={`${option.kind}-${option.label}-${index}`}
              type="button"
              className={`cel-suggestion${index === suggestions.index ? " active" : ""}`}
              role="option"
              aria-selected={index === suggestions.index}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => accept(option)}
            >
              <span className="cel-suggestion-label">{option.label}</span>
              {option.detail && (
                <span className="cel-suggestion-detail">{option.detail}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
