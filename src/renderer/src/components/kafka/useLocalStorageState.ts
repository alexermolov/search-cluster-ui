import { useEffect, useRef, useState } from "react";

type LocalStorageOptions<T> = {
  /** Custom deserializer for the stored string. Defaults to `JSON.parse`. */
  parse?: (raw: string) => T;
  /** Custom serializer. Defaults to `JSON.stringify`. */
  serialize?: (value: T) => string;
};

/**
 * `useState` variant that mirrors its value into `localStorage`.
 *
 * The initial value is read lazily so a corrupt/missing entry never throws, and
 * writes are wrapped in try/catch since storage can be unavailable (quota,
 * privacy mode).
 */
export function useLocalStorageState<T>(
  key: string,
  fallback: T,
  options: LocalStorageOptions<T> = {},
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return fallback;
      return options.parse ? options.parse(raw) : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  });

  // Keep the latest serializer without re-running the write effect every render
  // when callers pass an inline function.
  const serializeRef = useRef(options.serialize);
  serializeRef.current = options.serialize;

  useEffect(() => {
    try {
      const serialize = serializeRef.current;
      localStorage.setItem(
        key,
        serialize ? serialize(value) : JSON.stringify(value),
      );
    } catch {
      // Ignore storage errors.
    }
  }, [key, value]);

  return [value, setValue];
}
