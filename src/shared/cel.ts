/**
 * A small, dependency-free evaluator for the subset of the CEL
 * (Common Expression Language) used by Kafka UI's message filter.
 *
 * Supported syntax:
 *   - literals: 'string', "string", 42, 3.14, true, false, null
 *   - lists: [1, 2, 3]
 *   - identifiers: topic, partition, offset, timestamp, timestampMs, key, value, headers
 *   - operators: ||, &&, ==, !=, <, <=, >, >=, in, +, -, *, /, %, !, ?:
 *   - member/index access: headers['x'], headers.x
 *   - methods: contains, startsWith, endsWith, matches, size, lowerAscii,
 *     upperAscii, keys, containsKey
 *   - functions: size, has, int, double, string, lower, upper
 *
 * Expressions are compiled once and can then be evaluated against many
 * message contexts.
 */

export type CelValue =
  | null
  | boolean
  | number
  | string
  | CelValue[]
  | { [key: string]: CelValue | undefined };

export interface CelContext {
  [name: string]: CelValue | undefined;
}

export type CelPredicate = (context: CelContext) => boolean;

/** Fields exposed to Kafka message filter expressions. */
export const KAFKA_CEL_FIELDS = [
  "topic",
  "partition",
  "offset",
  "timestamp",
  "timestampMs",
  "key",
  "value",
  "headers",
] as const;

/** Anything shaped like a decoded Kafka message. */
export interface KafkaCelMessage {
  topic: string;
  partition: number;
  offset: string;
  timestamp: string | null;
  key: string | null;
  value: string | null;
  headers: Record<string, string | null>;
}

/** Builds the evaluation context for a single Kafka message. */
export function kafkaMessageCelContext(message: KafkaCelMessage): CelContext {
  const timestamp = message.timestamp === null ? null : Number(message.timestamp);
  const normalizedTimestamp =
    timestamp !== null && Number.isFinite(timestamp) ? timestamp : null;
  const offset = Number(message.offset);
  return {
    topic: message.topic,
    partition: message.partition,
    offset: Number.isFinite(offset) ? offset : message.offset,
    timestamp: normalizedTimestamp,
    timestampMs: normalizedTimestamp,
    key: message.key,
    value: message.value,
    headers: { ...message.headers },
  };
}

interface Token {
  type: "number" | "string" | "ident" | "punct";
  value: string;
  position: number;
}

const PUNCTUATORS = [
  "||",
  "&&",
  "==",
  "!=",
  "<=",
  ">=",
  "<",
  ">",
  "!",
  "+",
  "-",
  "*",
  "/",
  "%",
  "(",
  ")",
  "[",
  "]",
  ",",
  ".",
  "?",
  ":",
];

const IDENT_START = /[A-Za-z_]/;
const IDENT_PART = /[A-Za-z0-9_]/;
const DIGIT = /[0-9]/;

function celError(message: string, position?: number): Error {
  return new Error(
    position === undefined ? message : `${message} (at position ${position + 1})`,
  );
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (char === " " || char === "\t" || char === "\n" || char === "\r") {
      index += 1;
      continue;
    }
    if (char === '"' || char === "'") {
      const quote = char;
      let value = "";
      let cursor = index + 1;
      let closed = false;
      while (cursor < source.length) {
        const current = source[cursor];
        if (current === "\\") {
          const escape = source[cursor + 1];
          if (escape === undefined) throw celError("Unterminated string literal", index);
          switch (escape) {
            case "n":
              value += "\n";
              break;
            case "t":
              value += "\t";
              break;
            case "r":
              value += "\r";
              break;
            case "\\":
              value += "\\";
              break;
            case '"':
              value += '"';
              break;
            case "'":
              value += "'";
              break;
            default:
              value += escape;
              break;
          }
          cursor += 2;
          continue;
        }
        if (current === quote) {
          closed = true;
          cursor += 1;
          break;
        }
        value += current;
        cursor += 1;
      }
      if (!closed) throw celError("Unterminated string literal", index);
      tokens.push({ type: "string", value, position: index });
      index = cursor;
      continue;
    }
    if (DIGIT.test(char) || (char === "." && DIGIT.test(source[index + 1] ?? ""))) {
      let cursor = index;
      while (cursor < source.length && DIGIT.test(source[cursor])) cursor += 1;
      if (source[cursor] === ".") {
        cursor += 1;
        while (cursor < source.length && DIGIT.test(source[cursor])) cursor += 1;
      }
      if (source[cursor] === "e" || source[cursor] === "E") {
        cursor += 1;
        if (source[cursor] === "+" || source[cursor] === "-") cursor += 1;
        const exponentStart = cursor;
        while (cursor < source.length && DIGIT.test(source[cursor])) cursor += 1;
        if (cursor === exponentStart) throw celError("Invalid number literal", index);
      }
      tokens.push({ type: "number", value: source.slice(index, cursor), position: index });
      index = cursor;
      continue;
    }
    if (IDENT_START.test(char)) {
      let cursor = index + 1;
      while (cursor < source.length && IDENT_PART.test(source[cursor])) cursor += 1;
      tokens.push({ type: "ident", value: source.slice(index, cursor), position: index });
      index = cursor;
      continue;
    }
    const punctuator = PUNCTUATORS.find((candidate) =>
      source.startsWith(candidate, index),
    );
    if (!punctuator) throw celError(`Unexpected character "${char}"`, index);
    tokens.push({ type: "punct", value: punctuator, position: index });
    index += punctuator.length;
  }
  return tokens;
}

