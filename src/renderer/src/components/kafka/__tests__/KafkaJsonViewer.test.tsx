import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KafkaJsonViewer } from "../KafkaJsonViewer";

const writeText = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
});

afterEach(() => {
  writeText.mockClear();
});

describe("KafkaJsonViewer", () => {
  it("renders parsed JSON values", () => {
    render(<KafkaJsonViewer value={'{"name":"ada"}'} />);
    expect(screen.getByText(/"name"/)).toBeInTheDocument();
    expect(screen.getByText(/"ada"/)).toBeInTheDocument();
  });

  it("renders non-JSON text verbatim", () => {
    render(<KafkaJsonViewer value="plain text" />);
    expect(screen.getByText("plain text")).toBeInTheDocument();
  });

  it("copies the value to the clipboard and shows feedback", async () => {
    render(<KafkaJsonViewer value="hello" />);
    fireEvent.click(screen.getByTitle("Copy JSON to clipboard"));
    expect(writeText).toHaveBeenCalledWith("hello");
    await waitFor(() =>
      expect(
        screen.getByTitle("Copy JSON to clipboard"),
      ).toHaveTextContent("Copied!"),
    );
  });
});
