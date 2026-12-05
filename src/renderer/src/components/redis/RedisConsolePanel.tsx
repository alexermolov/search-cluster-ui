import type { RefObject } from "react";

export interface RedisConsoleEntry {
  command: string;
  result: unknown;
  error?: string;
}

export interface RedisConsolePanelProps {
  command: string;
  onChangeCommand: (value: string) => void;
  suggestions: ReadonlyArray<readonly [string, string]>;
  activeSuggestion: number;
  onChangeActiveSuggestion: (updater: (index: number) => number) => void;
  onDismissSuggestions: () => void;
  onCompleteCommand: (name: string) => void;
  inputRef: RefObject<HTMLInputElement>;
  runningCommand: boolean;
  output: RedisConsoleEntry[];
  onRun: () => void;
  onClear: () => void;
}

export function RedisConsolePanel({
  command,
  onChangeCommand,
  suggestions,
  activeSuggestion,
  onChangeActiveSuggestion,
  onDismissSuggestions,
  onCompleteCommand,
  inputRef,
  runningCommand,
  output,
  onRun,
  onClear,
}: RedisConsolePanelProps) {
  return (
    <section className="redis-console">
      <div className="redis-section-heading">
        <h2>Redis command console</h2>
        <div className="redis-console-header-actions">
          <button
            className="btn"
            onClick={onClear}
            disabled={output.length === 0}
          >
            Clear output
          </button>
          <span className="muted">
            Commands run on the selected connection
          </span>
        </div>
      </div>
      <form
        className="redis-command-form"
        onSubmit={(event) => {
          event.preventDefault();
          onRun();
        }}
      >
        <div className="redis-command-editor">
          <input
            ref={inputRef}
            type="text"
            className="input mono redis-command-input"
            value={command}
            onChange={(event) => onChangeCommand(event.target.value)}
            onKeyDown={(event) => {
              if (!suggestions.length) return;
              if (event.key === "ArrowDown") {
                event.preventDefault();
                onChangeActiveSuggestion(
                  (index) => (index + 1) % suggestions.length,
                );
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                onChangeActiveSuggestion(
                  (index) =>
                    (index - 1 + suggestions.length) % suggestions.length,
                );
              } else if (event.key === "Tab" || event.key === "Enter") {
                event.preventDefault();
                onCompleteCommand(suggestions[activeSuggestion][0]);
              } else if (event.key === "Escape") {
                onDismissSuggestions();
              }
            }}
            placeholder="PING"
            spellCheck={false}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={suggestions.length > 0}
            aria-controls="redis-command-suggestions"
          />
          {suggestions.length > 0 && (
            <div
              className="redis-command-suggestions"
              id="redis-command-suggestions"
              role="listbox"
            >
              {suggestions.map(([name, syntax], index) => (
                <button
                  className={`redis-command-suggestion${index === activeSuggestion ? " active" : ""}`}
                  key={name}
                  type="button"
                  role="option"
                  aria-selected={index === activeSuggestion}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onCompleteCommand(name)}
                >
                  <span>{name}</span>
                  <span className="muted">{syntax}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          className="btn btn-primary"
          type="submit"
          disabled={runningCommand || !command.trim()}
        >
          {runningCommand ? "Running…" : "Run"}
        </button>
      </form>
      <div className="redis-command-history">
        {output.map((entry, index) => (
          <article
            className="redis-command-result"
            key={`${index}-${entry.command}`}
          >
            <div className="redis-command-line">
              <span>{">"}</span> {entry.command}
            </div>
            <pre className={entry.error ? "redis-command-error" : ""}>
              {entry.error ?? JSON.stringify(entry.result, null, 2)}
            </pre>
          </article>
        ))}
        {output.length === 0 && (
          <div className="muted redis-console-hint">
            Enter a command such as PING, GET key, or INFO. Use quotes for
            arguments containing spaces.
          </div>
        )}
      </div>
    </section>
  );
}
