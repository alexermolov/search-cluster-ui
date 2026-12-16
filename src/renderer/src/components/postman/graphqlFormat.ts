/**
 * Minimal GraphQL beautifier for the request body editor.
 *
 * The project intentionally avoids a full GraphQL parser dependency (see
 * `codemirrorGraphql.ts`), so this module tokenizes the document and re-prints
 * the executable definition shapes (operations and fragments) with stable
 * indentation. `{{variable}}` placeholders are treated as opaque values.
 *
 * `formatGraphqlQuery` returns `null` when the text cannot be understood, so
 * callers can keep the original query instead of mangling it.
 */

const MAX_WIDTH = 80;
const INDENT = "  ";
const NAME_START = /[_A-Za-z]/;
const NAME_CONTINUE = /[_0-9A-Za-z]/;
const NUMBER_LITERAL = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/;

type TokenKind =
  | "name"
  | "number"
  | "string"
  | "variable"
  | "directive"
  | "punct"
  | "template"
  | "comment";

interface Token {
  kind: TokenKind;
  value: string;
}

interface GroupEntry {
  comments: string[];
  text: string;
}

class GraphqlFormatError extends Error {}

function indent(depth: number): string {
  return INDENT.repeat(depth);
}

function findBlockStringEnd(text: string, from: number): number {
  let index = from;
  while (index < text.length) {
    if (text.startsWith('\\"""', index)) {
      index += 4;
      continue;
    }
    if (text.startsWith('"""', index)) return index + 3;
    index += 1;
  }
  return -1;
}

function findStringEnd(text: string, from: number): number {
  let index = from;
  while (index < text.length) {
    const char = text[index];
    if (char === "\\") {
      index += 2;
      continue;
    }
    if (char === '"') return index + 1;
    if (char === "\n" || char === "\r") return -1;
    index += 1;
  }
  return -1;
}

function tokenize(text: string): Token[] | null {
  const tokens: Token[] = [];
  let index = 0;

  while (index < text.length) {
    const char = text[index];

    if (
      char === " " ||
      char === "\t" ||
      char === "\n" ||
      char === "\r" ||
      char === ","
    ) {
      index += 1;
      continue;
    }

    if (char === "#") {
      let end = text.indexOf("\n", index);
      if (end === -1) end = text.length;
      tokens.push({ kind: "comment", value: text.slice(index, end).trimEnd() });
      index = end;
      continue;
    }

    if (text.startsWith('"""', index)) {
      const end = findBlockStringEnd(text, index + 3);
      if (end === -1) return null;
      tokens.push({ kind: "string", value: text.slice(index, end) });
      index = end;
      continue;
    }

    if (char === '"') {
      const end = findStringEnd(text, index + 1);
      if (end === -1) return null;
      tokens.push({ kind: "string", value: text.slice(index, end) });
      index = end;
      continue;
    }

    // `{{name}}` placeholders are kept as a single opaque value.
    if (text.startsWith("{{", index)) {
      const end = text.indexOf("}}", index + 2);
      if (end === -1) return null;
      tokens.push({ kind: "template", value: text.slice(index, end + 2) });
      index = end + 2;
      continue;
    }

    const number = NUMBER_LITERAL.exec(text.slice(index));
    if (number !== null) {
      tokens.push({ kind: "number", value: number[0] });
      index += number[0].length;
      continue;
    }

    if (char === "$" || char === "@") {
      let end = index + 1;
      if (end >= text.length || !NAME_START.test(text[end])) return null;
      end += 1;
      while (end < text.length && NAME_CONTINUE.test(text[end])) end += 1;
      tokens.push({
        kind: char === "$" ? "variable" : "directive",
        value: text.slice(index, end),
      });
      index = end;
      continue;
    }

    if (NAME_START.test(char)) {
      let end = index + 1;
      while (end < text.length && NAME_CONTINUE.test(text[end])) end += 1;
      tokens.push({ kind: "name", value: text.slice(index, end) });
      index = end;
      continue;
    }

    if (text.startsWith("...", index)) {
      tokens.push({ kind: "punct", value: "..." });
      index += 3;
      continue;
    }

    if ("{}()[]:!=|&".includes(char)) {
      tokens.push({ kind: "punct", value: char });
      index += 1;
      continue;
    }

    return null;
  }

  return tokens;
}

/**
 * Render a parenthesized/bracketed/braced group. Keeps the compact form when it
 * fits the line budget and there are no comments, otherwise puts every entry on
 * its own line.
 */
