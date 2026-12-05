import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import {
  compileCel,
  KAFKA_CEL_FIELDS,
  kafkaMessageCelContext,
} from "../../../../shared/cel";
import type { KafkaMessage } from "../../../../shared/types";
import { celCompletions, getCelFieldExamples } from "../../celCompletions";
import {
  CEL_SUGGESTION_ICONS,
  CEL_SUGGESTION_KIND_LABELS,
} from "../../celCompletions";
import type { CelMessageFields, CelSuggestion } from "../../celCompletions";
import { KafkaCelHelpDialog } from "./KafkaCelHelpDialog";

interface Props {
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
  fields: CelMessageFields;
  messages: readonly KafkaMessage[];
}

interface SuggestionState {
  from: number;
  to: number;
  options: CelSuggestion[];
  index: number;
}

/**
 * Modal CEL expression editor with autocompletion and field examples
 * derived from the loaded Kafka messages.
 */
export function CelEditorModal({
  value,
  onChange,
  onClose,
  fields,
  messages,
}: Props) {
  const [draft, setDraft] = useState(value);
  const [helpOpen, setHelpOpen] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [suggestions, setSuggestions] = useState<SuggestionState | null>(null);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    textareaRef.current?.focus();
    return () => previousFocusRef.current?.focus();
  }, []);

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

  const validation = useMemo(() => {
    if (!draft.trim()) return { error: null, matchingMessages: messages.length };
    try {
      const predicate = compileCel(draft.trim(), {
        allowedIdentifiers: KAFKA_CEL_FIELDS,
      });
      return {
        error: null,
        matchingMessages: messages.filter((message) =>
          predicate(kafkaMessageCelContext(message)),
        ).length,
      };
    } catch (reason) {
      return {
        error: reason instanceof Error ? reason.message : String(reason),
        matchingMessages: null,
      };
    }
  }, [draft, messages]);

  const apply = useCallback(() => {
    if (validation.error) return;
    onChange(draftRef.current);
    onClose();
  }, [onChange, onClose, validation.error]);

  const refresh = useCallback(() => {
    const el = textareaRef.current;
    if (!el) {
      setSuggestions(null);
      return;
    }
    const caret = el.selectionStart ?? el.value.length;
    const result = celCompletions(el.value, caret, fields);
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
  }, [fields]);

  const accept = useCallback(
    (suggestion: CelSuggestion) => {
      const el = textareaRef.current;
      if (!el || !suggestions) return;
      const keepExistingCall =
        suggestion.insertText?.endsWith("()") === true &&
        /^\s*\(/.test(el.value.slice(suggestions.to));
      const insert = keepExistingCall
        ? suggestion.label
        : (suggestion.insertText ?? suggestion.label);
      const next =
        el.value.slice(0, suggestions.from) +
        insert +
        el.value.slice(suggestions.to);
      const caret =
        suggestions.from +
        insert.length +
        (keepExistingCall ? 0 : (suggestion.caretOffset ?? 0));
      setDraft(next);
      setSuggestions(null);
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(caret, caret);
      });
    },
    [suggestions],
  );

  const insertExample = useCallback((text: string) => {
    const el = textareaRef.current;
    if (!el) return;
    const currentValue = el.value;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const before = currentValue.slice(0, start);
    const after = currentValue.slice(end);
    let insert = text;
    if (
      before.length > 0 &&
      !/\s$/.test(before) &&
      !/[\(\[]$/.test(before)
    ) {
      insert = " " + text;
    }
    if (
      after.length > 0 &&
      !/^\s/.test(after) &&
      !/^[\)\]]/.test(after)
    ) {
      insert = insert + " ";
    }
    const next = before + insert + after;
    setDraft(next);
    setSuggestions(null);
    const caret = start + insert.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  }, []);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        apply();
        return;
      }

      if (!suggestions || suggestions.options.length === 0) {
        return;
      }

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
    [suggestions, accept, apply],
  );

  const handleModalKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (suggestions) {
          setSuggestions(null);
        } else {
          onClose();
        }
        return;
      }
      if (event.key !== "Tab" || helpOpen) return;

      const focusable = modalRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    },
    [helpOpen, onClose, suggestions],
  );

  const open = suggestions !== null && suggestions.options.length > 0;
  const examples = getCelFieldExamples(fields);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="modal cel-editor-modal"
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cel-editor-title"
        onKeyDown={handleModalKeyDown}
      >
        <div className="cel-editor-header">
          <h2 id="cel-editor-title">CEL filter</h2>
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => setHelpOpen(true)}
            aria-label="Open CEL filter syntax help"
            title="CEL filter syntax"
          >
            ?
          </button>
        </div>

        <div className="field">
          <span>Expression</span>
          <div className="cel-editor-wrapper">
            <textarea
              ref={textareaRef}
              className="input cel-editor-textarea"
              value={draft}
              spellCheck={false}
              autoComplete="off"
              aria-label="CEL filter expression"
              role="combobox"
              aria-autocomplete="list"
              aria-haspopup="listbox"
              aria-expanded={open}
              aria-controls="cel-editor-suggestions"
              aria-activedescendant={
                open ? `cel-editor-suggestion-${suggestions.index}` : undefined
              }
              aria-describedby="cel-editor-status"
              aria-invalid={validation.error !== null}
              onChange={(event) => {
                setDraft(event.target.value);
                requestAnimationFrame(refresh);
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
                className="cel-editor-suggestions"
                id="cel-editor-suggestions"
                role="listbox"
                ref={listRef}
              >
                {suggestions.options.map((option, index) => (
                  <button
                    key={`${option.kind}-${option.label}-${index}`}
                    type="button"
                    id={`cel-editor-suggestion-${index}`}
                    data-index={index}
                    className={`cel-suggestion${index === suggestions.index ? " active" : ""}`}
                    role="option"
                    aria-selected={index === suggestions.index}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => accept(option)}
                  >
                    <span className="cel-suggestion-label">
                      {option.label}
                    </span>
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
        </div>

        <div
          id="cel-editor-status"
          className={
            validation.error
              ? "cel-editor-status error"
              : "cel-editor-status"
          }
          role={validation.error ? "alert" : "status"}
          aria-live="polite"
        >
          {validation.error
            ? validation.error
            : draft.trim()
              ? `${validation.matchingMessages} of ${messages.length} loaded messages match`
              : `No filter: all ${messages.length} loaded messages are shown`}
        </div>

        <div className="cel-editor-examples">
          <div className="cel-editor-examples-title">Detected fields</div>
          {examples.length > 0 ? (
            <div className="cel-editor-examples-list">
              {examples.map((example) => (
                <button
                  key={example}
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => insertExample(example)}
                  title="Insert into expression"
                >
                  {example}
                </button>
              ))}
            </div>
          ) : (
            <div className="cel-editor-empty">
              Load messages to see field examples.
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={apply}
            disabled={validation.error !== null}
          >
            Apply filter
          </button>
        </div>
      </div>
      {helpOpen && <KafkaCelHelpDialog onClose={() => setHelpOpen(false)} />}
    </div>
  );
}
