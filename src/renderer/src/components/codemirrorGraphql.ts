import { StreamLanguage } from "@codemirror/language";

interface GraphqlState {
  /** Inside a triple-quoted (block) string spanning multiple lines. */
  inBlockString: boolean;
}

const KEYWORDS = new Set([
  "query",
  "mutation",
  "subscription",
  "fragment",
  "on",
  "true",
  "false",
  "null",
  "type",
  "schema",
  "extend",
  "input",
  "enum",
  "scalar",
  "union",
  "interface",
  "implements",
  "directive",
  "repeatable",
  "subscription",
]);

const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/;

/**
 * Minimal GraphQL StreamLanguage so the query editor gets keyword, string,
 * number, comment and variable highlighting without pulling in a full
 * GraphQL parser. Token names are the legacy CodeMirror names that
 * `StreamLanguage` maps onto highlight tags.
 */
export const graphqlLanguage = StreamLanguage.define<GraphqlState>({
  name: "graphql",
  startState: () => ({ inBlockString: false }),
  token(stream, state) {
    if (state.inBlockString) {
      const rest = stream.string.slice(stream.pos);
      const close = rest.indexOf('"""');
      if (close === -1) {
        stream.skipToEnd();
      } else {
        stream.pos += close + 3;
        state.inBlockString = false;
      }
      return "string";
    }

    if (stream.eatSpace()) return null;
    if (stream.eol()) return null;

    // Line comment.
    if (stream.peek() === "#") {
      stream.skipToEnd();
      return "comment";
    }

    // Block string (""" ... """).
    if (stream.match('"""')) {
      const rest = stream.string.slice(stream.pos);
      const close = rest.indexOf('"""');
      if (close === -1) {
        stream.skipToEnd();
        state.inBlockString = true;
      } else {
        stream.pos += close + 3;
      }
      return "string";
    }

    // Regular string.
    if (stream.peek() === '"') {
      stream.next();
      let escaped = false;
      while (!stream.eol()) {
        const ch = stream.next();
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          break;
        }
      }
      return "string";
    }

    // Numbers (including negative and floating point).
    if (stream.match(NUMBER)) return "number";

    // Variables ($name).
    if (stream.eat("$")) {
      stream.eatWhile(/[_0-9A-Za-z]/);
      return "variableName";
    }

    // Directives (@name).
    if (stream.eat("@")) {
      stream.eatWhile(/[_0-9A-Za-z]/);
      return "meta";
    }

    // Names: keywords, type names and field names.
    if (stream.eat(/[_A-Za-z]/)) {
      stream.eatWhile(/[_0-9A-Za-z]/);
      const word = stream.current();
      if (KEYWORDS.has(word)) return "keyword";
      // Names that start uppercase are (by convention) type/fragment names.
      if (/^[A-Z]/.test(word)) return "typeName";
      return "propertyName";
    }

    // Punctuation / operators.
    if (stream.eat(/[{}()[\]:!|&,.~=]/)) return "operator";

    stream.next();
    return null;
  },
});
