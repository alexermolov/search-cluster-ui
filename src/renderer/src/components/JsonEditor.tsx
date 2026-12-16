import { useEffect, useRef, useState } from "react";
import { basicSetup } from "codemirror";
import { json } from "@codemirror/lang-json";
import { oneDark } from "@codemirror/theme-one-dark";
import { graphqlLanguage } from "./codemirrorGraphql";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import {
  EditorView,
  keymap,
  placeholder as cmPlaceholder,
} from "@codemirror/view";
import { autocompletion } from "@codemirror/autocomplete";
import type { CompletionSource } from "@codemirror/autocomplete";
import type { PostmanVariableScope } from "../../../shared/postman";
import { previewVariable } from "../../../shared/postman";
import { useApp } from "../store";
import { variableContextMenuItems } from "./postman/VariableContextMenu";
import {
  VariableTooltip,
  variableTokenAt,
  type VariableTip,
} from "./postman/VariableTooltip";

type EditorLanguage = "json" | "graphql" | "text";

/**
 * Grace period before a hover tooltip closes. The popup is interactive, so the
 * pointer needs time to travel from the editor onto the Edit button.
 */
const HOVER_DISMISS_DELAY_MS = 450;

interface Props {
  value: string;
  onChange: (v: string) => void;
  onRun?: () => void;
  placeholder?: string;
  minHeight?: string;
  readOnly?: boolean;
  /** Syntax mode: JSON (default), GraphQL, or unstyled plain text. */
  language?: EditorLanguage;
  /** Optional completion source (e.g. index field autocompletion). */
  completions?: CompletionSource;
  className?: string;
  style?: React.CSSProperties;
  variableScope?: PostmanVariableScope;
  onEditVariable?: (name: string) => void;
}

/**
 * Thin React wrapper around CodeMirror 6 with JSON syntax highlighting.
 * Ctrl/Cmd+Enter triggers onRun.
 */
export function JsonEditor({
  value,
  onChange,
  onRun,
  placeholder,
  minHeight = "160px",
  readOnly = false,
  language = "json",
  completions,
  className,
  style,
  variableScope,
  onEditVariable,
}: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const lastValueRef = useRef(value);
  const theme = useApp((s) => s.theme);
  const themeCompartment = useRef(new Compartment());
  const [hover, setHover] = useState<{
    left: number;
    top: number;
    start: number;
    tip: VariableTip;
  } | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);

  // Keep latest callbacks in refs so the editor is not rebuilt on every change.
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onRunRef = useRef(onRun);
  onRunRef.current = onRun;
  const completionsRef = useRef(completions);
  completionsRef.current = completions;
  const variableScopeRef = useRef(variableScope);
  variableScopeRef.current = variableScope;
  const onEditVariableRef = useRef(onEditVariable);
  onEditVariableRef.current = onEditVariable;

  // The tooltip is interactive, so leaving the editor must not dismiss it
  // instantly: the pointer needs a moment to travel onto the Edit button.
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function cancelDismiss(): void {
    if (dismissTimer.current === null) return;
    clearTimeout(dismissTimer.current);
    dismissTimer.current = null;
  }

  function scheduleDismiss(): void {
    cancelDismiss();
    dismissTimer.current = setTimeout(() => {
      dismissTimer.current = null;
      setHover(null);
    }, HOVER_DISMISS_DELAY_MS);
  }

  useEffect(() => cancelDismiss, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    // Delegate to the latest completions prop without rebuilding the editor.
    const delegate: CompletionSource = (context) =>
      completionsRef.current?.(context) ?? null;
    const variableSource: CompletionSource = (context) => {
      const scope = variableScopeRef.current;
      const match = context.matchBefore(/\{\{[^{}]*$/);
      if (!scope || !match) return null;
      const query = match.text.slice(2);
      const options = variableContextMenuItems(scope, () => undefined, query).map(
        (item) => ({
          label: item.label,
          detail: item.group,
          type: "variable",
        }),
      );
      return options.length > 0
        ? {
            from: match.from,
            options,
            validFor: /\{\{[^{}]*$/,
          }
        : null;
    };

    const view = new EditorView({
      doc: value,
      parent: host,
      extensions: [
        basicSetup,
        language === "graphql" ? graphqlLanguage : language === "json" ? json() : [],
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
        themeCompartment.current.of(theme === "dark" ? oneDark : []),
        EditorView.lineWrapping,
        placeholder !== undefined ? cmPlaceholder(placeholder) : [],
        autocompletion({
          override: [delegate, variableSource],
          activateOnTyping: true,
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            const text = update.state.doc.toString();
            lastValueRef.current = text;
            setHover(null);
            onChangeRef.current(text);
          }
        }),
        EditorView.domEventHandlers({
          mousemove(event, editorView) {
            // The pointer is back over the text, so any pending dismiss is obsolete.
            cancelDismiss();
            const scope = variableScopeRef.current;
            const pos = editorView.posAtCoords({
              x: event.clientX,
              y: event.clientY,
            });
            if (!scope || pos === null) {
              setHover(null);
              return;
            }
            const line = editorView.state.doc.lineAt(pos);
            const token = variableTokenAt(line.text, pos - line.from);
            const preview =
              token === null ? undefined : previewVariable(scope, token.name);
            if (token === null || preview === undefined) {
              setHover(null);
              return;
            }
            const start = line.from + token.start;
            const coords = editorView.coordsAtPos(start);
            if (coords === null) {
              setHover(null);
              return;
            }
            setHover((previous) =>
              previous !== null &&
              previous.start === start &&
              previous.tip.name === token.name
                ? previous
                : {
                    left: coords.left,
                    top: coords.bottom + 2,
                    start,
                    tip: {
                      name: token.name,
                      value: preview.value,
                      dynamic: preview.dynamic,
                    },
                  },
            );
          },
          mouseout(event) {
            const related = event.relatedTarget as Node | null;
            if (related && tooltipRef.current && tooltipRef.current.contains(related)) {
              return;
            }
            scheduleDismiss();
          },
        }),
        Prec.highest(
          keymap.of([
            {
              key: "Mod-Enter",
              run: () => {
                onRunRef.current?.();
                return true;
              },
            },
          ]),
        ),
      ],
    });

    viewRef.current = view;
    lastValueRef.current = value;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Editor is created once; value sync is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch the CodeMirror theme without rebuilding the editor.
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: themeCompartment.current.reconfigure(
        theme === "dark" ? oneDark : [],
      ),
    });
  }, [theme]);

  // Sync external value changes into the editor without feedback loops.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (value !== lastValueRef.current) {
      lastValueRef.current = value;
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: value },
      });
    }
  }, [value]);

  return (
    <>
      <div
        className={`cm-editor-wrap ${className ?? ""}`.trim()}
        style={{ minHeight, ...style }}
        ref={hostRef}
      />
      {hover !== null && (
        <VariableTooltip
          ref={tooltipRef}
          tip={hover.tip}
          left={hover.left}
          top={hover.top}
          onDismiss={() => setHover(null)}
          onHoverStart={cancelDismiss}
          onHoverEnd={scheduleDismiss}
          onEdit={
            onEditVariable && !hover.tip.dynamic
              ? () => {
                  cancelDismiss();
                  setHover(null);
                  onEditVariable(hover.tip.name);
                }
              : undefined
          }
        />
      )}
    </>
  );
}
