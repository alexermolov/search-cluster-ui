import { afterEach, describe, expect, it, vi } from "vitest";
import { generateId } from "../profileUtils";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("generateId", () => {
  it("returns a non-empty string", () => {
    const id = generateId();
    expect(typeof id).toBe("string");
    expect(id.length).toBeGreaterThan(0);
  });

  it("returns unique values", () => {
    const ids = new Set(Array.from({ length: 100 }, () => generateId()));
    expect(ids.size).toBe(100);
  });

  it("falls back to a timestamp-based id when randomUUID is unavailable", () => {
    // Simulate an environment without crypto.randomUUID (accessing the method
    // throws) so the documented fallback path is exercised.
    vi.stubGlobal("crypto", {});
    const id = generateId();
    expect(typeof id).toBe("string");
    expect(id).toMatch(/^[a-z0-9]+-[a-z0-9]+$/);
  });
});