function renderGroup(
  open: string,
  close: string,
  depth: number,
  entries: GroupEntry[],
  trailingComments: string[],
  inline: string,
  column: number,
): string {
  const hasComments =
    trailingComments.length > 0 ||
    entries.some((entry) => entry.comments.length > 0);
  const fits =
    indent(depth).length + column + inline.length <= MAX_WIDTH;
  if (!hasComments && fits) return inline;
  const lines: string[] = [];
  for (const entry of entries) {
    for (const comment of entry.comments) {
      lines.push(`${indent(depth + 1)}${comment}`);
    }
    lines.push(`${indent(depth + 1)}${entry.text}`);
  }
  for (const comment of trailingComments) {
    lines.push(`${indent(depth + 1)}${comment}`);
  }
  return `${open}\n${lines.join("\n")}\n${indent(depth)}${close}`;
}

class Formatter {
  private index = 0;
  private leading: string[] = [];

  constructor(private readonly tokens: Token[]) {}

  format(): string {
    const definitions: string[] = [];
    this.collectComments();
    while (!this.done()) {
      definitions.push(this.parseDefinition());
      this.collectComments();
    }
    if (this.leading.length > 0) {
      definitions.push(this.leading.join("\n"));
      this.leading = [];
    }
    return definitions.join("\n\n");
  }

  private done(): boolean {
    return this.index >= this.tokens.length;
  }

  private peek(): Token | undefined {
    return this.tokens[this.index];
  }

  private advance(): Token {
    const token = this.tokens[this.index];
    if (token === undefined) throw new GraphqlFormatError();
    this.index += 1;
    return token;
  }

  private collectComments(): void {
    while (this.peek()?.kind === "comment") {
      this.leading.push(this.advance().value);
    }
  }

  private takeComments(): string[] {
    this.collectComments();
    const comments = this.leading;
    this.leading = [];
    return comments;
  }

  private isPunct(value: string): boolean {
    const token = this.peek();
    return token !== undefined && token.kind === "punct" && token.value === value;
  }

  private expectPunct(value: string): void {
    if (!this.isPunct(value)) throw new GraphqlFormatError();
    this.index += 1;
  }

  private parseName(): string {
    const token = this.peek();
    if (token === undefined || token.kind !== "name") {
      throw new GraphqlFormatError();
    }
    this.index += 1;
    return token.value;
  }

  private parseDefinition(): string {
    const comments = this.takeComments();
    const prefix = comments.length > 0 ? `${comments.join("\n")}\n` : "";

    if (this.isPunct("{")) return prefix + this.parseSelectionSet(0);

    const token = this.peek();
    if (token !== undefined && token.kind === "name") {
      if (
        token.value === "query" ||
        token.value === "mutation" ||
        token.value === "subscription"
      ) {
        this.index += 1;
        let header = token.value;
        if (this.peek()?.kind === "name") header += ` ${this.parseName()}`;
        if (this.isPunct("(")) {
          header += this.parsePropList(0, header.length, () =>
            this.parseVariableDefinition(1),
          );
        }
        header += this.parseDirectives(0, header.length);
        return `${prefix}${header} ${this.parseSelectionSet(0)}`;
      }

      if (token.value === "fragment") {
        this.index += 1;
        const name = this.parseName();
        const on = this.parseName();
        if (on !== "on") throw new GraphqlFormatError();
        let header = `fragment ${name} on ${this.parseName()}`;
        header += this.parseDirectives(0, header.length);
        return `${prefix}${header} ${this.parseSelectionSet(0)}`;
      }
    }

    throw new GraphqlFormatError();
  }

  private parseSelectionSet(depth: number): string {
    this.expectPunct("{");
    const entries: GroupEntry[] = [];
    this.collectComments();
    while (!this.isPunct("}")) {
      if (this.done()) throw new GraphqlFormatError();
      const comments = this.takeComments();
      entries.push({ comments, text: this.parseField(depth + 1) });
      this.collectComments();
    }
    const trailing = this.takeComments();
    this.expectPunct("}");

    if (entries.length === 0 && trailing.length === 0) return "{}";

    const lines: string[] = [];
    for (const entry of entries) {
      for (const comment of entry.comments) {
        lines.push(`${indent(depth + 1)}${comment}`);
      }
      lines.push(`${indent(depth + 1)}${entry.text}`);
    }
    for (const comment of trailing) {
      lines.push(`${indent(depth + 1)}${comment}`);
    }
    return `{\n${lines.join("\n")}\n${indent(depth)}}`;
  }

  private parseField(depth: number): string {
    if (this.isPunct("...")) {
      this.index += 1;
      let header = "...";
      if (this.peek()?.kind === "name") {
        const name = this.parseName();
        header += name === "on" ? ` on ${this.parseName()}` : name;
      }
      header += this.parseDirectives(depth, header.length);
      return `${header} ${this.parseSelectionSet(depth)}`;
    }

    let header = this.parseName();
    if (this.isPunct(":")) {
      this.index += 1;
      header += `: ${this.parseName()}`;
    }
    if (this.isPunct("(")) {
      header += this.parsePropList(depth, header.length, () =>
        this.parseArgument(depth + 1),
      );
    }
    header += this.parseDirectives(depth, header.length);

    if (this.isPunct("{")) {
      return `${header} ${this.parseSelectionSet(depth)}`;
    }
    return header;
  }

