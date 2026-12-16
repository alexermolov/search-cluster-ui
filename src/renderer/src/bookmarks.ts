import { useCallback, useMemo } from "react";
import { useLocalStorageState } from "./useLocalStorageState";

export interface Bookmarks {
  names: string[];
  isBookmarked: (name: string) => boolean;
  toggleBookmark: (name: string) => void;
}

/**
 * Builds the localStorage key for a bookmark list. Bookmarks are scoped to the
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

/** Persisted names (topics, indices, collections…) starred by the user. */
export function useBookmarks(storageKey: string): Bookmarks {
  const [names, setNames] = useLocalStorageState<string[]>(storageKey, []);

  const isBookmarked = useCallback(
    (name: string) => names.includes(name),
    [names],
  );

  const toggleBookmark = useCallback(
    (name: string) => {
      setNames((prev) =>
        prev.includes(name)
          ? prev.filter((item) => item !== name)
          : [...prev, name],
      );
    },
    [setNames],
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
