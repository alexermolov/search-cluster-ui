import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RedisConsolePanel, type RedisConsoleEntry } from "../RedisConsolePanel";

type Props = React.ComponentProps<typeof RedisConsolePanel>;

const SUGGESTIONS = [
  ["GET", "GET key"],
  ["GETDEL", "GETDEL key"],
] as const;

function setup(overrides: Partial<Props> = {}) {
  const props: Props = {
    command: "",
    onChangeCommand: vi.fn(),
    suggestions: [],
    activeSuggestion: 0,
    onChangeActiveSuggestion: vi.fn(),
    onDismissSuggestions: vi.fn(),
    onCompleteCommand: vi.fn(),
    inputRef: createRef<HTMLInputElement>(),
    runningCommand: false,
    output: [] as RedisConsoleEntry[],
    onRun: vi.fn(),
    onClear: vi.fn(),
    ...overrides,
  };
  const utils = render(<RedisConsolePanel {...props} />);
  return { ...utils, props };
}

const input = () => screen.getByRole("combobox");

describe("RedisConsolePanel", () => {
  it("reflects the current command and reports edits", () => {
    const { props } = setup({ command: "PING" });
    expect(input()).toHaveValue("PING");
    fireEvent.change(input(), { target: { value: "PING 1" } });
    expect(props.onChangeCommand).toHaveBeenCalledWith("PING 1");
  });

  it("renders suggestions with the active one highlighted", () => {
    setup({ suggestions: SUGGESTIONS, activeSuggestion: 1 });
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(2);
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    expect(options[0]).toHaveAttribute("aria-selected", "false");
  });

  it("cycles the active suggestion down", () => {
    const { props } = setup({ suggestions: SUGGESTIONS, activeSuggestion: 0 });
    fireEvent.keyDown(input(), { key: "ArrowDown" });
    const updater = vi.mocked(props.onChangeActiveSuggestion).mock.calls[0][0];
    expect(updater(0)).toBe(1);
    expect(updater(1)).toBe(0);
  });

  it("cycles the active suggestion up", () => {
    const { props } = setup({ suggestions: SUGGESTIONS, activeSuggestion: 0 });
    fireEvent.keyDown(input(), { key: "ArrowUp" });
    const updater = vi.mocked(props.onChangeActiveSuggestion).mock.calls[0][0];
    expect(updater(0)).toBe(1);
  });

  it("completes the active suggestion on Tab", () => {
    const { props } = setup({ suggestions: SUGGESTIONS, activeSuggestion: 1 });
    fireEvent.keyDown(input(), { key: "Tab" });
    expect(props.onCompleteCommand).toHaveBeenCalledWith("GETDEL");
  });

  it("completes the active suggestion on Enter", () => {
    const { props } = setup({ suggestions: SUGGESTIONS, activeSuggestion: 0 });
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(props.onCompleteCommand).toHaveBeenCalledWith("GET");
  });

  it("dismisses suggestions on Escape", () => {
    const { props } = setup({ suggestions: SUGGESTIONS });
    fireEvent.keyDown(input(), { key: "Escape" });
    expect(props.onDismissSuggestions).toHaveBeenCalled();
  });

  it("completes a suggestion when clicked", () => {
    const { props } = setup({ suggestions: SUGGESTIONS });
    fireEvent.click(screen.getByText("GETDEL"));
    expect(props.onCompleteCommand).toHaveBeenCalledWith("GETDEL");
  });

  it("runs the command on submit", () => {
    const { props } = setup({ command: "PING" });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(props.onRun).toHaveBeenCalled();
  });

  it("disables Run when the command is empty", () => {
    setup({ command: "   " });
    expect(screen.getByRole("button", { name: "Run" })).toBeDisabled();
  });

  it("disables Run and relabels it while running", () => {
    setup({ command: "PING", runningCommand: true });
    expect(screen.getByRole("button", { name: "Running…" })).toBeDisabled();
  });

  it("disables Clear when there is no output and clears when clicked", () => {
    const { props, rerender } = setup({ output: [] });
    expect(screen.getByRole("button", { name: "Clear output" })).toBeDisabled();

    rerender(
      <RedisConsolePanel
        {...props}
        output={[{ command: "PING", result: "PONG" }]}
      />,
    );
    const clear = screen.getByRole("button", { name: "Clear output" });
    expect(clear).toBeEnabled();
    fireEvent.click(clear);
    expect(props.onClear).toHaveBeenCalled();
  });

  it("renders command output with results and errors", () => {
    setup({
      output: [
        { command: "PING", result: { ok: true } },
        { command: "BAD", result: null, error: "ERR unknown command" },
      ],
    });
    expect(screen.getByText(/"ok": true/)).toBeInTheDocument();
    const error = screen.getByText("ERR unknown command");
    expect(error).toHaveClass("redis-command-error");
  });

  it("shows a hint when there is no output", () => {
    setup({ output: [] });
    expect(
      screen.getByText(/Enter a command such as PING/),
    ).toBeInTheDocument();
  });
});
