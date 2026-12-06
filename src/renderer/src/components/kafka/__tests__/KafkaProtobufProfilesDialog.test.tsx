import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProtobufProfile } from "../../../../../shared/types";

const apiMock = vi.hoisted(() => ({ parseProtobufProto: vi.fn() }));

vi.mock("../../../api", () => ({
  api: apiMock,
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}));

import { KafkaProtobufProfilesDialog } from "../KafkaProtobufProfilesDialog";

function setup(profiles: ProtobufProfile[] = []) {
  const onChange = vi.fn();
  const onClose = vi.fn();
  const utils = render(
    <KafkaProtobufProfilesDialog
      profiles={profiles}
      onChange={onChange}
      onClose={onClose}
    />,
  );
  return { ...utils, onChange, onClose };
}

beforeEach(() => {
  apiMock.parseProtobufProto.mockResolvedValue(["User", "Order"]);
});

describe("KafkaProtobufProfilesDialog", () => {
  it("parses messages and saves the chosen message name", async () => {
    const { onChange } = setup();
    fireEvent.click(screen.getByRole("button", { name: "New profile" }));
    fireEvent.change(screen.getByPlaceholderText("Profile name"), {
      target: { value: "User profile" },
    });
    fireEvent.change(screen.getByPlaceholderText(/message User/), {
      target: { value: "message User {}" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Parse messages" }));
    await waitFor(() =>
      expect(apiMock.parseProtobufProto).toHaveBeenCalledWith(
        "message User {}",
      ),
    );

    const select = await screen.findByRole("combobox");
    fireEvent.change(select, { target: { value: "User" } });

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({
        name: "User profile",
        proto: "message User {}",
        messageName: "User",
      }),
    ]);
  });

  it("keeps Save disabled until a message is selected", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "New profile" }));
    fireEvent.change(screen.getByPlaceholderText("Profile name"), {
      target: { value: "P" },
    });
    fireEvent.change(screen.getByPlaceholderText(/message User/), {
      target: { value: "message User {}" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Parse messages" }));
    await screen.findByRole("combobox");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("prefills an existing profile and parses on open", async () => {
    setup([
      {
        id: "a",
        name: "Alpha",
        proto: "message User {}",
        messageName: "User",
      },
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByPlaceholderText("Profile name")).toHaveValue("Alpha");
    await waitFor(() =>
      expect(apiMock.parseProtobufProto).toHaveBeenCalledWith(
        "message User {}",
      ),
    );
  });

  it("reports parse errors", async () => {
    apiMock.parseProtobufProto.mockRejectedValueOnce(new Error("bad proto"));
    setup();
    fireEvent.click(screen.getByRole("button", { name: "New profile" }));
    fireEvent.change(screen.getByPlaceholderText(/message User/), {
      target: { value: "broken" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Parse messages" }));
    expect(await screen.findByText("bad proto")).toBeInTheDocument();
  });
});
