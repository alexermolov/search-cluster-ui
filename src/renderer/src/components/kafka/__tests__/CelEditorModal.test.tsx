import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { KafkaMessage } from "../../../../../shared/types";
import type { CelMessageFields } from "../../../celCompletions";
import { CelEditorModal } from "../CelEditorModal";

const messages: KafkaMessage[] = [
  {
    topic: "events",
    partition: 0,
    offset: "0",
    timestamp: null,
    key: null,
    value: '{"id":1}',
    valueBase64: null,
    valueHex: null,
    headers: { traceId: "abc" },
  },
];

const fields: CelMessageFields = {
  value: [],
  key: [],
  headers: ["traceId"],
};

function setup(value = "") {
  const onChange = vi.fn();
  const onClose = vi.fn();
  const utils = render(
    <CelEditorModal
      value={value}
      onChange={onChange}
      onClose={onClose}
      fields={fields}
      messages={messages}
    />,
  );
  return { ...utils, onChange, onClose };
}

describe("CelEditorModal", () => {
  it("renders the dialog with a status line", () => {
    setup();
    expect(
      screen.getByRole("heading", { name: "CEL filter" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("No filter: all 1 loaded messages are shown"),
    ).toBeInTheDocument();
  });

  it("applies the draft and closes", () => {
    const { onChange, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Apply filter" }));
    expect(onChange).toHaveBeenCalledWith("");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("disables Apply and shows an alert for an invalid expression", () => {
    setup();
    const textarea = screen.getByRole("combobox");
    fireEvent.change(textarea, { target: { value: "&&&" } });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply filter" })).toBeDisabled();
  });

  it("inserts a detected field example into the expression", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "headers['traceId']" }));
    expect(screen.getByRole("combobox")).toHaveValue("headers['traceId']");
  });

  it("cancels and closes", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("opens the CEL syntax help", () => {
    setup();
    fireEvent.click(
      screen.getByRole("button", { name: "Open CEL filter syntax help" }),
    );
    expect(
      screen.getAllByRole("heading", { name: "Kafka search — CEL filter" })
        .length,
    ).toBeGreaterThanOrEqual(1);
  });

  it("dismisses suggestions then closes on Escape", () => {
    const { onClose } = setup();
    const textarea = screen.getByRole("combobox");
    // Focusing the editor opens suggestions, so the first Escape closes them.
    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    // With no suggestions open, Escape closes the modal.
    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
