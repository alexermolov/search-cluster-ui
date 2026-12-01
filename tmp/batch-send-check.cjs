var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// tmp/batch-send-check.ts
var import_avsc2 = __toESM(require("avsc"));
var import_protobufjs = __toESM(require("protobufjs"));

// src/main/kafka.ts
var import_kafkajs = require("kafkajs");
var import_snappyjs = __toESM(require("snappyjs"));

// src/main/batchTemplate.ts
var ALPHANUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
function uuidv4() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === "x" ? r : r & 3 | 8;
    return v.toString(16);
  });
}
function randString(len) {
  let s = "";
  for (let i = 0; i < len; i++) {
    s += ALPHANUM[Math.floor(Math.random() * ALPHANUM.length)];
  }
  return s;
}
function randHex(len) {
  let s = "";
  for (let i = 0; i < len; i++) {
    s += Math.floor(Math.random() * 16).toString(16);
  }
  return s;
}
var FIRST_NAMES = [
  "Alice",
  "Bob",
  "Charlie",
  "Diana",
  "Evan",
  "Fiona",
  "George",
  "Hannah",
  "Ian",
  "Julia",
  "Kevin",
  "Liam",
  "Mia",
  "Noah",
  "Olivia",
  "Paul",
  "Quinn",
  "Rachel",
  "Sam",
  "Tina",
  "Ursula",
  "Victor",
  "Wendy",
  "Xander",
  "Yara",
  "Zack"
];
var LAST_NAMES = [
  "Smith",
  "Jones",
  "Brown",
  "Taylor",
  "Anderson",
  "Thomas",
  "Jackson",
  "White",
  "Harris",
  "Martin",
  "Thompson",
  "Garcia",
  "Martinez",
  "Robinson",
  "Clark"
];
function randName() {
  const f = FIRST_NAMES[Math.floor(Math.random() * FIRST_NAMES.length)];
  const l = LAST_NAMES[Math.floor(Math.random() * LAST_NAMES.length)];
  return `${f} ${l}`;
}
function randEmail() {
  const user = randString(8).toLowerCase();
  const domains = ["gmail.com", "yahoo.com", "outlook.com", "example.com", "mail.com"];
  const d = domains[Math.floor(Math.random() * domains.length)];
  return `${user}@${d}`;
}
function parseArgs(argsStr) {
  if (!argsStr || argsStr.trim() === "") return [];
  const out = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < argsStr.length; i++) {
    const ch = argsStr[i];
    if (!inQuotes && (ch === '"' || ch === "'")) {
      inQuotes = ch;
      continue;
    }
    if (inQuotes && ch === inQuotes) {
      inQuotes = false;
      continue;
    }
    if (!inQuotes && ch === ",") {
      out.push(parseArg(current));
      current = "";
      continue;
    }
    current += ch;
  }
  out.push(parseArg(current));
  return out;
}
function parseArg(t) {
  const trimmed = t.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed === "null") return null;
  if (trimmed === "") return "";
  const n = Number(trimmed);
  if (!Number.isNaN(n) && trimmed !== "") return n;
  return trimmed;
}
function evalExpr(expr, index) {
  const match = expr.match(/^([a-zA-Z_][a-zA-Z0-9_]*)(?:\((.*)\))?$/);
  if (!match) return "${" + expr + "}";
  const [, name, argsRaw] = match;
  const args = argsRaw !== void 0 ? parseArgs(argsRaw) : [];
  switch (name) {
    case "i":
      return index;
    case "uuid":
      return uuidv4();
    case "randInt": {
      const min = args.length > 0 ? Number(args[0]) : 0;
      const max = args.length > 1 ? Number(args[1]) : 100;
      const lo = Math.min(min, max);
      const hi = Math.max(min, max);
      return Math.floor(Math.random() * (hi - lo + 1)) + lo;
    }
    case "randFloat": {
      const min = args.length > 0 ? Number(args[0]) : 0;
      const max = args.length > 1 ? Number(args[1]) : 1;
      const lo = Math.min(min, max);
      const hi = Math.max(min, max);
      return Math.random() * (hi - lo) + lo;
    }
    case "randBool":
      return Math.random() < 0.5;
    case "randString": {
      const len = args.length > 0 ? Number(args[0]) : 10;
      return randString(Math.max(0, Math.floor(len)));
    }
    case "randHex": {
      const len = args.length > 0 ? Number(args[0]) : 8;
      return randHex(Math.max(0, Math.floor(len)));
    }
    case "randEmail":
      return randEmail();
    case "randName":
      return randName();
    case "now":
      return Date.now();
    case "nowIso":
      return (/* @__PURE__ */ new Date()).toISOString();
    case "pick": {
      if (args.length === 0) return "";
      return args[Math.floor(Math.random() * args.length)];
    }
    default:
      return "${" + expr + "}";
  }
}
function applyTemplate(str, index) {
  return str.replace(/\$\{([^}]+)\}/g, (_, expr) => String(evalExpr(expr.trim(), index)));
}
function applyTemplateToValue(value, index) {
  if (typeof value === "string") {
    const fullMatch = value.match(/^\$\{([^}]+)\}$/);
    if (fullMatch) {
      const result = evalExpr(fullMatch[1].trim(), index);
      if (typeof result !== "string") return result;
      return result;
    }
    return value.replace(/\$\{([^}]+)\}/g, (_, expr) => String(evalExpr(expr.trim(), index)));
  }
  if (Array.isArray(value)) {
    return value.map((v) => applyTemplateToValue(v, index));
  }
  if (value !== null && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = applyTemplateToValue(v, index);
    }
    return out;
  }
  return value;
}

