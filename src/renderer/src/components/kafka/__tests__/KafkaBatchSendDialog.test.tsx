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

vi.mock("../BatchSendHelpDialog", () => ({
  BatchSendHelpDialog: () => <div data-testid="help-dialog" />,
}));

import {
  KafkaBatchSendDialog,
  type KafkaBatchProduceDraft,
} from "../KafkaBatchSendDialog";

const noProfiles = {
  profiles: [] as ThriftProfile[],
  avroProfiles: [] as AvroProfile[],
  protobufProfiles: [] as ProtobufProfile[],
};

const baseDraft: KafkaBatchProduceDraft = {
  key: "",
  format: "raw",
  value: "hi",
  thriftProfileId: "",
  avroProfileId: "",
  protobufProfileId: "",
  count: 10,
  threads: 1,
  batchSize: 5,
  headers: [],
};

function setup(
  draft: Partial<KafkaBatchProduceDraft> = {},
  result = { sent: 10, failed: 0, errors: [] as string[], tookMs: 100 },
) {
  const onSend = vi.fn().mockResolvedValue(result);
  const onClose = vi.fn();
  const onDraftChange = vi.fn();
  const utils = render(
    <KafkaBatchSendDialog
      topic="events"
      draft={{ ...baseDraft, ...draft }}
      onDraftChange={onDraftChange}
      onClose={onClose}
      onSend={onSend}
      {...noProfiles}
    />,
  );
  return { ...utils, onSend, onClose, onDraftChange };
}

describe("KafkaBatchSendDialog", () => {
  it("renders the topic in the heading", () => {
    setup();
    expect(
      screen.getByRole("heading", { name: /Batch send to events/ }),
    ).toBeInTheDocument();
  });

  it("requires a positive event count", () => {
    const { onSend } = setup({ count: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Batch send" }));
    expect(
      screen.getByText("Event count must be greater than 0"),
    ).toBeInTheDocument();
    expect(onSend).not.toHaveBeenCalled();
  });

  it("requires a positive thread count", () => {
    setup({ threads: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Batch send" }));
    expect(screen.getByText("Threads must be greater than 0")).toBeInTheDocument();
  });

  it("requires a positive batch size", () => {
    setup({ batchSize: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Batch send" }));
    expect(
      screen.getByText("Batch size must be greater than 0"),
    ).toBeInTheDocument();
  });

  it("rejects invalid JSON payloads", () => {
    setup({ format: "json", value: "{ bad" });
    fireEvent.click(screen.getByRole("button", { name: "Batch send" }));
    expect(
      screen.getByText("Message value must be valid JSON"),
    ).toBeInTheDocument();
  });

  it("sends the batch and renders the result summary", async () => {
    const { onSend } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Batch send" }));
    await waitFor(() =>
      expect(onSend).toHaveBeenCalledWith(
        expect.objectContaining({
          topic: "events",
          format: "raw",
          value: "hi",
          count: 10,
          threads: 1,
          batchSize: 5,
        }),
      ),
    );
    expect(await screen.findByText("Sent")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(screen.getByText("100 ms")).toBeInTheDocument();
    expect(screen.getByText(/msg\/s/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("lists batch errors when the send partially fails", async () => {
    setup({}, { sent: 5, failed: 1, errors: ["boom-1"], tookMs: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Batch send" }));
    expect(await screen.findByText(/1 error/)).toBeInTheDocument();
    expect(screen.getByText("boom-1")).toBeInTheDocument();
  });

  it("reports a failed send", async () => {
    const onSend = vi.fn().mockRejectedValueOnce(new Error("network"));
    render(
      <KafkaBatchSendDialog
        topic="events"
        draft={baseDraft}
        onDraftChange={vi.fn()}
        onClose={vi.fn()}
        onSend={onSend}
        {...noProfiles}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Batch send" }));
    expect(await screen.findByText("network")).toBeInTheDocument();
  });

  it("opens the help dialog", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "?" }));
    expect(screen.getByTestId("help-dialog")).toBeInTheDocument();
  });
});