type Ast =
  | { kind: "literal"; value: CelValue }
  | { kind: "ident"; name: string }
  | { kind: "list"; items: Ast[] }
  | { kind: "unary"; op: string; operand: Ast }
  | { kind: "binary"; op: string; left: Ast; right: Ast }
  | { kind: "ternary"; condition: Ast; consequent: Ast; alternate: Ast }
  | { kind: "member"; object: Ast; property: string }
  | { kind: "index"; object: Ast; index: Ast }
  | { kind: "call"; callee: Ast; args: Ast[] };

const GLOBAL_FUNCTIONS = new Set(["size", "has", "int", "double", "string", "lower", "upper"]);

class CelParser {
  private index = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly allowedIdentifiers?: ReadonlySet<string>,
  ) {}

  parse(): Ast {
    if (this.tokens.length === 0) throw celError("Expression is empty");
    const expression = this.parseTernary();
    const next = this.peek();
    if (next) throw celError(`Unexpected token "${next.value}"`, next.position);
    return expression;
  }

  private peek(): Token | undefined {
    return this.tokens[this.index];
  }

  private next(): Token | undefined {
    return this.tokens[this.index++];
  }

  private matchPunct(value: string): boolean {
    const token = this.peek();
    if (token && token.type === "punct" && token.value === value) {
      this.index += 1;
      return true;
    }
    return false;
  }

  private expectPunct(value: string): Token {
    const token = this.next();
    if (!token || token.type !== "punct" || token.value !== value) {
      throw celError(
        `Expected "${value}"${token ? ` but found "${token.value}"` : ""}`,
        token?.position,
      );
    }
    return token;
  }

  private parseTernary(): Ast {
    const condition = this.parseOr();
    if (!this.matchPunct("?")) return condition;
    const consequent = this.parseTernary();
    this.expectPunct(":");
    const alternate = this.parseTernary();
    return { kind: "ternary", condition, consequent, alternate };
  }

  private parseOr(): Ast {
    let left = this.parseAnd();
    while (this.matchPunct("||")) {
      left = { kind: "binary", op: "||", left, right: this.parseAnd() };
    }
    return left;
  }

  private parseAnd(): Ast {
    let left = this.parseEquality();
    while (this.matchPunct("&&")) {
      left = { kind: "binary", op: "&&", left, right: this.parseEquality() };
    }
    return left;
  }

  private parseEquality(): Ast {
    let left = this.parseRelational();
    for (;;) {
      if (this.matchPunct("==")) {
        left = { kind: "binary", op: "==", left, right: this.parseRelational() };
      } else if (this.matchPunct("!=")) {
        left = { kind: "binary", op: "!=", left, right: this.parseRelational() };
      } else {
        return left;
      }
    }
  }

  private parseRelational(): Ast {
    let left = this.parseAdditive();
    for (;;) {
      const token = this.peek();
      if (token && token.type === "punct" && ["<", "<=", ">", ">="].includes(token.value)) {
        this.index += 1;
        left = { kind: "binary", op: token.value, left, right: this.parseAdditive() };
      } else if (token && token.type === "ident" && token.value === "in") {
        this.index += 1;
        left = { kind: "binary", op: "in", left, right: this.parseAdditive() };
      } else {
        return left;
      }
    }
  }

  private parseAdditive(): Ast {
    let left = this.parseMultiplicative();
    for (;;) {
      if (this.matchPunct("+")) {
        left = { kind: "binary", op: "+", left, right: this.parseMultiplicative() };
      } else if (this.matchPunct("-")) {
        left = { kind: "binary", op: "-", left, right: this.parseMultiplicative() };
      } else {
        return left;
      }
    }
  }

  private parseMultiplicative(): Ast {
    let left = this.parseUnary();
    for (;;) {
      if (this.matchPunct("*")) {
        left = { kind: "binary", op: "*", left, right: this.parseUnary() };
      } else if (this.matchPunct("/")) {
        left = { kind: "binary", op: "/", left, right: this.parseUnary() };
      } else if (this.matchPunct("%")) {
        left = { kind: "binary", op: "%", left, right: this.parseUnary() };
      } else {
        return left;
      }
    }
  }

  private parseUnary(): Ast {
    if (this.matchPunct("!")) {
      return { kind: "unary", op: "!", operand: this.parseUnary() };
    }
    if (this.matchPunct("-")) {
      return { kind: "unary", op: "-", operand: this.parseUnary() };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): Ast {
    let expression = this.parsePrimary();
    for (;;) {
      if (this.matchPunct(".")) {
        const property = this.next();
        if (!property || property.type !== "ident") {
          throw celError("Expected a property name after \".\"", property?.position);
        }
        if (this.matchPunct("(")) {
          const args = this.parseArguments();
          expression = { kind: "call", callee: { kind: "member", object: expression, property: property.value }, args };
        } else {
          expression = { kind: "member", object: expression, property: property.value };
        }
        continue;
      }
      if (this.matchPunct("[")) {
        const index = this.parseTernary();
        this.expectPunct("]");
        expression = { kind: "index", object: expression, index };
        continue;
      }
      return expression;
    }
  }

  private parseArguments(): Ast[] {
    if (this.matchPunct(")")) return [];
    const args: Ast[] = [this.parseTernary()];
    while (this.matchPunct(",")) args.push(this.parseTernary());
    this.expectPunct(")");
    return args;
  }

  private parsePrimary(): Ast {
    const token = this.next();
    if (!token) throw celError("Unexpected end of expression");
    if (token.type === "number") {
      return { kind: "literal", value: Number(token.value) };
    }
    if (token.type === "string") {
      return { kind: "literal", value: token.value };
    }
    if (token.type === "ident") {
      if (token.value === "true") return { kind: "literal", value: true };
      if (token.value === "false") return { kind: "literal", value: false };
      if (token.value === "null") return { kind: "literal", value: null };
      if (this.matchPunct("(")) {
        if (!GLOBAL_FUNCTIONS.has(token.value)) {
          throw celError(`Unknown function "${token.value}"`, token.position);
        }
        return { kind: "call", callee: { kind: "ident", name: token.value }, args: this.parseArguments() };
      }
      if (this.allowedIdentifiers && !this.allowedIdentifiers.has(token.value)) {
        const available = [...this.allowedIdentifiers].sort().join(", ");
        throw celError(
          `Unknown identifier "${token.value}". Available: ${available}`,
          token.position,
        );
      }
      return { kind: "ident", name: token.value };
    }
    if (token.type === "punct" && token.value === "(") {
      const expression = this.parseTernary();
      this.expectPunct(")");
      return expression;
    }
    if (token.type === "punct" && token.value === "[") {
      const items: Ast[] = [];
      if (!this.matchPunct("]")) {
        items.push(this.parseTernary());
        while (this.matchPunct(",")) items.push(this.parseTernary());
        this.expectPunct("]");
      }
      return { kind: "list", items };
    }
    throw celError(`Unexpected token "${token.value}"`, token.position);
  }
}

