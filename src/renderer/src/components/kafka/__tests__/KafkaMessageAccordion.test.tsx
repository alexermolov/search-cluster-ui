import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { KafkaMessage } from "../../../../../shared/types";

const apiMock = vi.hoisted(() => ({
  decodeKafkaThrift: vi.fn(),
  decodeKafkaAvro: vi.fn(),
  decodeKafkaProtobuf: vi.fn(),
}));

vi.mock("../../../api", () => ({
  api: apiMock,
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}));

import {
  KafkaMessageAccordion,
  type DecodeConfig,
} from "../KafkaMessageAccordion";

function message(overrides: Partial<KafkaMessage> = {}): KafkaMessage {
  return {
    topic: "events",
    partition: 0,
    offset: "5",
    timestamp: null,
    key: null,
    value: '{"id":1}',
    valueBase64: "eyJpZCI6MX0=",
    valueHex: "7b226964223a317d",
    headers: {},
    ...overrides,
  };
}

const thriftDecoder: DecodeConfig = {
  format: "thrift",
  idl: "struct User {}",
  structName: "User",
  protocol: "binary",
};

describe("KafkaMessageAccordion", () => {
  beforeEach(() => {
    apiMock.decodeKafkaThrift.mockResolvedValue({ id: 1 });
    apiMock.decodeKafkaAvro.mockResolvedValue({ id: 1 });
    apiMock.decodeKafkaProtobuf.mockResolvedValue({ id: 1 });
  });

  it("renders message metadata", () => {
    render(
      <KafkaMessageAccordion
        message={message({ key: "k1" })}
        decoder={null}
        loadingProfile={false}
      />,
    );
    expect(screen.getByText("Partition 0")).toBeInTheDocument();
    expect(screen.getByText("Offset 5")).toBeInTheDocument();
    expect(screen.getByText("No timestamp")).toBeInTheDocument();
    expect(screen.getByText("Key: k1")).toBeInTheDocument();
  });

  it("shows a placeholder for a null value", () => {
    render(
      <KafkaMessageAccordion
        message={message({ value: null })}
        decoder={null}
        loadingProfile={false}
      />,
    );
    expect(screen.getByText("(null value)")).toBeInTheDocument();
  });

  it("switches between text, base64 and hex displays", () => {
    render(
      <KafkaMessageAccordion
        message={message()}
        decoder={null}
        loadingProfile={false}
      />,
    );
    const select = screen.getByRole("combobox");

    fireEvent.change(select, { target: { value: "base64" } });
    expect(screen.getByText("eyJpZCI6MX0=")).toBeInTheDocument();

    fireEvent.change(select, { target: { value: "hex" } });
    expect(screen.getByText("7b 22 69 64 22 3a 31 7d")).toBeInTheDocument();
  });

  it("disables the decode button without a decoder", () => {
    render(
      <KafkaMessageAccordion
        message={message()}
        decoder={null}
        loadingProfile={false}
      />,
    );
    expect(screen.getByRole("button", { name: "Decode" })).toBeDisabled();
  });

  it("disables the decode button while a profile is loading", () => {
    render(
      <KafkaMessageAccordion
        message={message()}
        decoder={thriftDecoder}
        loadingProfile
      />,
    );
    expect(screen.getByRole("button", { name: "Decode Thrift" })).toBeDisabled();
  });

  it("decodes the value and then closes the decoded view", async () => {
    render(
      <KafkaMessageAccordion
        message={message()}
        decoder={thriftDecoder}
        loadingProfile={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Decode Thrift" }));
    await waitFor(() =>
      expect(apiMock.decodeKafkaThrift).toHaveBeenCalledWith(
        "eyJpZCI6MX0=",
        "struct User {}",
        "User",
        "binary",
      ),
    );
    expect(await screen.findByText("Close decode")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close decode" }));
    expect(
      screen.getByRole("button", { name: "Decode Thrift" }),
    ).toBeInTheDocument();
  });

  it("handles decode failures without showing a decoded view", async () => {
    apiMock.decodeKafkaThrift.mockRejectedValueOnce(new Error("boom"));
    render(
      <KafkaMessageAccordion
        message={message()}
        decoder={thriftDecoder}
        loadingProfile={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Decode Thrift" }));
    await waitFor(() =>
      expect(apiMock.decodeKafkaThrift).toHaveBeenCalled(),
    );
    // On failure no decoded section is rendered and the toggle stays available.
    expect(document.querySelector(".kafka-thrift-decoded")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Decode Thrift" }),
    ).toBeEnabled();
  });

  it("renders a headers section when headers are present", () => {
    render(
      <KafkaMessageAccordion
        message={message({ headers: { traceId: "abc" } })}
        decoder={null}
        loadingProfile={false}
      />,
    );
    expect(screen.getByText("Headers (1)")).toBeInTheDocument();
  });
});
