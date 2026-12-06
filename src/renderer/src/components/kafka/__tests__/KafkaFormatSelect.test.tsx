import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KafkaFormatSelect } from "../KafkaFormatSelect";

describe("KafkaFormatSelect", () => {
  it("renders every format option", () => {
    render(<KafkaFormatSelect value="json" onChange={vi.fn()} />);
    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual([
      "JSON",
      "Raw string",
      "Base64",
      "Hex",
      "Thrift",
      "Avro",
      "Protobuf",
    ]);
  });

  it("reflects the selected value", () => {
    render(<KafkaFormatSelect value="base64" onChange={vi.fn()} />);
    expect(screen.getByRole("combobox")).toHaveValue("base64");
  });

  it("calls onChange with the chosen format", () => {
    const onChange = vi.fn();
    render(<KafkaFormatSelect value="json" onChange={onChange} />);
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "hex" },
    });
    expect(onChange).toHaveBeenCalledWith("hex");
  });
});
