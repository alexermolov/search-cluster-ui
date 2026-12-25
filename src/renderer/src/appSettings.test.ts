import { beforeEach, describe, expect, it, vi } from "vitest";

/** Fresh module instance so the store reads localStorage from scratch. */
async function loadSettingsModule() {
  vi.resetModules();
  return import("./appSettings");
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("style");
});

describe("clampJsonFontSize", () => {
  it("clamps values into the allowed range and rounds fractions", async () => {
    const { clampJsonFontSize } = await loadSettingsModule();
    expect(clampJsonFontSize(2)).toBe(8);
    expect(clampJsonFontSize(100)).toBe(32);
    expect(clampJsonFontSize(14.6)).toBe(15);
    expect(clampJsonFontSize("not a number")).toBe(12);
  });
});

describe("useAppSettings", () => {
  it("defaults every product to 12px and exposes the CSS variables", async () => {
    const { useAppSettings, DEFAULT_JSON_FONT_SIZE } = await loadSettingsModule();
    const sizes = useAppSettings.getState().jsonFontSizes;
    expect(Object.values(sizes)).toEqual(
      Array(Object.keys(sizes).length).fill(DEFAULT_JSON_FONT_SIZE),
    );
    expect(
      document.documentElement.style.getPropertyValue("--json-font-size-kafka"),
    ).toBe("12px");
  });

  it("sets a font size per product, clamps it and persists it", async () => {
    const { useAppSettings } = await loadSettingsModule();
    useAppSettings.getState().setJsonFontSize("kafka", 18);
    useAppSettings.getState().setJsonFontSize("redis", 999);

    const sizes = useAppSettings.getState().jsonFontSizes;
    expect(sizes.kafka).toBe(18);
    expect(sizes.redis).toBe(32);
    expect(sizes.postman).toBe(12);
    expect(
      document.documentElement.style.getPropertyValue("--json-font-size-kafka"),
    ).toBe("18px");
    expect(
      document.documentElement.style.getPropertyValue("--json-font-size-redis"),
    ).toBe("32px");
    expect(JSON.parse(localStorage.getItem("ui.jsonFontSizes") ?? "{}")).toEqual({
      ...sizes,
    });
  });

  it("restores stored sizes, ignoring invalid entries", async () => {
    localStorage.setItem(
      "ui.jsonFontSizes",
      JSON.stringify({ kafka: 20, redis: "oops", unknown: 5 }),
    );
    const { useAppSettings } = await loadSettingsModule();
    const sizes = useAppSettings.getState().jsonFontSizes;
    expect(sizes.kafka).toBe(20);
    expect(sizes.redis).toBe(12);
    expect(sizes.postman).toBe(12);
  });

  it("resets all products to the defaults", async () => {
    const { useAppSettings, DEFAULT_JSON_FONT_SIZE } = await loadSettingsModule();
    useAppSettings.getState().setJsonFontSize("postman", 22);
    useAppSettings.getState().resetJsonFontSizes();
    expect(useAppSettings.getState().jsonFontSizes.postman).toBe(
      DEFAULT_JSON_FONT_SIZE,
    );
    expect(localStorage.getItem("ui.jsonFontSizes")).toBeNull();
  });
});