// src/main/avro.ts
var import_avsc = __toESM(require("avsc"));
function serializeAvro(schemaJson, data) {
  const type = import_avsc.default.Type.forSchema(JSON.parse(schemaJson));
  return type.toBuffer(data);
}

// src/main/protobuf.ts
var protobuf = __toESM(require("protobufjs"));
function serializeProtobuf(proto, messageName, data) {
  const parsed = protobuf.parse(proto);
  const type = parsed.root.lookupType(messageName);
  const err = type.verify(data);
  if (err) throw new Error(err);
  return type.encode(data).finish();
}

// src/main/thrift.ts
var import_thrift_parser = __toESM(require("thrift-parser"));
function parseThriftIDL(idl) {
  try {
    return (0, import_thrift_parser.default)(idl);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to parse Thrift IDL: ${message}`);
  }
}
var ThriftBinaryWriter = class {
  chunks = [];
  length = 0;
  writeByte(v) {
    const buf = Buffer.allocUnsafe(1);
    buf.writeUInt8(v & 255, 0);
    this.chunks.push(buf);
    this.length += 1;
  }
  writeI16(v) {
    const buf = Buffer.allocUnsafe(2);
    buf.writeInt16BE(v, 0);
    this.chunks.push(buf);
    this.length += 2;
  }
  writeI32(v) {
    const buf = Buffer.allocUnsafe(4);
    buf.writeInt32BE(v, 0);
    this.chunks.push(buf);
    this.length += 4;
  }
  writeI64(v) {
    const buf = Buffer.allocUnsafe(8);
    const big = typeof v === "bigint" ? v : BigInt(v);
    buf.writeBigInt64BE(big, 0);
    this.chunks.push(buf);
    this.length += 8;
  }
  writeDouble(v) {
    const buf = Buffer.allocUnsafe(8);
    buf.writeDoubleBE(v, 0);
    this.chunks.push(buf);
    this.length += 8;
  }
  writeString(v) {
    const bytes = Buffer.from(v, "utf8");
    this.writeI32(bytes.length);
    this.chunks.push(bytes);
    this.length += bytes.length;
  }
  writeBool(v) {
    this.writeByte(v ? 1 : 0);
  }
  finish() {
    return Buffer.concat(this.chunks, this.length);
  }
};
function getTypeId(type, ast) {
  if (typeof type === "string") {
    if (ast.typedef && ast.typedef[type]) {
      return getTypeId(ast.typedef[type].type, ast);
    }
    switch (type) {
      case "bool":
        return 2;
      case "byte":
      case "i8":
        return 3;
      case "double":
        return 4;
      case "i16":
        return 6;
      case "int":
      case "i32":
        return 8;
      case "i64":
        return 10;
      case "string":
      case "binary":
        return 11;
      default:
        if (ast.enum && ast.enum[type]) return 8;
        if (ast.struct && ast.struct[type]) return 12;
        if (ast.exception && ast.exception[type]) return 12;
        if (ast.union && ast.union[type]) return 12;
        throw new Error(`Unknown type: ${type}`);
    }
  }
  switch (type.name) {
    case "list":
      return 15;
    case "set":
      return 14;
    case "map":
      return 13;
    default:
      throw new Error(`Unknown container type: ${type.name}`);
  }
}
function numberValue(value, type) {
  if (typeof value !== "number" && typeof value !== "string" || typeof value === "string" && !value.trim()) {
    throw new Error(`Expected number for ${type}, got ${value}`);
  }
  const num = Number(value);
  if (!Number.isFinite(num)) throw new Error(`Expected finite number for ${type}, got ${value}`);
  return num;
}
function writeValue(writer, value, type, ast) {
  if (typeof type === "string") {
    if (ast.typedef && ast.typedef[type]) {
      writeValue(writer, value, ast.typedef[type].type, ast);
      return;
    }
    switch (type) {
      case "bool": {
        if (typeof value !== "boolean") throw new Error(`Expected boolean, got ${typeof value}`);
        writer.writeBool(value);
        return;
      }
      case "byte":
      case "i8": {
        const num = numberValue(value, type);
        if (!Number.isInteger(num) || num < -128 || num > 127) {
          throw new Error(`Expected a signed 8-bit integer for ${type}, got ${value}`);
        }
        writer.writeByte(num);
        return;
      }
      case "i16": {
        const num = numberValue(value, type);
        if (!Number.isInteger(num) || num < -32768 || num > 32767) {
          throw new Error(`Expected a signed 16-bit integer, got ${value}`);
        }
        writer.writeI16(num);
        return;
      }
      case "int":
      case "i32": {
        const num = numberValue(value, type);
        if (!Number.isInteger(num) || num < -2147483648 || num > 2147483647) {
          throw new Error(`Expected a signed 32-bit integer, got ${value}`);
        }
        writer.writeI32(num);
        return;
      }
      case "i64": {
        if (typeof value === "bigint") {
          writer.writeI64(value);
        } else if (typeof value === "number") {
          if (!Number.isSafeInteger(value)) {
            throw new Error(`Expected a safe integer or decimal string for i64, got ${value}`);
          }
          writer.writeI64(value);
        } else if (typeof value === "string") {
          if (!/^[+-]?\d+$/.test(value)) {
            throw new Error(`Expected a decimal integer string for i64, got ${value}`);
          }
          writer.writeI64(BigInt(value));
        } else {
          throw new Error(`Expected bigint/number/string for i64, got ${typeof value}`);
        }
        return;
      }
      case "double": {
        const num = numberValue(value, type);
        writer.writeDouble(num);
        return;
      }
      case "string":
      case "binary": {
        if (typeof value !== "string") throw new Error(`Expected string, got ${typeof value}`);
        writer.writeString(value);
        return;
      }
      default: {
        if (ast.enum && ast.enum[type]) {
          const enumItem = typeof value === "string" ? ast.enum[type].items.find((item) => item.name === value) : void 0;
          const num = enumItem?.value ?? numberValue(value, `enum ${type}`);
          if (!Number.isInteger(num) || num < -2147483648 || num > 2147483647) {
            throw new Error(`Expected a signed 32-bit integer for enum ${type}, got ${value}`);
          }
          writer.writeI32(num);
          return;
        }
        if (ast.struct && ast.struct[type]) {
          writeStruct(writer, value, type, ast);
          return;
        }
        if (ast.exception && ast.exception[type]) {
          writeStruct(writer, value, type, ast);
          return;
        }
        if (ast.union && ast.union[type]) {
          writeUnion(writer, value, type, ast);
          return;
        }
        throw new Error(`Unknown type: ${type}`);
      }
    }
  }
  switch (type.name) {
    case "list":
    case "set": {
      if (!Array.isArray(value)) throw new Error(`Expected array for ${type.name}, got ${typeof value}`);
      const elemTypeId = getTypeId(type.valueType, ast);
      writer.writeByte(elemTypeId);
      writer.writeI32(value.length);
      for (const item of value) {
        writeValue(writer, item, type.valueType, ast);
      }
      return;
    }
    case "map": {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new Error(`Expected object for map, got ${typeof value}`);
      }
      const entries = Object.entries(value);
      const keyTypeId = getTypeId(type.keyType, ast);
      const valTypeId = getTypeId(type.valueType, ast);
      writer.writeByte(keyTypeId);
      writer.writeByte(valTypeId);
      writer.writeI32(entries.length);
      for (const [k, v] of entries) {
        writeValue(writer, k, type.keyType, ast);
        writeValue(writer, v, type.valueType, ast);
      }
      return;
    }
  }
}
function writeStruct(writer, value, structName, ast) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Expected object for struct ${structName}, got ${typeof value}`);
  }
  const fields = ast.struct?.[structName] ?? ast.exception?.[structName];
  if (!fields) throw new Error(`Unknown struct or exception: ${structName}`);
  const obj = value;
  const sortedFields = [...fields].sort((a, b) => a.id - b.id);
  for (const field of sortedFields) {
    const fieldValue = obj[field.name];
    if (fieldValue === void 0 || fieldValue === null) {
      if (field.option === "required") {
        throw new Error(`Missing required field: ${field.name} in struct ${structName}`);
      }
      continue;
    }
    const typeId = getTypeId(field.type, ast);
    writer.writeByte(typeId);
    writer.writeI16(field.id);
    writeValue(writer, fieldValue, field.type, ast);
  }
  writer.writeByte(0);
}
function writeUnion(writer, value, unionName, ast) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Expected object for union ${unionName}, got ${typeof value}`);
  }
  const fields = ast.union?.[unionName];
  if (!fields) throw new Error(`Unknown union: ${unionName}`);
  const obj = value;
  let written = false;
  for (const field of fields) {
    const fieldValue = obj[field.name];
    if (fieldValue !== void 0 && fieldValue !== null) {
      if (written) {
        throw new Error(`Union ${unionName} must have only one field set, but multiple were provided`);
      }
      const typeId = getTypeId(field.type, ast);
      writer.writeByte(typeId);
      writer.writeI16(field.id);
      writeValue(writer, fieldValue, field.type, ast);
      written = true;
    }
  }
  if (!written) {
    throw new Error(`Union ${unionName} must have exactly one field set`);
  }
  writer.writeByte(0);
}
function serializeThriftBinary(ast, structName, data) {
  const writer = new ThriftBinaryWriter();
  if (ast.union?.[structName]) {
    writeUnion(writer, data, structName, ast);
  } else {
    writeStruct(writer, data, structName, ast);
  }
  return writer.finish();
}
var COMPACT_TRUE = 1;
var COMPACT_FALSE = 2;
function getCompactTypeId(type, ast) {
  if (typeof type === "string") {
    if (ast.typedef?.[type]) return getCompactTypeId(ast.typedef[type].type, ast);
    switch (type) {
      case "bool":
        return COMPACT_TRUE;
      case "byte":
      case "i8":
        return 3;
      case "i16":
        return 4;
      case "int":
      case "i32":
        return 5;
      case "i64":
        return 6;
      case "double":
        return 7;
      case "string":
      case "binary":
        return 8;
      default:
        if (ast.enum?.[type]) return 5;
        if (ast.struct?.[type] || ast.exception?.[type] || ast.union?.[type]) return 12;
        throw new Error(`Unknown type: ${type}`);
    }
  }
  switch (type.name) {
    case "list":
      return 9;
    case "set":
      return 10;
    case "map":
      return 11;
  }
}
function isCompactBoolType(type, ast) {
  if (typeof type !== "string") return false;
  if (type === "bool") return true;
  const typedef = ast.typedef?.[type];
  return typedef ? isCompactBoolType(typedef.type, ast) : false;
}
var ThriftCompactWriter = class {
  chunks = [];
  length = 0;
  writeByte(v) {
    const buf = Buffer.allocUnsafe(1);
    buf.writeUInt8(v & 255, 0);
    this.chunks.push(buf);
    this.length += 1;
  }
  writeVarint(value, maxBytes) {
    const bytes = [];
    let remaining = value;
    while (true) {
      const byte = Number(remaining & 0x7fn);
      remaining >>= 7n;
      if (remaining === 0n) {
        bytes.push(byte);
        break;
      }
      bytes.push(byte | 128);
    }
    if (bytes.length > maxBytes) {
      throw new Error(`Varint exceeds maximum length of ${maxBytes} bytes`);
    }
    const buf = Buffer.from(bytes);
    this.chunks.push(buf);
    this.length += bytes.length;
  }
  writeSignedVarint(value, maxBytes) {
    const encoded = value << 1n ^ value >> 63n;
    this.writeVarint(encoded, maxBytes);
  }
  writeI16(v) {
    this.writeSignedVarint(BigInt(v), 3);
  }
  writeI32(v) {
    this.writeSignedVarint(BigInt(v), 5);
  }
  writeI64(v) {
    this.writeSignedVarint(typeof v === "bigint" ? v : BigInt(v), 10);
  }
  writeDouble(v) {
    const buf = Buffer.allocUnsafe(8);
    buf.writeDoubleLE(v, 0);
    this.chunks.push(buf);
    this.length += 8;
  }
  writeString(v) {
    const bytes = Buffer.from(v, "utf8");
    this.writeVarint(BigInt(bytes.length), 5);
    this.chunks.push(bytes);
    this.length += bytes.length;
  }
  finish() {
    return Buffer.concat(this.chunks, this.length);
  }
};
function writeCompactValue(writer, value, type, ast) {
  if (typeof type === "string") {
    if (ast.typedef && ast.typedef[type]) {
      writeCompactValue(writer, value, ast.typedef[type].type, ast);
      return;
    }
    switch (type) {
      case "bool": {
        if (typeof value !== "boolean") throw new Error(`Expected boolean, got ${typeof value}`);
        writer.writeByte(value ? COMPACT_TRUE : COMPACT_FALSE);
        return;
      }
      case "byte":
      case "i8": {
        const num = numberValue(value, type);
        if (!Number.isInteger(num) || num < -128 || num > 127) {
          throw new Error(`Expected a signed 8-bit integer for ${type}, got ${value}`);
        }
        writer.writeByte(num);
        return;
      }
      case "i16": {
        const num = numberValue(value, type);
        if (!Number.isInteger(num) || num < -32768 || num > 32767) {
          throw new Error(`Expected a signed 16-bit integer, got ${value}`);
        }
        writer.writeI16(num);
        return;
      }
      case "int":
      case "i32": {
        const num = numberValue(value, type);
        if (!Number.isInteger(num) || num < -2147483648 || num > 2147483647) {
          throw new Error(`Expected a signed 32-bit integer, got ${value}`);
        }
        writer.writeI32(num);
        return;
      }
      case "i64": {
        if (typeof value === "bigint") {
          writer.writeI64(value);
        } else if (typeof value === "number") {
          if (!Number.isSafeInteger(value)) {
            throw new Error(`Expected a safe integer or decimal string for i64, got ${value}`);
          }
          writer.writeI64(value);
        } else if (typeof value === "string") {
          if (!/^[+-]?\d+$/.test(value)) {
            throw new Error(`Expected a decimal integer string for i64, got ${value}`);
          }
          writer.writeI64(BigInt(value));
        } else {
          throw new Error(`Expected bigint/number/string for i64, got ${typeof value}`);
        }
        return;
      }
      case "double": {
        const num = numberValue(value, type);
        writer.writeDouble(num);
        return;
      }
      case "string":
      case "binary": {
        if (typeof value !== "string") throw new Error(`Expected string, got ${typeof value}`);
        writer.writeString(value);
        return;
      }
      default: {
        if (ast.enum && ast.enum[type]) {
          const enumItem = typeof value === "string" ? ast.enum[type].items.find((item) => item.name === value) : void 0;
          const num = enumItem?.value ?? numberValue(value, `enum ${type}`);
          if (!Number.isInteger(num) || num < -2147483648 || num > 2147483647) {
            throw new Error(`Expected a signed 32-bit integer for enum ${type}, got ${value}`);
          }
          writer.writeI32(num);
          return;
        }
        if (ast.struct && ast.struct[type]) {
          writeCompactStruct(writer, value, type, ast);
          return;
        }
        if (ast.exception && ast.exception[type]) {
          writeCompactStruct(writer, value, type, ast);
          return;
        }
        if (ast.union && ast.union[type]) {
          writeCompactUnion(writer, value, type, ast);
          return;
        }
        throw new Error(`Unknown type: ${type}`);
      }
    }
  }
  switch (type.name) {
    case "list":
    case "set": {
      if (!Array.isArray(value)) throw new Error(`Expected array for ${type.name}, got ${typeof value}`);
      const itemTypeId = getCompactTypeId(type.valueType, ast);
      if (value.length < 15) {
        writer.writeByte(value.length << 4 | itemTypeId);
      } else {
        writer.writeByte(15 << 4 | itemTypeId);
        writer.writeVarint(BigInt(value.length), 5);
      }
      for (const item of value) {
        writeCompactValue(writer, item, type.valueType, ast);
      }
      return;
    }
    case "map": {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new Error(`Expected object for map, got ${typeof value}`);
      }
      const entries = Object.entries(value);
      writer.writeVarint(BigInt(entries.length), 5);
      if (entries.length === 0) return;
      const keyTypeId = getCompactTypeId(type.keyType, ast);
      const valTypeId = getCompactTypeId(type.valueType, ast);
      writer.writeByte(keyTypeId << 4 | valTypeId);
      for (const [k, v] of entries) {
        writeCompactValue(writer, k, type.keyType, ast);
        writeCompactValue(writer, v, type.valueType, ast);
      }
      return;
    }
  }
}
function writeCompactStruct(writer, value, structName, ast) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Expected object for struct ${structName}, got ${typeof value}`);
  }
  const fields = ast.struct?.[structName] ?? ast.exception?.[structName];
  if (!fields) throw new Error(`Unknown struct or exception: ${structName}`);
  const obj = value;
  const sortedFields = [...fields].sort((a, b) => a.id - b.id);
  let previousFieldId = 0;
  for (const field of sortedFields) {
    const fieldValue = obj[field.name];
    if (fieldValue === void 0 || fieldValue === null) {
      if (field.option === "required") {
        throw new Error(`Missing required field: ${field.name} in struct ${structName}`);
      }
      continue;
    }
    const typeId = getCompactTypeId(field.type, ast);
    const delta = field.id - previousFieldId;
    if (isCompactBoolType(field.type, ast)) {
      if (typeof fieldValue !== "boolean") {
        throw new Error(`Expected boolean for field ${field.name}, got ${typeof fieldValue}`);
      }
      const boolType = fieldValue ? COMPACT_TRUE : COMPACT_FALSE;
      if (delta >= 1 && delta <= 15) {
        writer.writeByte(delta << 4 | boolType);
      } else {
        writer.writeByte(boolType);
        writer.writeSignedVarint(BigInt(delta), 3);
      }
    } else {
      if (delta >= 1 && delta <= 15) {
        writer.writeByte(delta << 4 | typeId);
      } else {
        writer.writeByte(typeId);
        writer.writeSignedVarint(BigInt(delta), 3);
      }
      writeCompactValue(writer, fieldValue, field.type, ast);
    }
    previousFieldId = field.id;
  }
  writer.writeByte(0);
}
function writeCompactUnion(writer, value, unionName, ast) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Expected object for union ${unionName}, got ${typeof value}`);
  }
  const fields = ast.union?.[unionName];
  if (!fields) throw new Error(`Unknown union: ${unionName}`);
  const obj = value;
  let written = false;
  let previousFieldId = 0;
  for (const field of fields) {
    const fieldValue = obj[field.name];
    if (fieldValue !== void 0 && fieldValue !== null) {
      if (written) {
        throw new Error(`Union ${unionName} must have only one field set, but multiple were provided`);
      }
      const typeId = getCompactTypeId(field.type, ast);
      const delta = field.id - previousFieldId;
      if (isCompactBoolType(field.type, ast)) {
        if (typeof fieldValue !== "boolean") {
          throw new Error(`Expected boolean for field ${field.name}, got ${typeof fieldValue}`);
        }
        const boolType = fieldValue ? COMPACT_TRUE : COMPACT_FALSE;
        if (delta >= 1 && delta <= 15) {
          writer.writeByte(delta << 4 | boolType);
        } else {
          writer.writeByte(boolType);
          writer.writeSignedVarint(BigInt(delta), 3);
        }
      } else {
        if (delta >= 1 && delta <= 15) {
          writer.writeByte(delta << 4 | typeId);
        } else {
          writer.writeByte(typeId);
          writer.writeSignedVarint(BigInt(delta), 3);
        }
        writeCompactValue(writer, fieldValue, field.type, ast);
      }
      written = true;
      previousFieldId = field.id;
    }
  }
  if (!written) {
    throw new Error(`Union ${unionName} must have exactly one field set`);
  }
  writer.writeByte(0);
}
function serializeThriftCompact(ast, structName, data) {
  const writer = new ThriftCompactWriter();
  if (ast.union?.[structName]) {
    writeCompactUnion(writer, data, structName, ast);
  } else {
    writeCompactStruct(writer, data, structName, ast);
  }
  return writer.finish();
}

// src/main/kafka.ts
import_kafkajs.CompressionCodecs[import_kafkajs.CompressionTypes.Snappy] = () => ({
  compress: async (encoder) => Buffer.from(import_snappyjs.default.compress(encoder.buffer)),
  decompress: async (buffer) => Buffer.from(import_snappyjs.default.uncompress(buffer))
});
async function buildMessageValue(value, format, thrift, avro3, protobuf3) {
  if (format === "base64") {
    if (!value.trim()) throw new Error("Message value is required");
    try {
      return Buffer.from(value.trim(), "base64");
    } catch {
      throw new Error("Message value must be valid Base64");
    }
  }
  if (format === "hex") {
    if (!value.trim()) throw new Error("Message value is required");
    const hex = value.trim().replace(/\s+/g, "");
    if (hex.length % 2 !== 0) throw new Error("Hex value must have an even number of digits");
    if (!/^[0-9a-fA-F]+$/.test(hex)) throw new Error("Message value must be valid hex");
    try {
      return Buffer.from(hex, "hex");
    } catch {
      throw new Error("Message value must be valid hex");
    }
  }
  if (format === "thrift") {
    if (!thrift?.idl.trim()) throw new Error("Thrift IDL is required");
    if (!thrift.structName) throw new Error("Thrift struct name is required");
    let ast;
    try {
      ast = parseThriftIDL(thrift.idl);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(`Invalid Thrift IDL: ${msg}`);
    }
    let data;
    try {
      data = JSON.parse(value);
    } catch {
      throw new Error("Message value must be valid JSON for Thrift serialization");
    }
    try {
      return thrift.protocol === "compact" ? serializeThriftCompact(ast, thrift.structName, data) : serializeThriftBinary(ast, thrift.structName, data);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(`Thrift serialization failed: ${msg}`);
    }
  }
  if (format === "avro") {
    if (!avro3?.schema.trim()) throw new Error("Avro schema is required");
    let data;
    try {
      data = JSON.parse(value);
    } catch {
      throw new Error("Message value must be valid JSON for Avro serialization");
    }
    try {
      return serializeAvro(avro3.schema, data);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(`Avro serialization failed: ${msg}`);
    }
  }
  if (format === "protobuf") {
    if (!protobuf3?.proto.trim()) throw new Error("Protobuf proto is required");
    if (!protobuf3.messageName) throw new Error("Protobuf message name is required");
    let data;
    try {
      data = JSON.parse(value);
    } catch {
      throw new Error("Message value must be valid JSON for Protobuf serialization");
    }
    try {
      return serializeProtobuf(protobuf3.proto, protobuf3.messageName, data);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(`Protobuf serialization failed: ${msg}`);
    }
  }
  return value;
}
async function produceKafkaBatch(cache, config2, input) {
  if (!input.topic.trim()) throw new Error("A Kafka topic is required");
  if (!input.value) throw new Error("A message value is required");
  if (input.count <= 0) throw new Error("Event count must be greater than 0");
  if (input.threads <= 0) throw new Error("Threads must be greater than 0");
  if (input.batchSize <= 0) throw new Error("Batch size must be greater than 0");
  const valueHasVariable = /\$\{[^}]+\}/.test(input.value);
  const thriftAst = input.format === "thrift" && input.thrift ? parseThriftIDL(input.thrift.idl) : null;
  let cachedValue;
  if (!valueHasVariable) {
    cachedValue = await buildMessageValue(input.value, input.format, input.thrift, input.avro, input.protobuf);
  }
  const encode = (rawValue, idx) => {
    if (cachedValue !== void 0) return cachedValue;
    if (input.format === "json") {
      const parsed = JSON.parse(rawValue);
      const templated = applyTemplateToValue(parsed, idx);
      return JSON.stringify(templated);
    }
    if (thriftAst && input.thrift) {
      const parsed = JSON.parse(rawValue);
      const templated = applyTemplateToValue(parsed, idx);
      return input.thrift.protocol === "compact" ? serializeThriftCompact(thriftAst, input.thrift.structName, templated) : serializeThriftBinary(thriftAst, input.thrift.structName, templated);
    }
    if (input.format === "avro" && input.avro) {
      const parsed = JSON.parse(rawValue);
      const templated = applyTemplateToValue(parsed, idx);
      return serializeAvro(input.avro.schema, templated);
    }
    if (input.format === "protobuf" && input.protobuf) {
      const parsed = JSON.parse(rawValue);
      const templated = applyTemplateToValue(parsed, idx);
      return serializeProtobuf(input.protobuf.proto, input.protobuf.messageName, templated);
    }
    if (input.format === "base64") {
      const templated = applyTemplate(rawValue, idx).replace(/\s+/g, "");
      if (!templated) throw new Error("Message value is required");
      return Buffer.from(templated, "base64");
    }
    if (input.format === "hex") {
      const hex = applyTemplate(rawValue, idx).trim().replace(/\s+/g, "");
      if (!hex) throw new Error("Message value is required");
      if (hex.length % 2 !== 0) throw new Error("Hex value must have an even number of digits");
      if (!/^[0-9a-fA-F]+$/.test(hex)) throw new Error("Message value must be valid hex");
      return Buffer.from(hex, "hex");
    }
    return applyTemplate(rawValue, idx);
  };
  const client = cache.get(config2);
  const { topic, count, threads, batchSize, key, headers } = input;
  const startTime = Date.now();
  const totalBatches = Math.ceil(count / batchSize);
  const worker = async (workerId) => {
    let wSent = 0;
    let wFailed = 0;
    const wErrors = [];
    for (let batchId = workerId; batchId < totalBatches; batchId += threads) {
      const start = batchId * batchSize;
      const end = Math.min(start + batchSize, count);
      const messages = [];
      for (let i = start; i < end; i++) {
        const idx = i + 1;
        const value = encode(input.value, idx);
        const finalKey = key ? applyTemplate(key, idx) : void 0;
        const finalHeaders = headers ? Object.fromEntries(
          Object.entries(headers).map(([k, v]) => [applyTemplate(k, idx), applyTemplate(v, idx)])
        ) : void 0;
        messages.push({ ...finalKey !== void 0 ? { key: finalKey } : {}, value, ...finalHeaders !== void 0 ? { headers: finalHeaders } : {} });
      }
      try {
        await client.send({ topic: topic.trim(), messages });
        wSent += messages.length;
      } catch (err) {
        wFailed += messages.length;
        wErrors.push(String(err));
      }
    }
    return { sent: wSent, failed: wFailed, errors: wErrors };
  };
  const results = await Promise.all(Array.from({ length: threads }, (_, i) => worker(i)));
  const sent = results.reduce((sum, r) => sum + r.sent, 0);
  const failed2 = results.reduce((sum, r) => sum + r.failed, 0);
  const errors = results.flatMap((r) => r.errors);
  return { sent, failed: failed2, errors, tookMs: Date.now() - startTime };
}

// tmp/batch-send-check.ts
function makeCache(handler) {
  const sent = [];
  const cache = {
    get: () => ({
      send: async (record) => {
        sent.push(record);
        if (handler) handler(record, sent.length - 1);
      }
    })
  };
  return { cache, sent };
}
var config = { id: "test-conn" };
var passed = 0;
var failed = 0;
function check(name, cond, detail) {
  if (cond) {
    passed++;
    console.log(`PASS  ${name}`);
  } else {
    failed++;
    console.log(`FAIL  ${name}${detail !== void 0 ? ` :: ${JSON.stringify(detail)}` : ""}`);
  }
}
function allMessages(sent) {
  return sent.flatMap((r) => r.messages);
}
async function main() {
  {
    const { cache, sent } = makeCache();
    const res = await produceKafkaBatch(cache, config, {
      topic: "t1",
      key: "k-${i}",
      value: "v-${i}",
      format: "raw",
      count: 10,
      threads: 4,
      batchSize: 3,
      headers: { "h-${i}": "val-${i}" }
    });
    const messages = allMessages(sent);
    check("raw: sent count == 10", res.sent === 10 && res.failed === 0, res);
    check("raw: total messages == 10", messages.length === 10, messages.length);
    check("raw: batch count == ceil(10/3) == 4", sent.length === 4, sent.length);
    check("raw: no batch exceeds batchSize", sent.every((r) => r.messages.length <= 3));
    const values = new Set(messages.map((m) => m.value));
    const expected = new Set(Array.from({ length: 10 }, (_, i) => `v-${i + 1}`));
    check(
      "raw: each index 1..10 appears once",
      values.size === expected.size && [...expected].every((v) => values.has(v)),
      [...values]
    );
    check(
      "raw: key templated per message",
      messages.every((m) => typeof m.key === "string" && /^k-\d+$/.test(m.key))
    );
    check(
      "raw: headers templated per message",
      messages.every((m) => {
        const entries = Object.entries(m.headers ?? {});
        return entries.length === 1 && /^h-\d+$/.test(entries[0][0]) && entries[0][1] === entries[0][0].replace(/^h-/, "val-");
      }),
      messages[0]?.headers
    );
  }
  {
    const { cache, sent } = makeCache();
    const res = await produceKafkaBatch(cache, config, {
      topic: "t2",
      key: null,
      value: '{"id":"${i}","name":"User ${i}","active":"${randBool}"}',
      format: "json",
      count: 5,
      threads: 2,
      batchSize: 2
    });
    const parsed = allMessages(sent).map((m) => JSON.parse(String(m.value)));
    check("json: sent count == 5", res.sent === 5, res);
    check(
      "json: id is a number 1..5",
      parsed.every((p) => typeof p.id === "number") && new Set(parsed.map((p) => p.id)).size === 5,
      parsed.map((p) => p.id)
    );
    check(
      "json: partial string stays string",
      parsed.every((p) => typeof p.name === "string" && /^User \d+$/.test(p.name))
    );
    check(
      "json: boolean type preserved",
      parsed.every((p) => typeof p.active === "boolean"),
      parsed.map((p) => typeof p.active)
    );
  }
  {
    const schema = JSON.stringify({
      type: "record",
      name: "T",
      fields: [
        { name: "id", type: "int" },
        { name: "name", type: "string" }
      ]
    });
    const { cache, sent } = makeCache();
    const res = await produceKafkaBatch(cache, config, {
      topic: "t3",
      key: null,
      value: '{"id":"${i}","name":"n-${i}"}',
      format: "avro",
      avro: { schema },
      count: 3,
      threads: 1,
      batchSize: 3
    });
    const type = import_avsc2.default.Type.forSchema(JSON.parse(schema));
    const decoded = allMessages(sent).map((m) => type.fromBuffer(m.value));
    check("avro: sent count == 3", res.sent === 3, res);
    check(
      "avro: payload decodes with templated values",
      decoded.map((d) => d.id).join(",") === "1,2,3" && decoded.map((d) => d.name).join(",") === "n-1,n-2,n-3",
      decoded
    );
  }
  {
    const proto = 'syntax="proto3"; message T { int32 id = 1; string name = 2; }';
    const { cache, sent } = makeCache();
    const res = await produceKafkaBatch(cache, config, {
      topic: "t4",
      key: null,
      value: '{"id":"${i}","name":"n-${i}"}',
      format: "protobuf",
      protobuf: { proto, messageName: "T" },
      count: 3,
      threads: 1,
      batchSize: 3
    });
    const root = import_protobufjs.default.parse(proto).root;
    const T = root.lookupType("T");
    const decoded = allMessages(sent).map((m) => T.decode(m.value));
    check("protobuf: sent count == 3", res.sent === 3, res);
    check(
      "protobuf: payload decodes with templated values",
      decoded.map((d) => d.id).join(",") === "1,2,3",
      decoded.map((d) => d.id)
    );
  }
  {
    const { cache } = makeCache((_r, index) => {
      if (index === 1) throw new Error("boom");
    });
    const res = await produceKafkaBatch(cache, config, {
      topic: "t5",
      key: null,
      value: "v-${i}",
      format: "raw",
      count: 10,
      threads: 1,
      batchSize: 3
    });
    check("failure: sent == 7", res.sent === 7, res);
    check("failure: failed == 3", res.failed === 3, res);
    check("failure: one error captured", res.errors.length === 1 && /boom/.test(res.errors[0]), res.errors);
  }
  {
    const { cache, sent } = makeCache();
    const res = await produceKafkaBatch(cache, config, {
      topic: "t6",
      key: null,
      value: Buffer.from("hello").toString("base64"),
      format: "base64",
      count: 2,
      threads: 1,
      batchSize: 2
    });
    const messages = allMessages(sent);
    check("base64: sent count == 2", res.sent === 2, res);
    check(
      "base64: value is decoded Buffer",
      messages.every((m) => Buffer.isBuffer(m.value) && m.value.toString() === "hello")
    );
  }
  {
    const { cache, sent } = makeCache();
    const res = await produceKafkaBatch(cache, config, {
      topic: "t6h",
      key: null,
      value: "68656c6c6f",
      format: "hex",
      count: 2,
      threads: 1,
      batchSize: 2
    });
    const messages = allMessages(sent);
    check("hex: sent count == 2", res.sent === 2, res);
    check(
      "hex: value is decoded Buffer",
      messages.every((m) => Buffer.isBuffer(m.value) && m.value.toString() === "hello")
    );
  }
  {
    const { cache, sent } = makeCache();
    const res = await produceKafkaBatch(cache, config, {
      topic: "t7",
      key: null,
      value: "${i}",
      format: "base64",
      count: 2,
      threads: 1,
      batchSize: 2
    });
    const messages = allMessages(sent);
    check(
      "base64+vars: value stays Buffer (template applied before encoding)",
      messages.every((m) => Buffer.isBuffer(m.value)),
      { sent: res.sent, types: messages.map((m) => typeof m.value) }
    );
  }
  {
    const { cache, sent } = makeCache();
    await produceKafkaBatch(cache, config, {
      topic: "t7b",
      key: "k-${i}",
      value: Buffer.from("hello").toString("base64"),
      format: "base64",
      count: 2,
      threads: 1,
      batchSize: 2
    });
    const messages = allMessages(sent);
    check(
      "base64+keyvar: value still decoded Buffer",
      messages.every((m) => Buffer.isBuffer(m.value)),
      { types: messages.map((m) => typeof m.value) }
    );
  }
  {
    const { cache, sent } = makeCache();
    await produceKafkaBatch(cache, config, {
      topic: "t7c",
      key: null,
      value: "68656c6c6f",
      format: "hex",
      count: 2,
      threads: 1,
      batchSize: 2,
      headers: { "X-N": "${i}" }
    });
    const messages = allMessages(sent);
    check(
      "hex+headervar: value still decoded Buffer",
      messages.every((m) => Buffer.isBuffer(m.value)),
      { types: messages.map((m) => typeof m.value) }
    );
  }
  {
    const { cache } = makeCache();
    const expectThrow = async (name, input, re) => {
      try {
        await produceKafkaBatch(cache, config, input);
        check(name, false, "did not throw");
      } catch (e) {
        check(name, re.test(String(e.message)), String(e.message));
      }
    };
    const base = { topic: "t", key: null, value: "v", format: "raw", count: 1, threads: 1, batchSize: 1 };
    await expectThrow("validation: empty topic", { ...base, topic: "  " }, /topic is required/);
    await expectThrow("validation: empty value", { ...base, value: "" }, /value is required/);
    await expectThrow("validation: count 0", { ...base, count: 0 }, /count must be greater than 0/);
    await expectThrow("validation: threads 0", { ...base, threads: 0 }, /Threads must be greater than 0/);
    await expectThrow("validation: batchSize 0", { ...base, batchSize: 0 }, /Batch size must be greater than 0/);
  }
  console.log(`
${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}
main().catch((e) => {
  console.error("HARNESS ERROR", e);
  process.exitCode = 2;
});
