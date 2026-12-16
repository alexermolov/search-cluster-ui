import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => {
  cleanup();
});

// Node 26 defines a `localStorage` global that stays `undefined` unless the
// process runs with `--localstorage-file`. Since vitest aliases `window` to
// `globalThis`, that global shadows jsdom's implementation and leaves tests
// without storage. Provide a tiny in-memory Storage when it is missing.
if (typeof globalThis.localStorage === "undefined") {
  const store = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key) => (store.has(key) ? store.get(key)! : null),
    key: (index) => Array.from(store.keys())[index] ?? null,
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
  });
}

// Number formatting follows the host locale (e.g. "1 500" under ru-RU), which
// makes assertions that expect "1,500" fail depending on the machine. Default
// to en-US unless a locale is passed explicitly to keep tests deterministic.
const nativeNumberToLocaleString = Number.prototype.toLocaleString;
Number.prototype.toLocaleString = function (
  this: number,
  locales?: Intl.LocalesArgument,
  options?: Intl.NumberFormatOptions,
): string {
  return nativeNumberToLocaleString.call(this, locales ?? "en-US", options);
};

// jsdom does not implement these browser APIs that the virtualized key tree
// relies on; provide minimal stand-ins so components can mount.
if (!("ResizeObserver" in globalThis)) {
  class ResizeObserverStub {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver =
    ResizeObserverStub;
}

if (!("requestAnimationFrame" in globalThis)) {
  (globalThis as unknown as { requestAnimationFrame: unknown }).requestAnimationFrame =
    (callback: FrameRequestCallback) =>
      setTimeout(() => callback(Date.now()), 0) as unknown as number;
  (globalThis as unknown as { cancelAnimationFrame: unknown }).cancelAnimationFrame =
    (id: number) => clearTimeout(id);
}

if (!("matchMedia" in globalThis)) {
  (globalThis as unknown as { matchMedia: unknown }).matchMedia = (
    query: string,
  ) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
}
