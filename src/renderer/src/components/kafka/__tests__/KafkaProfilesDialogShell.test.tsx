import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { KafkaProfilesDialogShell } from "../KafkaProfilesDialogShell";

interface Profile {
  id: string;
  name: string;
  subtitle: string;
}

function setup(overrides: Partial<Parameters<typeof KafkaProfilesDialogShell<Profile>>[0]> = {}) {
  const props = {
    title: "Avro profiles",
    profiles: [] as Profile[],
    getId: (p: Profile) => p.id,
    getSubtitle: (p: Profile) => p.subtitle,
    editingId: null as string | null,
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    onNew: vi.fn(),
    onClose: vi.fn(),
    name: "",
    onNameChange: vi.fn(),
    canSave: false,
    onSave: vi.fn(),
    onCancel: vi.fn(),
    children: <div data-testid="extra">fields</div>,
    ...overrides,
  };
  const utils = render(<KafkaProfilesDialogShell {...props} />);
  return { ...utils, props };
}

describe("KafkaProfilesDialogShell", () => {
  it("shows an empty state when there are no profiles", () => {
    setup();
    expect(
      screen.getByText(
        'No profiles yet. Click "New profile" to create one.',
      ),
    ).toBeInTheDocument();
  });

  it("lists profiles with subtitles and fires edit/delete", () => {
    const profiles: Profile[] = [
      { id: "a", name: "Alpha", subtitle: "alpha schema" },
      { id: "b", name: "Beta", subtitle: "beta schema" },
    ];
    const { props } = setup({ profiles });
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("alpha schema")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[1]);
    expect(props.onEdit).toHaveBeenCalledWith("b");
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[0]);
    expect(props.onDelete).toHaveBeenCalledWith("a");
  });

  it("fires new and close actions", () => {
    const { props } = setup();
    fireEvent.click(screen.getByRole("button", { name: "New profile" }));
    expect(props.onNew).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("renders the editing form with children and a controlled name input", () => {
    const { props } = setup({ editingId: "a", name: "Draft" });
    expect(screen.getByTestId("extra")).toBeInTheDocument();
    const input = screen.getByPlaceholderText("Profile name");
    expect(input).toHaveValue("Draft");
    fireEvent.change(input, { target: { value: "Renamed" } });
    expect(props.onNameChange).toHaveBeenCalledWith("Renamed");
  });

  it("disables Save when canSave is false and fires callbacks when enabled", () => {
    const { props } = setup({ editingId: "a", name: "Draft", canSave: false });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(props.onCancel).toHaveBeenCalledTimes(1);
  });

  it("enables Save and invokes onSave when canSave is true", () => {
    const { props } = setup({ editingId: "a", name: "Draft", canSave: true });
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(props.onSave).toHaveBeenCalledTimes(1);
  });

  it("closes on backdrop click", () => {
    const { props, container } = setup();
    fireEvent.mouseDown(container.querySelector(".modal-backdrop") as Element);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});
