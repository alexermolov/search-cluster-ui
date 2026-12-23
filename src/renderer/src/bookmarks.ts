import { useCallback, useMemo, useSyncExternalStore } from "react";
import { api } from "./api";

export interface Bookmarks {
  names: string[];
  isBookmarked: (name: string) => boolean;
  toggleBookmark: (name: string) => void;
}

/**
 * Builds the storage key for a bookmark list. Bookmarks are scoped to the
 * active connection when one is given, so the same topic/index name can be
 * starred independently on different clusters.
 */
export function bookmarkStorageKey(
  scope: string,
  connectionId?: string | null,
): string {
  return connectionId
    ? `bookmarks.${scope}.${connectionId}`
    : `bookmarks.${scope}`;
}

/**
 * Bookmarks used to live in localStorage, which does not survive an app update.
 * They now live in the main-process store (`bookmarks.json` in userData) next
 * to the other settings. This module keeps an in-memory copy shared by every
 * mounted hook, mirrors changes back to main, and migrates any bookmarks still
 * found in localStorage on first load.
 */
const LEGACY_PREFIX = "bookmarks.";
const EMPTY: string[] = [];

let bookmarks: Record<string, string[]> = {};
let loaded = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  void ensureLoaded();
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): Record<string, string[]> {
  return bookmarks;
}

function ensureLoaded(): Promise<void> {
  if (loaded) return Promise.resolve();
  if (!loading) {
    loading = load().finally(() => {
      loading = null;
    });
  }
  return loading;
}

async function load(): Promise<void> {
  if (typeof api?.listBookmarks !== "function") return;
  try {
    const stored = await api.listBookmarks();
    const next: Record<string, string[]> = { ...stored };
    for (const [key, names] of readLegacyBookmarks()) {
      if (next[key]?.length) {
        // The store already has this list, so the localStorage copy is stale.
        removeLegacyBookmark(key);
        continue;
      }
      try {
        next[key] = await api.saveBookmarks(key, names);
        removeLegacyBookmark(key);
      } catch {
        // Keep the localStorage copy so the next launch can retry the migration.
      }
    }
    // Changes made before loading finished win over the stored values.
    bookmarks = { ...next, ...bookmarks };
    loaded = true;
    emit();
  } catch (error) {
    console.error("Failed to load bookmarks", error);
  }
}

function updateBookmarks(
  key: string,
  update: (prev: string[]) => string[],
): void {
  const next = update(bookmarks[key] ?? EMPTY);
  bookmarks = { ...bookmarks, [key]: next };
  emit();
  if (typeof api?.saveBookmarks !== "function") return;
  void api.saveBookmarks(key, next).catch((error) => {
    console.error(`Failed to save bookmarks for "${key}"`, error);
  });
}

function readLegacyBookmarks(): Array<[string, string[]]> {
  const legacy: Array<[string, string[]]> = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(LEGACY_PREFIX)) continue;
      const raw = localStorage.getItem(key);
      if (raw === null) continue;
      try {
        const parsed = JSON.parse(raw) as unknown;
        const names = Array.isArray(parsed)
          ? parsed.filter((item): item is string => typeof item === "string")
          : [];
        if (names.length > 0) legacy.push([key, names]);
        else removeLegacyBookmark(key);
      } catch {
        // Ignore unreadable entries.
      }
    }
  } catch {
    // localStorage can be unavailable (quota, privacy mode).
  }
  return legacy;
}

function removeLegacyBookmark(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
}

/** Persisted names (topics, indices, collections…) starred by the user. */
export function useBookmarks(storageKey: string): Bookmarks {
  const all = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const names = all[storageKey] ?? EMPTY;

  const isBookmarked = useCallback(
    (name: string) => names.includes(name),
    [names],
  );

  const toggleBookmark = useCallback(
    (name: string) => {
      updateBookmarks(storageKey, (prev) =>
        prev.includes(name)
          ? prev.filter((item) => item !== name)
          : [...prev, name],
      );
    },
    [storageKey],
  );

  return useMemo(
    () => ({ names, isBookmarked, toggleBookmark }),
    [names, isBookmarked, toggleBookmark],
  );
}

/**
 * Puts bookmarked items first, keeping the relative order of both groups so any
 * existing sort (alphabetical, by size…) is preserved inside each group.
 */
export function bookmarkedFirst<T>(
  items: T[],
  getName: (item: T) => string,
  names: string[],
): T[] {
  if (names.length === 0) return items;
  const bookmarked = new Set(names);
  const starred: T[] = [];
  const rest: T[] = [];
  for (const item of items) {
    if (bookmarked.has(getName(item))) starred.push(item);
    else rest.push(item);
  }
  return [...starred, ...rest];
}
