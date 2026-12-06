import { useCallback, useMemo, useRef, useState } from "react";
import type { StoredRedisConnection } from "../../../../../shared/types";
import { api, errorMessage } from "../../../api";
import { REDIS_COMMANDS } from "../constants";
import type { RedisConsoleEntry } from "../RedisConsolePanel";

interface Options {
  active: StoredRedisConnection | null;
  setError: (value: string | null) => void;
}

export function useRedisConsole({ active, setError }: Options) {
  const [command, setCommand] = useState("");
  const [activeCommandSuggestion, setActiveCommandSuggestion] = useState(0);
  const [commandSuggestionsDismissed, setCommandSuggestionsDismissed] =
    useState(false);
  const [commandOutput, setCommandOutput] = useState<RedisConsoleEntry[]>([]);
  const [runningCommand, setRunningCommand] = useState(false);
  const commandInput = useRef<HTMLInputElement>(null);

  const commandPrefix = command.match(/^\s*(\S+)$/)?.[1] ?? null;
  const commandSuggestions = useMemo(
    () =>
      commandPrefix && !commandSuggestionsDismissed
        ? REDIS_COMMANDS.filter(([name]) =>
            name.startsWith(commandPrefix.toUpperCase()),
          ).slice(0, 8)
        : [],
    [commandPrefix, commandSuggestionsDismissed],
  );

  const changeCommand = useCallback((value: string) => {
    setCommand(value);
    setActiveCommandSuggestion(0);
    setCommandSuggestionsDismissed(false);
  }, []);

  const completeCommand = useCallback(
    (name: string) => {
      const leadingWhitespace = command.match(/^\s*/)?.[0] ?? "";
      const completed = `${leadingWhitespace}${name} `;
      setCommand(completed);
      setActiveCommandSuggestion(0);
      setCommandSuggestionsDismissed(false);
      requestAnimationFrame(() => {
        commandInput.current?.focus();
        commandInput.current?.setSelectionRange(
          completed.length,
          completed.length,
        );
      });
    },
    [command],
  );

  const executeCommand = useCallback(async (): Promise<void> => {
    if (!active || !command.trim()) return;
    const submitted = command;
    setRunningCommand(true);
    setError(null);
    try {
      const result = await api.runRedisCommand(active.id, submitted);
      setCommandOutput((previous) =>
        [...previous, { command: submitted, result }].slice(-100),
      );
    } catch (reason) {
      const message = errorMessage(reason);
      setCommandOutput((previous) =>
        [
          ...previous,
          { command: submitted, result: null, error: message },
        ].slice(-100),
      );
    } finally {
      setRunningCommand(false);
    }
  }, [active, command, setError]);

  const clearConsole = useCallback(() => setCommandOutput([]), []);
  const dismissSuggestions = useCallback(
    () => setCommandSuggestionsDismissed(true),
    [],
  );

  return {
    command,
    changeCommand,
    commandSuggestions,
    activeCommandSuggestion,
    setActiveCommandSuggestion,
    dismissSuggestions,
    completeCommand,
    commandInput,
    runningCommand,
    commandOutput,
    executeCommand,
    clearConsole,
  };
}
