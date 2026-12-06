import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RedisTtlDialog } from "../RedisTtlDialog";

function setup(currentTtlMs: number) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const utils = render(
    <RedisTtlDialog
      currentTtlMs={currentTtlMs}
      onSave={onSave}
      onClose={onClose}
    />,
  );
  return { ...utils, onSave, onClose };
}

const modeSelect = () => screen.getByLabelText("Mode");
const saveBtn = () => screen.getByRole("button", { name: "Save" });

describe("RedisTtlDialog", () => {
  it("saves -1 for a persistent key", async () => {
    const { onSave } = setup(-1);
    expect(modeSelect()).toHaveValue("persistent");
    fireEvent.click(saveBtn());
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(-1));
  });

  it("prefills the human breakdown from the current ttl", () => {
    setup(90_061_000);
    expect(modeSelect()).toHaveValue("human");
    expect(screen.getByLabelText("Days")).toHaveValue(1);
    expect(screen.getByLabelText("Hours")).toHaveValue(1);
    expect(screen.getByLabelText("Minutes")).toHaveValue(1);
    expect(screen.getByLabelText("Seconds")).toHaveValue(1);
  });

  it("reconstructs milliseconds from the human fields", async () => {
    const { onSave } = setup(90_061_000);
    fireEvent.click(saveBtn());
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(90_061_000));
  });

  it("applies a preset and saves its duration", async () => {
    const { onSave } = setup(-1);
    fireEvent.click(screen.getByRole("button", { name: "1 h" }));
    expect(modeSelect()).toHaveValue("human");
    expect(screen.getByLabelText("Hours")).toHaveValue(1);
    fireEvent.click(saveBtn());
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(3_600_000));
  });

  it("clamps hours to 0..23", () => {
    setup(-1);
    fireEvent.click(screen.getByRole("button", { name: "1 h" }));
    fireEvent.change(screen.getByLabelText("Hours"), { target: { value: "99" } });
    expect(screen.getByLabelText("Hours")).toHaveValue(23);
  });

  it("saves a raw millisecond value", async () => {
    const { onSave } = setup(-1);
    fireEvent.change(modeSelect(), { target: { value: "ms" } });
    fireEvent.change(screen.getByLabelText("TTL (ms)"), {
      target: { value: "1500" },
    });
    fireEvent.click(saveBtn());
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(1500));
  });

  it("rejects a non-integer millisecond value", async () => {
    const { onSave } = setup(-1);
    fireEvent.change(modeSelect(), { target: { value: "ms" } });
    fireEvent.change(screen.getByLabelText("TTL (ms)"), {
      target: { value: "1.5" },
    });
    fireEvent.click(saveBtn());
    expect(
      await screen.findByText("TTL must be a non-negative integer (ms)"),
    ).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("shows an error when saving fails", async () => {
    const onSave = vi.fn().mockRejectedValue(new Error("nope"));
    render(
      <RedisTtlDialog currentTtlMs={-1} onSave={onSave} onClose={vi.fn()} />,
    );
    fireEvent.click(saveBtn());
    expect(await screen.findByText("nope")).toBeInTheDocument();
  });

  it("closes on Escape", () => {
    const { onClose } = setup(-1);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("closes on backdrop click", () => {
    const { onClose, container } = setup(-1);
    fireEvent.mouseDown(container.querySelector(".modal-backdrop") as Element);
    expect(onClose).toHaveBeenCalled();
  });
});