function describe(value: CelValue): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "list";
  return typeof value;
}

function isRecord(value: CelValue): value is { [key: string]: CelValue | undefined } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepEqual(a: CelValue, b: CelValue): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => deepEqual(item, b[index]));
  }
  if (isRecord(a) && isRecord(b)) {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    return (
      aKeys.length === bKeys.length &&
      aKeys.every((key) => deepEqual(a[key] ?? null, b[key] ?? null))
    );
  }
  return false;
}

function truthy(value: CelValue): boolean {
  return value === true;
}

function asText(value: CelValue): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  return null;
}

function callMethod(receiver: CelValue, method: string, args: CelValue[]): CelValue {
  if (receiver === null || receiver === undefined) {
    // Null-safe: methods on missing values behave as "no match".
    switch (method) {
      case "size":
        return 0;
      case "keys":
        return [];
      default:
        return false;
    }
  }
  if (typeof receiver === "string") {
    switch (method) {
      case "contains":
        return args.length === 1 && typeof args[0] === "string" ? receiver.includes(args[0]) : false;
      case "startsWith":
        return args.length === 1 && typeof args[0] === "string" ? receiver.startsWith(args[0]) : false;
      case "endsWith":
        return args.length === 1 && typeof args[0] === "string" ? receiver.endsWith(args[0]) : false;
      case "matches":
        if (args.length !== 1 || typeof args[0] !== "string") return false;
        try {
          return new RegExp(args[0]).test(receiver);
        } catch {
          return false;
        }
      case "size":
        return receiver.length;
      case "lowerAscii":
      case "lower":
        return receiver.toLowerCase();
      case "upperAscii":
      case "upper":
        return receiver.toUpperCase();
      default:
        throw celError(`Unknown method "${method}" for string`);
    }
  }
  if (Array.isArray(receiver)) {
    switch (method) {
      case "size":
        return receiver.length;
      case "contains":
        return args.length === 1 && receiver.some((item) => deepEqual(item, args[0]));
      default:
        throw celError(`Unknown method "${method}" for list`);
    }
  }
  if (isRecord(receiver)) {
    switch (method) {
      case "size":
        return Object.keys(receiver).length;
      case "keys":
        return Object.keys(receiver);
      case "containsKey":
        return args.length === 1 && typeof args[0] === "string"
          ? Object.prototype.hasOwnProperty.call(receiver, args[0])
          : false;
      default:
        throw celError(`Unknown method "${method}" for map`);
    }
  }
  throw celError(`Unknown method "${method}" for ${describe(receiver)}`);
}