  private parsePropList(
    depth: number,
    column: number,
    parseEntry: () => string,
  ): string {
    this.expectPunct("(");
    const entries: GroupEntry[] = [];
    this.collectComments();
    while (!this.isPunct(")")) {
      if (this.done()) throw new GraphqlFormatError();
      const comments = this.takeComments();
      entries.push({ comments, text: parseEntry() });
      this.collectComments();
    }
    const trailing = this.takeComments();
    this.expectPunct(")");
    if (entries.length === 0) return "()";

    const inline = `(${entries.map((entry) => entry.text).join(", ")})`;
    return renderGroup("(", ")", depth, entries, trailing, inline, column);
  }

  private parseArgument(depth: number): string {
    const name = this.parseName();
    this.expectPunct(":");
    const value = this.parseValue(depth, name.length + 2);
    return `${name}: ${value}`;
  }

  private parseVariableDefinition(depth: number): string {
    const token = this.peek();
    if (token === undefined || token.kind !== "variable") {
      throw new GraphqlFormatError();
    }
    this.index += 1;
    this.expectPunct(":");
    let text = `${token.value}: ${this.parseType()}`;
    if (this.isPunct("=")) {
      this.index += 1;
      text += ` = ${this.parseValue(depth + 1, 0)}`;
    }
    text += this.parseDirectives(depth + 1, 0);
    return text;
  }

  private parseType(): string {
    let type: string;
    if (this.isPunct("[")) {
      this.index += 1;
      const inner = this.parseType();
      this.expectPunct("]");
      type = `[${inner}]`;
    } else {
      type = this.parseName();
    }
    if (this.isPunct("!")) {
      this.index += 1;
      type += "!";
    }
    return type;
  }

  private parseDirectives(depth: number, column: number): string {
    let result = "";
    let cursor = column;
    this.collectComments();
    while (this.peek()?.kind === "directive") {
      const token = this.advance();
      result += ` ${token.value}`;
      cursor += 1 + token.value.length;
      if (this.isPunct("(")) {
        const args = this.parsePropList(depth, cursor, () =>
          this.parseArgument(depth + 1),
        );
        result += args;
        cursor += args.length;
      }
      this.collectComments();
    }
    return result;
  }

  private parseValue(depth: number, column: number): string {
    const token = this.peek();
    if (token === undefined) throw new GraphqlFormatError();
    switch (token.kind) {
      case "variable":
      case "number":
      case "string":
      case "name":
      case "template":
        this.index += 1;
        return token.value;
    }
    if (this.isPunct("[")) return this.parseList(depth, column);
    if (this.isPunct("{")) return this.parseObjectValue(depth, column);
    throw new GraphqlFormatError();
  }

  private parseList(depth: number, column: number): string {
    this.expectPunct("[");
    const entries: GroupEntry[] = [];
    this.collectComments();
    while (!this.isPunct("]")) {
      if (this.done()) throw new GraphqlFormatError();
      const comments = this.takeComments();
      entries.push({ comments, text: this.parseValue(depth + 1, 0) });
      this.collectComments();
    }
    const trailing = this.takeComments();
    this.expectPunct("]");
    if (entries.length === 0) return "[]";

    const inline = `[${entries.map((entry) => entry.text).join(", ")}]`;
    return renderGroup("[", "]", depth, entries, trailing, inline, column);
  }

  private parseObjectValue(depth: number, column: number): string {
    this.expectPunct("{");
    const entries: GroupEntry[] = [];
    this.collectComments();
    while (!this.isPunct("}")) {
      if (this.done()) throw new GraphqlFormatError();
      const comments = this.takeComments();
      const name = this.parseName();
      this.expectPunct(":");
      const value = this.parseValue(depth + 1, 0);
      entries.push({ comments, text: `${name}: ${value}` });
      this.collectComments();
    }
    const trailing = this.takeComments();
    this.expectPunct("}");
    if (entries.length === 0) return "{}";

    const inline = `{ ${entries.map((entry) => entry.text).join(", ")} }`;
    return renderGroup("{", "}", depth, entries, trailing, inline, column);
  }
}

/**
 * Re-print a GraphQL document with stable indentation. Returns `null` when the
 * text is not a document this formatter understands.
 */
export function formatGraphqlQuery(text: string): string | null {
  const tokens = tokenize(text);
  if (tokens === null) return null;
  try {
    return new Formatter(tokens).format();
  } catch (error) {
    if (error instanceof GraphqlFormatError) return null;
    throw error;
  }
}
