import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KafkaCelHelpDialog } from "../KafkaCelHelpDialog";

describe("KafkaCelHelpDialog", () => {
  it("renders the help heading", () => {
    render(<KafkaCelHelpDialog onClose={vi.fn()} />);
    expect(
      screen.getAllByRole("heading", { name: "Kafka search — CEL filter" })
        .length,
    ).toBeGreaterThanOrEqual(1);
  });

  it("focuses the close button on mount", () => {
    render(<KafkaCelHelpDialog onClose={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
  });

  it("closes via the button", () => {
    const onClose = vi.fn();
    render(<KafkaCelHelpDialog onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    render(<KafkaCelHelpDialog onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on backdrop click but not on inner clicks", () => {
    const onClose = vi.fn();
    const { container } = render(<KafkaCelHelpDialog onClose={onClose} />);
    fireEvent.mouseDown(screen.getByRole("dialog"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(container.querySelector(".modal-backdrop") as Element);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
