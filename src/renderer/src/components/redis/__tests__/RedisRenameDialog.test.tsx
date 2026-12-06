import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RedisRenameDialog } from "../RedisRenameDialog";

function setup(initialValue = "old:key") {
  const onRename = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const utils = render(
    <RedisRenameDialog
      initialValue={initialValue}
      onRename={onRename}
      onClose={onClose}
    />,
  );
  return { ...utils, onRename, onClose };
}

const input = () => screen.getByLabelText("New name");
const renameBtn = () => screen.getByRole("button", { name: "Rename" });

describe("RedisRenameDialog", () => {
  it("prefills the current key", () => {
    setup("old:key");
    expect(input()).toHaveValue("old:key");
  });

  it("renames with the trimmed value", async () => {
    const { onRename } = setup("old");
    fireEvent.change(input(), { target: { value: "  new:key  " } });
    fireEvent.click(renameBtn());
    await waitFor(() => expect(onRename).toHaveBeenCalledWith("new:key"));
  });

  it("submits on Enter", async () => {
    const { onRename } = setup("old");
    fireEvent.change(input(), { target: { value: "next" } });
    fireEvent.keyDown(input(), { key: "Enter" });
    await waitFor(() => expect(onRename).toHaveBeenCalledWith("next"));
  });

  it("rejects a blank name", async () => {
    const { onRename } = setup("old");
    fireEvent.change(input(), { target: { value: "   " } });
    fireEvent.click(renameBtn());
    expect(
      await screen.findByText("Key name cannot be empty"),
    ).toBeInTheDocument();
    expect(onRename).not.toHaveBeenCalled();
  });

  it("shows an error when renaming fails", async () => {
    const onRename = vi.fn().mockRejectedValue(new Error("conflict"));
    render(
      <RedisRenameDialog
        initialValue="old"
        onRename={onRename}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(renameBtn());
    expect(await screen.findByText("conflict")).toBeInTheDocument();
  });

  it("closes on Escape", () => {
    const { onClose } = setup();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("closes on backdrop click", () => {
    const { onClose, container } = setup();
    fireEvent.mouseDown(container.querySelector(".modal-backdrop") as Element);
    expect(onClose).toHaveBeenCalled();
  });
});