function callFunction(name: string, args: CelValue[]): CelValue {
  switch (name) {
    case "size": {
      const value = args[0] ?? null;
      if (typeof value === "string" || Array.isArray(value)) return value.length;
      if (isRecord(value)) return Object.keys(value).length;
      return 0;
    }
    case "has":
      return args[0] !== null && args[0] !== undefined;
    case "int": {
      const value = args[0] ?? null;
      if (typeof value === "number") return Math.trunc(value);
      if (typeof value === "string") {
        const parsed = Number.parseInt(value, 10);
        return Number.isNaN(parsed) ? null : parsed;
      }
      return null;
    }
    case "double": {
      const value = args[0] ?? null;
      if (typeof value === "number") return value;
      if (typeof value === "string") {
        const parsed = Number(value);
        return Number.isNaN(parsed) ? null : parsed;
      }
      return null;
    }
    case "string":
      return asText(args[0] ?? null);
    case "lower": {
      const text = asText(args[0] ?? null);
      return text === null ? null : text.toLowerCase();
    }
    case "upper": {
      const text = asText(args[0] ?? null);
      return text === null ? null : text.toUpperCase();
    }
    default:
      throw celError(`Unknown function "${name}"`);
  }
}

/**
 * Kafka message `key`/`value` arrive as strings. When the text is a JSON
 * object or array, member/index access should reach into the parsed payload so
 * expressions like `value.customer.id` work, while string methods
 * (`value.contains(...)`) keep operating on the raw text.
 */
function coerceJsonValue(value: CelValue): CelValue {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (trimmed.length < 2) return value;
  const first = trimmed[0];
  if (first !== "{" && first !== "[") return value;
  try {
    return JSON.parse(trimmed) as CelValue;
  } catch {
    return value;
  }
}

