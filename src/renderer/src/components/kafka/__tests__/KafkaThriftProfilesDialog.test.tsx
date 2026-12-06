import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ThriftProfile } from "../../../../../shared/types";

const apiMock = vi.hoisted(() => ({ parseThriftIDL: vi.fn() }));

vi.mock("../../../api", () => ({
  api: apiMock,
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}));

import { KafkaThriftProfilesDialog } from "../KafkaThriftProfilesDialog";

function setup(profiles: ThriftProfile[] = []) {
  const onChange = vi.fn();
  const onClose = vi.fn();
  const utils = render(
    <KafkaThriftProfilesDialog
      profiles={profiles}
      onChange={onChange}
      onClose={onClose}
    />,
  );
  return { ...utils, onChange, onClose };
}

beforeEach(() => {
  apiMock.parseThriftIDL.mockResolvedValue(["User"]);
});

describe("KafkaThriftProfilesDialog", () => {
  it("parses structs and saves a new profile", async () => {
    const { onChange } = setup();
    fireEvent.click(screen.getByRole("button", { name: "New profile" }));
    fireEvent.change(screen.getByPlaceholderText("Profile name"), {
      target: { value: "User profile" },
    });
    fireEvent.change(screen.getByPlaceholderText(/struct User/), {
      target: { value: "struct User {}" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Parse structs" }));
    await waitFor(() =>
      expect(apiMock.parseThriftIDL).toHaveBeenCalledWith("struct User {}"),
    );
    // A single struct is auto-selected, so Save is enabled right away.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Save" })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({
        name: "User profile",
        idl: "struct User {}",
        structName: "User",
        protocol: "binary",
      }),
    ]);
  });

  it("saves the selected protocol", async () => {
    const { onChange } = setup();
    fireEvent.click(screen.getByRole("button", { name: "New profile" }));
    fireEvent.change(screen.getByPlaceholderText("Profile name"), {
      target: { value: "P" },
    });
    fireEvent.change(screen.getByPlaceholderText(/struct User/), {
      target: { value: "struct User {}" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Parse structs" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Save" })).toBeEnabled(),
    );
    // Two comboboxes exist: struct/exception/union and protocol.
    const combos = screen.getAllByRole("combobox");
    fireEvent.change(combos[combos.length - 1], {
      target: { value: "compact" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({ protocol: "compact" }),
    ]);
  });

  it("prefills an existing profile including its protocol", async () => {
    setup([
      {
        id: "a",
        name: "Alpha",
        idl: "struct User {}",
        structName: "User",
        protocol: "compact",
      },
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByPlaceholderText("Profile name")).toHaveValue("Alpha");
    const combos = screen.getAllByRole("combobox");
    expect(combos[combos.length - 1]).toHaveValue("compact");
  });

  it("reports parse errors", async () => {
    apiMock.parseThriftIDL.mockRejectedValueOnce(new Error("bad idl"));
    setup();
    fireEvent.click(screen.getByRole("button", { name: "New profile" }));
    fireEvent.change(screen.getByPlaceholderText(/struct User/), {
      target: { value: "broken" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Parse structs" }));
    expect(await screen.findByText("bad idl")).toBeInTheDocument();
  });
});
