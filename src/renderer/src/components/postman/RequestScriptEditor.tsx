import { useEffect, useRef, useState } from "react";
import { basicSetup } from "codemirror";
import { javascript } from "@codemirror/lang-javascript";
import { oneDark } from "@codemirror/theme-one-dark";
import { autocompletion } from "@codemirror/autocomplete";
import type { Completion, CompletionContext } from "@codemirror/autocomplete";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, placeholder as cmPlaceholder } from "@codemirror/view";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import helpContent from "./SCRIPT_HELP.md?raw";
import { useApp } from "../../store";

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

const scriptCompletions: Completion[] = [
  { label: "pm.variables.get", type: "function", detail: "Read a variable" },
  { label: "pm.variables.set", type: "function", detail: "Set a temporary variable" },
  { label: "pm.environment.get", type: "function", detail: "Read an environment variable" },
  { label: "pm.environment.set", type: "function", detail: "Save an environment variable" },
  { label: "pm.environment.unset", type: "function", detail: "Remove an environment variable" },
  { label: "pm.collectionVariables.get", type: "function", detail: "Read a collection variable" },
  { label: "pm.collectionVariables.set", type: "function", detail: "Save a collection variable" },
  { label: "pm.collectionVariables.unset", type: "function", detail: "Remove a collection variable" },
  { label: "pm.globals.get", type: "function", detail: "Read a global variable" },
  { label: "pm.globals.set", type: "function", detail: "Save a global variable" },
  { label: "pm.globals.unset", type: "function", detail: "Remove a global variable" },
  { label: "pm.request", type: "variable", detail: "Current request" },
  { label: "pm.response", type: "variable", detail: "HTTP response (post-response only)" },
  { label: "pm.response.json()", type: "function", detail: "Parse JSON response" },
  { label: "pm.response.text()", type: "function" },
  { label: "pm.test", type: "function", detail: "Add a test result" },
  { label: "pm.expect", type: "function", detail: "Assert a value" },
];

function completeScript(context: CompletionContext) {
  const word = context.matchBefore(/[\w$.]*/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  const options = scriptCompletions.filter((entry) =>
    entry.label.toLowerCase().startsWith(word.text.toLowerCase()),
  );
  return options.length > 0
    ? { from: word.from, options, validFor: /^[\w$.]*$/ }
    : null;
}

export function RequestScriptEditor({ label, value, onChange }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const lastValueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const [helpOpen, setHelpOpen] = useState(false);
  onChangeRef.current = onChange;
  const theme = useApp((state) => state.theme);
  const themeCompartment = useRef(new Compartment());

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new EditorView({
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          javascript(),
          themeCompartment.current.of(theme === "dark" ? oneDark : []),
          EditorView.lineWrapping,
          cmPlaceholder(`// ${label} script`),
          autocompletion({ override: [completeScript] }),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            const text = update.state.doc.toString();
            lastValueRef.current = text;
            onChangeRef.current(text);
          }),
        ],
      }),
      parent: host,
    });
    viewRef.current = view;
    lastValueRef.current = value;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // The editor is initialized once; later updates are synchronized below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: themeCompartment.current.reconfigure(
        theme === "dark" ? oneDark : [],
      ),
    });
  }, [theme]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || value === lastValueRef.current) return;
    lastValueRef.current = value;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
    });
  }, [value]);

  return (
    <div className="postman-script-editor">
      <div className="postman-script-toolbar">
        <button
          className="btn"
          type="button"
          aria-label="Open script help"
          onClick={() => setHelpOpen(true)}
        >
          Help
        </button>
      </div>
      <div
        className="cm-editor-wrap"
        ref={hostRef}
        aria-label={`${label} JavaScript editor`}
      />
      <div className="postman-script-context">
        <strong>Script context</strong>
        <span><code>pm.variables</code> temporary variables</span>
        <span><code>pm.environment</code> environment variables (get/set/unset)</span>
        <span><code>pm.collectionVariables</code> collection variables (get/set/unset)</span>
        <span><code>pm.globals</code> global variables (get/set/unset)</span>
        <span><code>pm.request</code> current request</span>
        {label === "Post-response" && (
          <>
            <span><code>pm.response</code> status, headers, json(), text()</span>
            <span><code>pm.test(name, fn)</code> and <code>pm.expect(value)</code></span>
          </>
        )}
      </div>
      {helpOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setHelpOpen(false);
          }}
        >
          <div
            className="modal help-modal postman-script-help-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="postman-script-help-title"
          >
            <h2 id="postman-script-help-title">Pre-request and Post-response Script Help</h2>
            <div className="help-content">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{helpContent}</ReactMarkdown>
            </div>
            <div className="modal-footer">
              <span className="spacer" />
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => setHelpOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