function evaluate(ast: Ast, context: CelContext): CelValue {
  switch (ast.kind) {
    case "literal":
      return ast.value;
    case "ident":
      if (!(ast.name in context)) {
        throw celError(`Unknown identifier "${ast.name}"`);
      }
      return context[ast.name] ?? null;
    case "list":
      return ast.items.map((item) => evaluate(item, context));
    case "unary": {
      const value = evaluate(ast.operand, context);
      if (ast.op === "!") return !truthy(value);
      if (typeof value !== "number") {
        throw celError(`Operator "-" expects a number, got ${describe(value)}`);
      }
      return -value;
    }
    case "ternary": {
      const condition = evaluate(ast.condition, context);
      return truthy(condition)
        ? evaluate(ast.consequent, context)
        : evaluate(ast.alternate, context);
    }
    case "binary":
      return evaluateBinary(ast.op, ast.left, ast.right, context);
    case "member": {
      const object = coerceJsonValue(evaluate(ast.object, context));
      if (object === null || object === undefined) return null;
      if (isRecord(object)) return object[ast.property] ?? null;
      return null;
    }
    case "index": {
      const object = coerceJsonValue(evaluate(ast.object, context));
      const index = evaluate(ast.index, context);
      if (object === null || object === undefined) return null;
      if (Array.isArray(object) && typeof index === "number") {
        return object[index] ?? null;
      }
      if (isRecord(object)) {
        const key = asText(index);
        return key === null ? null : object[key] ?? null;
      }
      return null;
    }
    case "call": {
      if (ast.callee.kind === "ident") {
        const args = ast.args.map((arg) => evaluate(arg, context));
        return callFunction(ast.callee.name, args);
      }
      if (ast.callee.kind === "member") {
        const receiver = evaluate(ast.callee.object, context);
        const args = ast.args.map((arg) => evaluate(arg, context));
        return callMethod(receiver, ast.callee.property, args);
      }
      throw celError("Only named functions can be called");
    }
  }
}

function evaluateBinary(op: string, leftAst: Ast, rightAst: Ast, context: CelContext): CelValue {
  if (op === "&&") {
    return truthy(evaluate(leftAst, context)) && truthy(evaluate(rightAst, context));
  }
  if (op === "||") {
    return truthy(evaluate(leftAst, context)) || truthy(evaluate(rightAst, context));
  }
  const left = evaluate(leftAst, context);
  const right = evaluate(rightAst, context);
  switch (op) {
    case "==":
      return deepEqual(left, right);
    case "!=":
      return !deepEqual(left, right);
    case "in":
      if (Array.isArray(right)) return right.some((item) => deepEqual(item, left));
      if (isRecord(right)) {
        const key = asText(left);
        return key !== null && Object.prototype.hasOwnProperty.call(right, key);
      }
      throw celError(`Operator "in" expects a list or map, got ${describe(right)}`);
    case "<":
    case "<=":
    case ">":
    case ">=": {
      if (typeof left === "number" && typeof right === "number") {
        return op === "<" ? left < right : op === "<=" ? left <= right : op === ">" ? left > right : left >= right;
      }
      if (typeof left === "string" && typeof right === "string") {
        return op === "<" ? left < right : op === "<=" ? left <= right : op === ">" ? left > right : left >= right;
      }
      throw celError(`Cannot compare ${describe(left)} with ${describe(right)} using "${op}"`);
    }
    case "+":
      if (typeof left === "string" || typeof right === "string") {
        const a = asText(left);
        const b = asText(right);
        if (a === null || b === null) throw celError("Cannot concatenate a non-text value");
        return a + b;
      }
      if (typeof left === "number" && typeof right === "number") return left + right;
      throw celError(`Operator "+" cannot combine ${describe(left)} and ${describe(right)}`);
    case "-":
    case "*":
    case "/":
    case "%": {
      if (typeof left !== "number" || typeof right !== "number") {
        throw celError(`Operator "${op}" expects numbers`);
      }
      switch (op) {
        case "-":
          return left - right;
        case "*":
          return left * right;
        case "/":
          return right === 0 ? null : left / right;
        default:
          return right === 0 ? null : left % right;
      }
    }
    default:
      throw celError(`Unknown operator "${op}"`);
  }
}

export interface CompileCelOptions {
  /** When provided, identifiers outside this set are rejected at compile time. */
  allowedIdentifiers?: readonly string[];
}

/**
 * Parses and validates a CEL expression, returning a predicate that evaluates
 * the expression against a message context. Throws a descriptive error when
 * the expression cannot be parsed.
 */
export function compileCel(
  source: string,
  options: CompileCelOptions = {},
): CelPredicate {
  const tokens = tokenize(source);
  const ast = new CelParser(
    tokens,
    options.allowedIdentifiers ? new Set(options.allowedIdentifiers) : undefined,
  ).parse();
  return (context: CelContext): boolean => {
    try {
      return truthy(evaluate(ast, context));
    } catch {
      return false;
    }
  };
}
