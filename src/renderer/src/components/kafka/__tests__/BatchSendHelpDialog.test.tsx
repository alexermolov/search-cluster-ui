import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BatchSendHelpDialog } from "../BatchSendHelpDialog";

describe("BatchSendHelpDialog", () => {
  it("renders the help heading and content", () => {
    render(<BatchSendHelpDialog onClose={vi.fn()} />);
    expect(
      screen.getAllByRole("heading", {
        name: "Batch send — variables & examples",
      }).length,
    ).toBeGreaterThanOrEqual(1);
  });

  it("closes via the button", () => {
    const onClose = vi.fn();
    render(<BatchSendHelpDialog onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on backdrop click but not on inner clicks", () => {
    const onClose = vi.fn();
    const { container } = render(<BatchSendHelpDialog onClose={onClose} />);
    fireEvent.mouseDown(container.querySelector(".modal") as Element);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(container.querySelector(".modal-backdrop") as Element);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
