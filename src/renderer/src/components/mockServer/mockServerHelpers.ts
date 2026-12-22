import { DEFAULT_MOCK_SERVER_PORT } from "../../../../shared/mockServer";
import type { PostmanCollection } from "../../../../shared/postman";

/** CSS class for the method badge, e.g. `mock-method mock-method-get`. */
export function methodClass(method: string): string {
  return `mock-method mock-method-${method.trim().toLowerCase()}`;
}

export function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

/**
 * Parse the port input field. An empty value falls back to `fallback`; returns
 * `null` when the text is not an integer port in the 0–65535 range.
 */
export function parseMockServerPort(
  input: string,
  fallback: number = DEFAULT_MOCK_SERVER_PORT,
): number | null {
  const trimmed = input.trim();
  const port = trimmed === "" ? fallback : Number(trimmed);
  if (!Number.isInteger(port) || port < 0 || port > 65535) return null;
  return port;
}

/**
 * Pick the collection to show after loading: keep the stored one when it still
 * exists, otherwise fall back to the first collection (or `null` when empty).
 */
export function resolveSelectedCollectionId(
  collections: PostmanCollection[],
  preferredId: string | null,
): string | null {
  if (
    preferredId !== null &&
    collections.some((collection) => collection.id === preferredId)
  ) {
    return preferredId;
  }
  return collections.length > 0 ? collections[0].id : null;
}

/** Seed body for a newly added response example. */
export function defaultExampleBody(graphql: boolean): string {
  return graphql ? '{\n  "data": {}\n}' : '{\n  "message": "ok"\n}';
}
