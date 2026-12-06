import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type {
  AvroProfile,
  ProtobufProfile,
  ThriftProfile,
} from "../../../../../shared/types";

vi.mock("../../JsonEditor", () => ({
  JsonEditor: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (next: string) => void;
  }) => (
    <textarea
      data-testid="json-editor"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

import {
  EMPTY_KAFKA_PRODUCE_DRAFT,
  KafkaProduceDialog,
  type KafkaProduceDraft,
} from "../KafkaProduceDialog";

const noProfiles = {
  profiles: [] as ThriftProfile[],
  avroProfiles: [] as AvroProfile[],
  protobufProfiles: [] as ProtobufProfile[],
};

function setup(
  draft: Partial<KafkaProduceDraft> = {},
  args: Partial<Parameters<typeof KafkaProduceDialog>[0]> = {},
) {
  const onSend = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const onDraftChange = vi.fn();
  const utils = render(
    <KafkaProduceDialog
      topic="events"
      draft={{ ...EMPTY_KAFKA_PRODUCE_DRAFT, ...draft }}
      onDraftChange={onDraftChange}
      onClose={onClose}
      onSend={onSend}
      {...noProfiles}
      {...args}
    />,
  );
  return { ...utils, onSend, onClose, onDraftChange };
}

describe("KafkaProduceDialog", () => {
  it("renders the topic in the heading", () => {
    setup();
    expect(
      screen.getByRole("heading", { name: "Send event to events" }),
    ).toBeInTheDocument();
  });

  it("rejects invalid JSON before sending", () => {
    const { onSend } = setup({ format: "json", value: "{ bad" });
    fireEvent.click(screen.getByRole("button", { name: "Send event" }));
    expect(
      screen.getByText("Message value must be valid JSON"),
    ).toBeInTheDocument();
    expect(onSend).not.toHaveBeenCalled();
  });

  it("sends a raw value with normalized headers", async () => {
    const { onSend, onClose } = setup({
      format: "raw",
      value: "hello",
      headers: [
        { key: " trace ", value: "v" },
        { key: "", value: "ignored" },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "Send event" }));
    await waitFor(() =>
      expect(onSend).toHaveBeenCalledWith(
        expect.objectContaining({
          topic: "events",
          key: null,
          value: "hello",
          format: "raw",
          headers: { trace: "v" },
        }),
      ),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("requires a base64 value", () => {
    setup({ format: "base64", value: "  " });
    fireEvent.click(screen.getByRole("button", { name: "Send event" }));
    expect(screen.getByText("Message value is required")).toBeInTheDocument();
  });

  it("requires a Thrift profile selection", () => {
    setup({ format: "thrift", value: "{}" });
    fireEvent.click(screen.getByRole("button", { name: "Send event" }));
    expect(
      screen.getByText("Please select a Thrift profile"),
    ).toBeInTheDocument();
  });

  it("reports send failures", async () => {
    const { onClose } = setup(
      { format: "raw", value: "hello" },
      { onSend: vi.fn().mockRejectedValue(new Error("nope")) },
    );
    fireEvent.click(screen.getByRole("button", { name: "Send event" }));
    expect(await screen.findByText("nope")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("emits a format change patch when the format changes", () => {
    const { onDraftChange } = setup({ format: "json", value: "{}" });
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "base64" },
    });
    expect(onDraftChange).toHaveBeenCalledWith({
      format: "base64",
      value: "",
    });
  });
});
