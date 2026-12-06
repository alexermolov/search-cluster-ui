import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RedisKeyEditor } from "../RedisKeyEditor";

function setup(initial: React.ComponentProps<typeof RedisKeyEditor>["initial"]) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  render(<RedisKeyEditor initial={initial} onSave={onSave} onClose={onClose} />);
  return { onSave, onClose };
}

const valueBox = () => screen.getByLabelText(/Value \(JSON\)/);
const keyBox = () => screen.getByLabelText("Key");
const typeBox = () => screen.getByLabelText("Type");
const ttlBox = () => screen.getByLabelText(/TTL/);
const saveBtn = () => screen.getByRole("button", { name: "Save key" });

describe("RedisKeyEditor", () => {
  it("renders create defaults", () => {
    setup({ key: "", type: "string", value: '""', ttlMs: -1 });
    expect(
      screen.getByRole("heading", { name: "Create Redis key" }),
    ).toBeInTheDocument();
    expect(keyBox()).toHaveValue("");
    expect(typeBox()).toHaveValue("string");
    expect(valueBox()).toHaveValue('""');
    expect(ttlBox()).toHaveValue(-1);
  });

  it("locks key and type fields when editing an existing key", () => {
    setup({ key: "user:1", type: "string", value: '"x"', ttlMs: -1 });
    expect(keyBox()).toBeDisabled();
    expect(typeBox()).toBeDisabled();
    expect(
      screen.getByRole("heading", { name: "Edit key · user:1" }),
    ).toBeInTheDocument();
  });

  it("parses and saves a string value", async () => {
    const { onSave, onClose } = setup({
      key: "k",
      type: "string",
      value: '""',
      ttlMs: -1,
    });
    fireEvent.change(valueBox(), { target: { value: '"hello"' } });
    fireEvent.change(ttlBox(), { target: { value: "5000" } });
    fireEvent.click(saveBtn());
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        key: "k",
        type: "string",
        value: "hello",
        ttlMs: 5000,
      }),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("saves a hash from a JSON object", async () => {
    const { onSave } = setup({ key: "h", type: "hash", value: "{}", ttlMs: -1 });
    fireEvent.change(valueBox(), { target: { value: '{"a":"1","b":"2"}' } });
    fireEvent.click(saveBtn());
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        key: "h",
        type: "hash",
        value: { a: "1", b: "2" },
        ttlMs: -1,
      }),
    );
  });

  it("saves a sorted set from {member, score} objects", async () => {
    const { onSave } = setup({ key: "z", type: "zset", value: "[]", ttlMs: -1 });
    fireEvent.change(valueBox(), {
      target: { value: '[{"member":"a","score":1}]' },
    });
    fireEvent.click(saveBtn());
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        key: "z",
        type: "zset",
        value: [{ member: "a", score: 1 }],
        ttlMs: -1,
      }),
    );
  });

  it("resets the value when the type changes", () => {
    setup({ key: "", type: "string", value: '"abc"', ttlMs: -1 });
    fireEvent.change(typeBox(), { target: { value: "hash" } });
    expect(valueBox()).toHaveValue("{}");
    fireEvent.change(typeBox(), { target: { value: "list" } });
    expect(valueBox()).toHaveValue("[]");
    fireEvent.change(typeBox(), { target: { value: "zset" } });
    expect(valueBox()).toHaveValue("[]");
  });

  it("rejects invalid JSON without saving", async () => {
    const { onSave } = setup({ key: "k", type: "string", value: '""', ttlMs: -1 });
    fireEvent.change(valueBox(), { target: { value: "not json" } });
    fireEvent.click(saveBtn());
    expect(await screen.findByText(/not valid JSON/)).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("rejects a string value that is not a JSON string", async () => {
    const { onSave } = setup({ key: "k", type: "string", value: '""', ttlMs: -1 });
    fireEvent.change(valueBox(), { target: { value: "42" } });
    fireEvent.click(saveBtn());
    expect(
      await screen.findByText("String values must be JSON strings"),
    ).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("rejects a hash value that is not an object of strings", async () => {
    const { onSave } = setup({ key: "h", type: "hash", value: "{}", ttlMs: -1 });
    fireEvent.change(valueBox(), { target: { value: '{"a":1}' } });
    fireEvent.click(saveBtn());
    expect(
      await screen.findByText(/Hash values must be a JSON object/),
    ).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("rejects list values that are not arrays of strings", async () => {
    const { onSave } = setup({ key: "l", type: "list", value: "[]", ttlMs: -1 });
    fireEvent.change(valueBox(), { target: { value: "[1,2]" } });
    fireEvent.click(saveBtn());
    expect(
      await screen.findByText(/list values must be a JSON array of strings/),
    ).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("shows an error and keeps the dialog open when saving fails", async () => {
    const onSave = vi.fn().mockRejectedValue(new Error("boom"));
    const onClose = vi.fn();
    render(
      <RedisKeyEditor
        initial={{ key: "k", type: "string", value: '""', ttlMs: -1 }}
        onSave={onSave}
        onClose={onClose}
      />,
    );
    fireEvent.click(saveBtn());
    expect(await screen.findByText("boom")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes on Escape", () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(
      <RedisKeyEditor
        initial={{ key: "", type: "string", value: '""', ttlMs: -1 }}
        onSave={onSave}
        onClose={onClose}
      />,
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("closes on backdrop click", () => {
    const onClose = vi.fn();
    const { container } = render(
      <RedisKeyEditor
        initial={{ key: "", type: "string", value: '""', ttlMs: -1 }}
        onSave={vi.fn().mockResolvedValue(undefined)}
        onClose={onClose}
      />,
    );
    fireEvent.mouseDown(container.querySelector(".modal-backdrop") as Element);
    expect(onClose).toHaveBeenCalled();
  });
});
