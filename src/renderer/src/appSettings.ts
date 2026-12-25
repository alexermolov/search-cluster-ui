import { create } from "zustand";
import { PRODUCTS, type ProductId } from "./products";

export const DEFAULT_JSON_FONT_SIZE = 12;
export const MIN_JSON_FONT_SIZE = 8;
export const MAX_JSON_FONT_SIZE = 32;

const STORAGE_KEY = "ui.jsonFontSizes";
const CHECK_UPDATES_KEY = "ui.checkUpdatesOnStartup";

export type JsonFontSizes = Record<ProductId, number>;

/** Clamp an arbitrary value to a whole pixel size within the allowed range. */
export function clampJsonFontSize(value: unknown): number {
  const size = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(size)) return DEFAULT_JSON_FONT_SIZE;
  return Math.min(
    MAX_JSON_FONT_SIZE,
    Math.max(MIN_JSON_FONT_SIZE, Math.round(size)),
  );
}

export function defaultJsonFontSizes(): JsonFontSizes {
  return Object.fromEntries(
    PRODUCTS.map((product) => [product.id, DEFAULT_JSON_FONT_SIZE]),
  ) as JsonFontSizes;
}

function readJsonFontSizes(): JsonFontSizes {
  const sizes = defaultJsonFontSizes();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return sizes;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return sizes;
    for (const product of PRODUCTS) {
      const value = (parsed as Record<string, unknown>)[product.id];
      if (value !== undefined) sizes[product.id] = clampJsonFontSize(value);
    }
  } catch {
    // Corrupt or unavailable storage — fall back to the defaults.
  }
  return sizes;
}

/**
 * Expose the sizes to CSS as `--json-font-size-<product>` on the root element;
 * each product's workspace maps its own variable onto `--json-font-size`.
 */
function applyJsonFontSizeVariables(sizes: JsonFontSizes): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  for (const product of PRODUCTS) {
    root.style.setProperty(
      `--json-font-size-${product.id}`,
      `${sizes[product.id]}px`,
    );
  }
}

function persist(sizes: JsonFontSizes): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sizes));
  } catch {
    // Storage unavailable (quota, private mode) — still applies this session.
  }
}

function readCheckUpdates(): boolean {
  try {
    const raw = localStorage.getItem(CHECK_UPDATES_KEY);
    if (raw === null) return false;
    return raw === "true";
  } catch {
    return false;
  }
}

interface AppSettingsStore {
  /** JSON viewer font size in px, independently per product. */
  jsonFontSizes: JsonFontSizes;
  setJsonFontSize(product: ProductId, size: number): void;
  resetJsonFontSizes(): void;
  checkForUpdatesOnStartup: boolean;
  setCheckForUpdatesOnStartup(value: boolean): void;
}

export const useAppSettings = create<AppSettingsStore>((set, get) => {
  const initial = readJsonFontSizes();
  applyJsonFontSizeVariables(initial);
  return {
    jsonFontSizes: initial,
    checkForUpdatesOnStartup: readCheckUpdates(),

    setJsonFontSize: (product, size) => {
      const next = {
        ...get().jsonFontSizes,
        [product]: clampJsonFontSize(size),
      };
      set({ jsonFontSizes: next });
      applyJsonFontSizeVariables(next);
      persist(next);
    },

    resetJsonFontSizes: () => {
      const next = defaultJsonFontSizes();
      set({ jsonFontSizes: next });
      applyJsonFontSizeVariables(next);
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore storage errors.
      }
    },

    setCheckForUpdatesOnStartup: (value) => {
      set({ checkForUpdatesOnStartup: value });
      try {
        localStorage.setItem(CHECK_UPDATES_KEY, String(value));
      } catch {
        // Ignore storage errors.
      }
    },
  };
});
