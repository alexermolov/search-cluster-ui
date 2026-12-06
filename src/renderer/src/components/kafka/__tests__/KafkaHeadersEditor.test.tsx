import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  KafkaHeadersEditor,
  headersToRecord,
  recordToHeaders,
  type KafkaHeader,
} from "../KafkaHeadersEditor";

describe("KafkaHeadersEditor", () => {
  it("renders a row per header", () => {
    const headers: KafkaHeader[] = [
      { key: "a", value: "1" },
      { key: "b", value: "2" },
    ];
    render(<KafkaHeadersEditor headers={headers} onChange={vi.fn()} />);
    expect(screen.getAllByTitle("Remove header")).toHaveLength(2);
    expect(screen.getByDisplayValue("a")).toBeInTheDocument();
    expect(screen.getByDisplayValue("2")).toBeInTheDocument();
  });

  it("renders no rows when there are no headers", () => {
    render(<KafkaHeadersEditor headers={[]} onChange={vi.fn()} />);
    expect(screen.queryByTitle("Remove header")).not.toBeInTheDocument();
  });

  it("appends an empty header when Add is clicked", () => {
    const onChange = vi.fn();
    render(<KafkaHeadersEditor headers={[{ key: "a", value: "1" }]} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Add" }));
    expect(onChange).toHaveBeenCalledWith([
      { key: "a", value: "1" },
      { key: "", value: "" },
    ]);
  });

  it("updates a header key and value immutably", () => {
    const onChange = vi.fn();
    const headers: KafkaHeader[] = [{ key: "a", value: "1" }];
    render(<KafkaHeadersEditor headers={headers} onChange={onChange} />);

    const [keyInput, valueInput] = screen.getAllByPlaceholderText(
      "Use ${i}, ${uuid}, ${randString(8)}, etc.",
    );
    fireEvent.change(keyInput, { target: { value: "trace" } });
    expect(onChange).toHaveBeenLastCalledWith([{ key: "trace", value: "1" }]);

    fireEvent.change(valueInput, { target: { value: "abc" } });
    expect(onChange).toHaveBeenLastCalledWith([{ key: "a", value: "abc" }]);
    // Original array is not mutated.
    expect(headers).toEqual([{ key: "a", value: "1" }]);
  });

  it("removes the header at the given index", () => {
    const onChange = vi.fn();
    render(
      <KafkaHeadersEditor
        headers={[
          { key: "a", value: "1" },
          { key: "b", value: "2" },
        ]}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getAllByTitle("Remove header")[0]);
    expect(onChange).toHaveBeenCalledWith([{ key: "b", value: "2" }]);
  });
});

describe("headersToRecord", () => {
  it("returns undefined for an empty list", () => {
    expect(headersToRecord([])).toBeUndefined();
  });

  it("trims keys and skips blank ones", () => {
    expect(
      headersToRecord([
        { key: "  a ", value: "1" },
        { key: "   ", value: "ignored" },
        { key: "b", value: "" },
      ]),
    ).toEqual({ a: "1", b: "" });
  });

  it("lets later duplicate keys win", () => {
    expect(
      headersToRecord([
        { key: "a", value: "1" },
        { key: "a", value: "2" },
      ]),
    ).toEqual({ a: "2" });
  });
});

describe("recordToHeaders", () => {
  it("returns an empty list for undefined", () => {
    expect(recordToHeaders(undefined)).toEqual([]);
  });

  it("maps a record to header rows", () => {
    expect(recordToHeaders({ a: "1", b: "2" })).toEqual([
      { key: "a", value: "1" },
      { key: "b", value: "2" },
    ]);
  });
});
