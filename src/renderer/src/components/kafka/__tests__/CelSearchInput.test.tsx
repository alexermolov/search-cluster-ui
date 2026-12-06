import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { EMPTY_CEL_MESSAGE_FIELDS } from "../../../celCompletions";
import { CelSearchInput } from "../CelSearchInput";

function Harness({
  enabled = true,
  disabled = false,
}: {
  enabled?: boolean;
  disabled?: boolean;
}) {
  const [value, setValue] = useState("");
  return (
    <CelSearchInput
      value={value}
      onChange={setValue}
      placeholder="filter"
      enabled={enabled}
      disabled={disabled}
      fields={EMPTY_CEL_MESSAGE_FIELDS}
    />
  );
}

describe("CelSearchInput", () => {
  it("renders a combobox with the placeholder", () => {
    render(<Harness />);
    const input = screen.getByRole("combobox");
    expect(input).toHaveAttribute("placeholder", "filter");
  });

  it("shows identifier suggestions while typing", () => {
    render(<Harness />);
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "top" },
    });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /topic/ })).toBeInTheDocument();
  });

  it("accepts the highlighted suggestion on Enter", () => {
    render(<Harness />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "top" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input).toHaveValue("topic");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("dismisses suggestions on Escape", () => {
    render(<Harness />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "top" } });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("does not suggest when autocompletion is disabled", () => {
    render(<Harness enabled={false} />);
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "top" },
    });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("dismisses suggestions on blur", () => {
    render(<Harness />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "top" } });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.blur(input);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});
