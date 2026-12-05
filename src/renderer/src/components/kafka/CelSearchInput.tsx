import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { celCompletions } from "../../celCompletions";
import {
  CEL_SUGGESTION_ICONS,
  CEL_SUGGESTION_KIND_LABELS,
} from "../../celCompletions";
import type { CelMessageFields, CelSuggestion } from "../../celCompletions";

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
  const listRef = useRef<HTMLDivElement>(null);
  const suggestionId = useId();
  const [suggestions, setSuggestions] = useState<SuggestionState | null>(null);

  // Keep the highlighted suggestion visible while moving with the arrow keys.
  useEffect(() => {
    if (!suggestions) return;
    const list = listRef.current;
    if (!list) return;
    const active = list.querySelector<HTMLElement>(
      `[data-index="${suggestions.index}"]`,
    );
    if (!active) return;
    const listRect = list.getBoundingClientRect();
    const itemRect = active.getBoundingClientRect();
    if (itemRect.top < listRect.top) {
      list.scrollTop -= listRect.top - itemRect.top;
    } else if (itemRect.bottom > listRect.bottom) {
      list.scrollTop += itemRect.bottom - listRect.bottom;
    }
  }, [suggestions]);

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
      const keepExistingCall =
        suggestion.insertText?.endsWith("()") === true &&
        /^\s*\(/.test(input.value.slice(suggestions.to));
      const insert = keepExistingCall
        ? suggestion.label
        : (suggestion.insertText ?? suggestion.label);
      const next =
        input.value.slice(0, suggestions.from) +
        insert +
        input.value.slice(suggestions.to);
      const caret =
        suggestions.from +
        insert.length +
        (keepExistingCall ? 0 : (suggestion.caretOffset ?? 0));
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
        aria-controls={`${suggestionId}-list`}
        aria-activedescendant={
          open ? `${suggestionId}-option-${suggestions.index}` : undefined
        }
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
        onFocus={refresh}
        onBlur={() => setSuggestions(null)}
      />
      {open && suggestions && (
        <div
          className="cel-suggestions"
          id={`${suggestionId}-list`}
          role="listbox"
          ref={listRef}
        >
          {suggestions.options.map((option, index) => (
            <button
              key={`${option.kind}-${option.label}-${index}`}
              type="button"
              id={`${suggestionId}-option-${index}`}
              data-index={index}
              className={`cel-suggestion${index === suggestions.index ? " active" : ""}`}
              role="option"
              aria-selected={index === suggestions.index}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => accept(option)}
            >
              <span className="cel-suggestion-label">{option.label}</span>
              <span className="cel-suggestion-meta">
                {option.detail && (
                  <span className="cel-suggestion-detail">
                    {option.detail}
                  </span>
                )}
                <span
                  className={`cel-suggestion-kind cel-suggestion-kind--${option.kind}`}
                  title={CEL_SUGGESTION_KIND_LABELS[option.kind]}
                  aria-hidden="true"
                >
                  {CEL_SUGGESTION_ICONS[option.kind]}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
