var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/shared/postman.ts
var postman_exports = {};
__export(postman_exports, {
  DEFAULT_HTTP_TIMEOUT_MS: () => DEFAULT_HTTP_TIMEOUT_MS,
  DYNAMIC_VARIABLES: () => DYNAMIC_VARIABLES,
  HTTP_METHODS: () => HTTP_METHODS,
  appendQueryPairs: () => appendQueryPairs,
  base64Encode: () => base64Encode,
  buildRequestBody: () => buildRequestBody,
  buildUrl: () => buildUrl,
  cloneCollectionWithNewIds: () => cloneCollectionWithNewIds,
  cloneNodeWithNewIds: () => cloneNodeWithNewIds,
  collectionContainsNode: () => collectionContainsNode,
  countRequests: () => countRequests,
  createPostmanCollection: () => createPostmanCollection,
  duplicateNode: () => duplicateNode,
  emptyHttpRequest: () => emptyHttpRequest,
  exportPostmanCollection: () => exportPostmanCollection,
  findNode: () => findNode,
  findParentFolders: () => findParentFolders,
  findRequestInCollections: () => findRequestInCollections,
  findRequestItem: () => findRequestItem,
  flattenRequests: () => flattenRequests,
  formatUnresolvedVariables: () => formatUnresolvedVariables,
  insertNode: () => insertNode,
  makeFolder: () => makeFolder,
  makeKeyValue: () => makeKeyValue,
  makeRequestItem: () => makeRequestItem,
  mapRequestItem: () => mapRequestItem,
  moveNode: () => moveNode,
  moveNodeBetweenTrees: () => moveNodeBetweenTrees,
  newPostmanId: () => newPostmanId,
  parsePostmanCollection: () => parsePostmanCollection,
  parseQueryString: () => parseQueryString,
  prepareHttpRequest: () => prepareHttpRequest,
  removeNode: () => removeNode,
  renameNode: () => renameNode,
  resolveHeaders: () => resolveHeaders,
  resolveRequestVariables: () => resolveRequestVariables,
  resolveVariables: () => resolveVariables,
  resolvedUrl: () => resolvedUrl,
  splitUrlQuery: () => splitUrlQuery,
  subtreeContainsId: () => subtreeContainsId
});
module.exports = __toCommonJS(postman_exports);
var DEFAULT_HTTP_TIMEOUT_MS = 3e4;
var HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS"
];
var idSequence = 0;
function newPostmanId(prefix = "pm") {
  idSequence = (idSequence + 1) % 1e6;
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${idSequence.toString(36)}${random}`;
}
function makeKeyValue(key = "", value = "", enabled = true, description) {
  return { id: newPostmanId("kv"), key, value, enabled, description };
}
function emptyHttpRequest() {
  return {
    method: "GET",
    url: "",
    params: [],
    headers: [],
    body: { mode: "none" },
    auth: { mode: "none" },
    settings: { verifyTls: true, timeoutMs: DEFAULT_HTTP_TIMEOUT_MS },
    inheritSettings: true
  };
}
function makeRequestItem(name, request = emptyHttpRequest()) {
  return { id: newPostmanId("req"), kind: "request", name, request };
}
function makeFolder(name, items = []) {
  return {
    id: newPostmanId("fld"),
    kind: "folder",
    name,
    description: "",
    variables: [],
    items
  };
}
function createPostmanCollection(name) {
  const now = Date.now();
  return {
    id: newPostmanId("col"),
    name,
    description: "",
    variables: [],
    auth: { mode: "none" },
    settings: { verifyTls: true, timeoutMs: DEFAULT_HTTP_TIMEOUT_MS },
    items: [],
    createdAt: now,
    updatedAt: now
  };
}
var DYNAMIC_VARIABLES = [
  "$guid",
  "$randomUUID",
  "$timestamp",
  "$isoTimestamp",
  "$randomInt",
  "$randomAlphaNumeric",
  "$randomBoolean",
  "$randomEmail",
  "$randomFirstName",
  "$randomLastName",
  "$randomFullName",
  "$randomUserName",
  "$randomPassword",
  "$randomCity",
  "$randomCountry",
  "$randomStreetAddress",
  "$randomZipCode",
  "$randomPhoneNumber",
  "$randomWord",
  "$randomWords",
  "$randomJobTitle",
  "$randomColor",
  "$randomHexColor",
  "$randomIP",
  "$randomIPV6",
  "$randomUserAgent",
  "$randomCurrencyCode",
  "$randomCurrencyName",
  "$randomPrice",
  "$randomProductName",
  "$randomProductAdjective",
  "$randomProductMaterial",
  "$randomBankAccount",
  "$randomCreditCardMask",
  "$randomDatePast",
  "$randomDateFuture",
  "$randomDateRecent",
  "$randomMonth",
  "$randomAbbreviation"
];
var DYNAMIC_VARIABLE_SET = new Set(DYNAMIC_VARIABLES);
var VARIABLE_PATTERN = /\{\{\s*([^{}]+?)\s*\}\}/g;
var MAX_VARIABLE_DEPTH = 10;
var FIRST_NAMES = [
  "Alex",
  "Jordan",
  "Taylor",
  "Morgan",
  "Casey",
  "Riley",
  "Jamie",
  "Avery",
  "Parker",
  "Quinn"
];
var LAST_NAMES = [
  "Smith",
  "Johnson",
  "Lee",
  "Brown",
  "Garcia",
  "Miller",
  "Davis",
  "Wilson",
  "Moore",
  "Clark"
];
var CITIES = ["Berlin", "Paris", "Tokyo", "Austin", "Toronto", "Lisbon", "Oslo"];
var COUNTRIES = ["Germany", "France", "Japan", "USA", "Canada", "Portugal", "Norway"];
var WORDS = [
  "alpha",
  "bravo",
  "charlie",
  "delta",
  "echo",
  "foxtrot",
  "golf",
  "hotel",
  "india"
];
var COLORS = ["red", "green", "blue", "yellow", "purple", "orange", "teal"];
var MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];
var JOB_TITLES = [
  "Software Engineer",
  "Product Manager",
  "Designer",
  "Data Analyst",
  "Technical Writer"
];
var PRODUCT_ADJECTIVES = ["Small", "Ergonomic", "Rustic", "Sleek", "Handcrafted"];
var PRODUCT_MATERIALS = ["Steel", "Wood", "Cotton", "Plastic", "Granite"];
var PRODUCT_NAMES = ["Chair", "Table", "Lamp", "Keyboard", "Bottle"];
var USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
  "Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0"
];
var CURRENCY_CODES = ["USD", "EUR", "GBP", "JPY", "CHF"];
var CURRENCY_NAMES = ["US Dollar", "Euro", "Pound Sterling", "Yen", "Swiss Franc"];
var ABBREVIATIONS = ["ABC", "XYZ", "API", "HTTP", "JSON"];
function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
function randomItem(items) {
  return items[randomInt(0, items.length - 1)];
}
function randomHex(length) {
  let out = "";
  for (let index = 0; index < length; index += 1) {
    out += randomInt(0, 15).toString(16);
  }
  return out;
}
function randomGuid() {
  const hex = randomHex(32);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `${"89ab"[randomInt(0, 3)]}${hex.slice(17, 20)}`,
    hex.slice(20, 32)
  ].join("-");
}
function randomDateWithin(fromMs, toMs) {
  return new Date(fromMs + Math.random() * (toMs - fromMs)).toISOString();
}
function generateDynamicVariable(name) {
  const now = Date.now();
  switch (name) {
    case "$guid":
    case "$randomUUID":
      return randomGuid();
    case "$timestamp":
      return String(Math.floor(now / 1e3));
    case "$isoTimestamp":
      return new Date(now).toISOString();
    case "$randomInt":
      return String(randomInt(0, 1e3));
    case "$randomAlphaNumeric":
      return "abcdefghijklmnopqrstuvwxyz0123456789"[randomInt(0, 35)];
    case "$randomBoolean":
      return Math.random() < 0.5 ? "true" : "false";
    case "$randomEmail":
      return `${randomItem(FIRST_NAMES).toLowerCase()}.${randomItem(LAST_NAMES).toLowerCase()}${randomInt(1, 99)}@example.com`;
    case "$randomFirstName":
      return randomItem(FIRST_NAMES);
    case "$randomLastName":
      return randomItem(LAST_NAMES);
    case "$randomFullName":
      return `${randomItem(FIRST_NAMES)} ${randomItem(LAST_NAMES)}`;
    case "$randomUserName":
      return `${randomItem(FIRST_NAMES).toLowerCase()}${randomInt(1, 999)}`;
    case "$randomPassword":
      return randomHex(16);
    case "$randomCity":
      return randomItem(CITIES);
    case "$randomCountry":
      return randomItem(COUNTRIES);
    case "$randomStreetAddress":
      return `${randomInt(1, 9999)} ${randomItem(LAST_NAMES)} Street`;
    case "$randomZipCode":
      return String(randomInt(1e4, 99999));
    case "$randomPhoneNumber":
      return `+1${randomInt(200, 999)}${randomInt(100, 999)}${randomInt(1e3, 9999)}`;
    case "$randomWord":
      return randomItem(WORDS);
    case "$randomWords":
      return `${randomItem(WORDS)} ${randomItem(WORDS)} ${randomItem(WORDS)}`;
    case "$randomJobTitle":
      return randomItem(JOB_TITLES);
    case "$randomColor":
      return randomItem(COLORS);
    case "$randomHexColor":
      return `#${randomHex(6)}`;
    case "$randomIP":
      return `${randomInt(1, 255)}.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`;
    case "$randomIPV6":
      return Array.from({ length: 8 }, () => randomHex(4)).join(":");
    case "$randomUserAgent":
      return randomItem(USER_AGENTS);
    case "$randomCurrencyCode":
      return randomItem(CURRENCY_CODES);
    case "$randomCurrencyName":
      return randomItem(CURRENCY_NAMES);
    case "$randomPrice":
      return `${randomInt(1, 999)}.${String(randomInt(0, 99)).padStart(2, "0")}`;
    case "$randomProductName":
      return `${randomItem(PRODUCT_ADJECTIVES)} ${randomItem(PRODUCT_NAMES)}`;
    case "$randomProductAdjective":
      return randomItem(PRODUCT_ADJECTIVES);
    case "$randomProductMaterial":
      return randomItem(PRODUCT_MATERIALS);
    case "$randomBankAccount":
      return String(randomInt(1e7, 99999999));
    case "$randomCreditCardMask":
      return `****${randomInt(1e3, 9999)}`;
    case "$randomDatePast":
      return randomDateWithin(now - 365 * 864e5, now);
    case "$randomDateFuture":
      return randomDateWithin(now, now + 365 * 864e5);
    case "$randomDateRecent":
      return randomDateWithin(now - 864e5, now);
    case "$randomMonth":
      return randomItem(MONTHS);
    case "$randomAbbreviation":
      return randomItem(ABBREVIATIONS);
    default:
      return null;
  }
}
function buildVariableMap(scope) {
  const map = /* @__PURE__ */ new Map();
  const add = (items) => {
    for (const item of items ?? []) {
      const key = item.key.trim();
      if (!item.enabled || key === "") continue;
      map.set(key, item.value);
    }
  };
  add(scope.globals);
  add(scope.collection);
  for (const folder of scope.folders ?? []) add(folder);
  add(scope.environment);
  add(scope.local);
  return map;
}
function expandTemplate(template, map, expandDynamic, unresolved, stack) {
  return template.replace(
    VARIABLE_PATTERN,
    (match, captured) => {
      const name = captured.trim();
      if (name === "") return match;
      if (DYNAMIC_VARIABLE_SET.has(name)) {
        if (!expandDynamic) return match;
        return generateDynamicVariable(name) ?? match;
      }
      const raw = map.get(name);
      if (raw === void 0) {
        unresolved.add(name);
        return match;
      }
      if (stack.has(name) || stack.size >= MAX_VARIABLE_DEPTH) return raw;
      stack.add(name);
      const expanded = expandTemplate(raw, map, expandDynamic, unresolved, stack);
      stack.delete(name);
      return expanded;
    }
  );
}
function resolveVariables(template, scope, options = {}) {
  if (!template.includes("{{")) return { text: template, unresolved: [] };
  const unresolved = /* @__PURE__ */ new Set();
  const text = expandTemplate(
    template,
    buildVariableMap(scope),
    options.dynamic === true,
    unresolved,
    /* @__PURE__ */ new Set()
  );
  return { text, unresolved: [...unresolved] };
}
function resolveRequestVariables(request, scope, options = {}) {
  const unresolved = /* @__PURE__ */ new Set();
  const resolve = (value) => {
    const result = resolveVariables(value, scope, options);
    for (const name of result.unresolved) unresolved.add(name);
    return result.text;
  };
  const resolveItems = (items) => items.map((item) => ({
    ...item,
    key: resolve(item.key),
    value: resolve(item.value)
  }));
  const body = request.body;
  let resolvedBody;
  switch (body.mode) {
    case "none":
      resolvedBody = body;
      break;
    case "raw":
      resolvedBody = { ...body, content: resolve(body.content) };
      break;
    case "urlencoded":
    case "formdata":
      resolvedBody = { ...body, items: resolveItems(body.items) };
      break;
    case "graphql":
      resolvedBody = {
        ...body,
        query: resolve(body.query),
        variables: resolve(body.variables)
      };
      break;
  }
  const auth = request.auth;
  let resolvedAuth;
  switch (auth.mode) {
    case "inherit":
      resolvedAuth = auth;
      break;
    case "none":
      resolvedAuth = auth;
      break;
    case "bearer":
      resolvedAuth = { ...auth, token: resolve(auth.token) };
      break;
    case "basic":
      resolvedAuth = {
        ...auth,
        username: resolve(auth.username),
        password: resolve(auth.password)
      };
      break;
    case "apikey":
      resolvedAuth = {
        ...auth,
        key: resolve(auth.key),
        value: resolve(auth.value)
      };
      break;
  }
  return {
    request: {
      ...request,
      url: resolve(request.url),
      params: resolveItems(request.params),
      headers: resolveItems(request.headers),
      body: resolvedBody,
      auth: resolvedAuth
    },
    unresolved: [...unresolved]
  };
}
function formatUnresolvedVariables(names) {
  return names.map((name) => `{{${name}}}`).join(", ");
}
function countRequests(nodes) {
  let total = 0;
  for (const node of nodes) {
    if (node.kind === "request") total += 1;
    else total += countRequests(node.items);
  }
  return total;
}
function flattenRequests(nodes) {
  const result = [];
  for (const node of nodes) {
    if (node.kind === "request") result.push(node);
    else result.push(...flattenRequests(node.items));
  }
  return result;
}
function findNode(nodes, nodeId) {
  for (const node of nodes) {
    if (node.id === nodeId) return node;
    if (node.kind === "folder") {
      const found = findNode(node.items, nodeId);
      if (found) return found;
    }
  }
  return null;
}
function findRequestItem(nodes, requestId) {
  const node = findNode(nodes, requestId);
  return node?.kind === "request" ? node : null;
}
function findParentFolders(nodes, nodeId, ancestors = []) {
  for (const node of nodes) {
    if (node.id === nodeId) return ancestors;
    if (node.kind === "folder") {
      const found = findParentFolders(node.items, nodeId, [...ancestors, node]);
      if (found) return found;
    }
  }
  return null;
}
function findRequestInCollections(collections, requestId) {
  for (const collection of collections) {
    const item = findRequestItem(collection.items, requestId);
    if (item) return { collection, item };
  }
  return null;
}
function mapRequestItem(nodes, requestId, fn) {
  return nodes.map((node) => {
    if (node.kind === "request") {
      return node.id === requestId ? fn(node) : node;
    }
    return { ...node, items: mapRequestItem(node.items, requestId, fn) };
  });
}
function insertNode(nodes, parentId, node) {
  if (parentId === null) return [...nodes, node];
  return nodes.map((candidate) => {
    if (candidate.kind !== "folder") return candidate;
    if (candidate.id === parentId) {
      return { ...candidate, items: [...candidate.items, node] };
    }
    return { ...candidate, items: insertNode(candidate.items, parentId, node) };
  });
}
function insertNodeAt(nodes, parentId, index, node) {
  if (parentId === null) {
    const next2 = [...nodes];
    next2.splice(Math.max(0, Math.min(index, next2.length)), 0, node);
    return next2;
  }
  let inserted = false;
  const next = nodes.map((candidate) => {
    if (candidate.kind !== "folder") return candidate;
    if (candidate.id === parentId) {
      inserted = true;
      const items2 = [...candidate.items];
      items2.splice(Math.max(0, Math.min(index, items2.length)), 0, node);
      return { ...candidate, items: items2 };
    }
    const items = insertNodeAt(candidate.items, parentId, index, node);
    if (items) {
      inserted = true;
      return { ...candidate, items };
    }
    return candidate;
  });
  return inserted ? next : null;
}
function moveNode(nodes, nodeId, parentId, index) {
  const source = findNode(nodes, nodeId);
  if (!source || source.id === parentId) return null;
  if (parentId !== null) {
    const parent = findNode(nodes, parentId);
    if (!parent || parent.kind !== "folder" || subtreeContainsId(source, parentId)) {
      return null;
    }
  }
  function locate(items, targetId, parent) {
    const foundIndex = items.findIndex((item) => item.id === targetId);
    if (foundIndex >= 0) return { parentId: parent, index: foundIndex };
    for (const item of items) {
      if (item.kind === "folder") {
        const found = locate(item.items, targetId, item.id);
        if (found) return found;
      }
    }
    return null;
  }
  const location = locate(nodes, nodeId, null);
  if (!location) return null;
  const remaining = removeNode(nodes, nodeId);
  const insertionIndex = location.parentId === parentId && location.index < index ? index - 1 : index;
  return insertNodeAt(remaining, parentId, insertionIndex, source);
}
function moveNodeBetweenTrees(sourceNodes, targetNodes, nodeId, parentId, index) {
  const source = findNode(sourceNodes, nodeId);
  if (!source) return null;
  if (parentId !== null && findNode(targetNodes, parentId)?.kind !== "folder") {
    return null;
  }
  const nextTarget = insertNodeAt(targetNodes, parentId, index, source);
  if (!nextTarget) return null;
  return {
    sourceNodes: removeNode(sourceNodes, nodeId),
    targetNodes: nextTarget
  };
}
function cloneNodeWithNewIds(node) {
  const duplicate = cloneNodes([node])[0];
  return { ...duplicate, name: `${duplicate.name} copy` };
}
function duplicateNode(nodes, nodeId) {
  const source = findNode(nodes, nodeId);
  if (!source) return null;
  const duplicate = cloneNodeWithNewIds(source);
  function insertAfter(items) {
    const index = items.findIndex((item) => item.id === nodeId);
    if (index >= 0) {
      const next = [...items];
      next.splice(index + 1, 0, duplicate);
      return next;
    }
    return items.map(
      (item) => item.kind === "folder" ? { ...item, items: insertAfter(item.items) } : item
    );
  }
  return { nodes: insertAfter(nodes), duplicate };
}
function removeNode(nodes, nodeId) {
  return nodes.filter((node) => node.id !== nodeId).map(
    (node) => node.kind === "folder" ? { ...node, items: removeNode(node.items, nodeId) } : node
  );
}
function renameNode(nodes, nodeId, name) {
  return nodes.map((node) => {
    if (node.id === nodeId) return { ...node, name };
    if (node.kind === "folder") {
      return { ...node, items: renameNode(node.items, nodeId, name) };
    }
    return node;
  });
}
function subtreeContainsId(node, targetId) {
  if (node.id === targetId) return true;
  if (node.kind !== "folder") return false;
  return node.items.some((child) => subtreeContainsId(child, targetId));
}
function collectionContainsNode(nodes, containerId, targetId) {
  if (containerId === null) return findNode(nodes, targetId) !== null;
  const container = findNode(nodes, containerId);
  return container !== null && subtreeContainsId(container, targetId);
}
function safeDecode(value) {
  try {
    return decodeURIComponent(value.replace(/\+/g, " "));
  } catch {
    return value;
  }
}
function encodeQueryPart(value) {
  return encodeURIComponent(value).replace(/%7B%7B/gi, "{{").replace(/%7D%7D/gi, "}}");
}
function encodeFormPart(value) {
  return encodeQueryPart(value).replace(/%20/g, "+");
}
function splitUrlQuery(url) {
  const index = url.indexOf("?");
  if (index < 0) return { base: url, query: "" };
  return { base: url.slice(0, index), query: url.slice(index + 1) };
}
function parseQueryString(query) {
  if (!query.trim()) return [];
  return query.split("&").filter((part) => part.length > 0).map((part) => {
    const eq = part.indexOf("=");
    const key = eq >= 0 ? part.slice(0, eq) : part;
    const value = eq >= 0 ? part.slice(eq + 1) : "";
    return makeKeyValue(safeDecode(key), safeDecode(value));
  });
}
function buildUrl(request) {
  const { base, query } = splitUrlQuery(request.url.trim());
  const parts = [];
  if (query) parts.push(query);
  for (const param of request.params) {
    if (!param.enabled || !param.key.trim()) continue;
    parts.push(
      `${encodeQueryPart(param.key.trim())}=${encodeQueryPart(param.value)}`
    );
  }
  return parts.length > 0 ? `${base}?${parts.join("&")}` : base;
}
function appendQueryPairs(url, pairs) {
  if (pairs.length === 0) return url;
  const { base, query } = splitUrlQuery(url);
  const parts = [];
  if (query) parts.push(query);
  for (const [key, value] of pairs) {
    parts.push(`${encodeQueryPart(key)}=${encodeQueryPart(value)}`);
  }
  return parts.length > 0 ? `${base}?${parts.join("&")}` : base;
}
function base64Encode(value) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const bytes = new TextEncoder().encode(value);
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : void 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : void 0;
    out += alphabet[b0 >> 2];
    out += alphabet[(b0 & 3) << 4 | (b1 ?? 0) >> 4];
    out += b1 === void 0 ? "=" : alphabet[(b1 & 15) << 2 | (b2 ?? 0) >> 6];
    out += b2 === void 0 ? "=" : alphabet[b2 & 63];
  }
  return out;
}
var CONTENT_TYPES = {
  json: "application/json",
  text: "text/plain",
  xml: "application/xml",
  html: "text/html"
};
function resolveHeaders(request, options) {
  const headers = request.headers.filter((header) => header.enabled && header.key.trim()).map((header) => [header.key.trim(), header.value]);
  const has = (name) => headers.some(([key]) => key.toLowerCase() === name.toLowerCase());
  const auth = request.auth;
  if (auth.mode === "bearer" && !has("authorization")) {
    headers.push(["Authorization", `Bearer ${auth.token}`]);
  } else if (auth.mode === "basic" && options?.basicAuthHeader !== false && !has("authorization")) {
    headers.push([
      "Authorization",
      `Basic ${base64Encode(`${auth.username}:${auth.password}`)}`
    ]);
  } else if (auth.mode === "apikey" && auth.in === "header" && !has(auth.key)) {
    headers.push([auth.key, auth.value]);
  }
  const addContentType = (value) => {
    if (!has("content-type")) headers.push(["Content-Type", value]);
  };
  const body = request.body;
  if (body.mode === "raw" && body.content !== "") {
    addContentType(CONTENT_TYPES[body.language]);
  } else if (body.mode === "urlencoded") {
    addContentType("application/x-www-form-urlencoded");
  } else if (body.mode === "graphql") {
    addContentType("application/json");
  }
  return headers;
}
function buildRequestBody(request) {
  const body = request.body;
  switch (body.mode) {
    case "none":
      return { kind: "none" };
    case "raw":
      return body.content === "" ? { kind: "none" } : { kind: "text", text: body.content };
    case "urlencoded": {
      const pairs = body.items.filter((item) => item.enabled && item.key.trim()).map(
        (item) => `${encodeFormPart(item.key.trim())}=${encodeFormPart(item.value)}`
      );
      return pairs.length > 0 ? { kind: "text", text: pairs.join("&") } : { kind: "none" };
    }
    case "formdata": {
      const fields = body.items.filter((item) => item.enabled && item.key.trim()).map((item) => ({ key: item.key.trim(), value: item.value }));
      return fields.length > 0 ? { kind: "form", fields } : { kind: "none" };
    }
    case "graphql": {
      let variables = {};
      if (body.variables.trim() !== "") {
        try {
          variables = JSON.parse(body.variables);
        } catch {
          throw new Error("GraphQL variables are not valid JSON");
        }
      }
      return {
        kind: "text",
        text: JSON.stringify({ query: body.query, variables })
      };
    }
  }
}
function prepareHttpRequest(request) {
  let url = buildUrl(request);
  if (request.auth.mode === "apikey" && request.auth.in === "query") {
    url = appendQueryPairs(url, [[request.auth.key, request.auth.value]]);
  }
  const timeout = request.settings?.timeoutMs;
  return {
    method: (request.method || "GET").toUpperCase(),
    url,
    headers: resolveHeaders(request),
    body: buildRequestBody(request),
    verifyTls: request.settings?.verifyTls !== false,
    timeoutMs: typeof timeout === "number" && timeout > 0 ? timeout : DEFAULT_HTTP_TIMEOUT_MS
  };
}
function resolvedUrl(request) {
  return prepareHttpRequest(request).url;
}
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function asString(value, fallback = "") {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return fallback;
}
function asArray(value) {
  return Array.isArray(value) ? value : [];
}
function descriptionText(value) {
  if (typeof value === "string") return value;
  if (isObject(value) && typeof value.content === "string") return value.content;
  return "";
}
function parseKeyValue(raw) {
  if (!isObject(raw)) return null;
  if (typeof raw.key !== "string" && typeof raw.key !== "number") return null;
  return {
    id: newPostmanId("kv"),
    key: asString(raw.key),
    value: asString(raw.value),
    enabled: raw.disabled !== true,
    description: asString(raw.description) || void 0
  };
}
function parseKeyValueArray(raw) {
  return asArray(raw).map(parseKeyValue).filter((item) => item !== null);
}
function parseRequestUrl(raw) {
  let rawUrl = "";
  let queryItems = null;
  if (typeof raw === "string") {
    rawUrl = raw;
  } else if (isObject(raw)) {
    rawUrl = asString(raw.raw);
    if (!rawUrl) {
      const protocol = asString(raw.protocol, "https");
      const host = Array.isArray(raw.host) ? raw.host.map((part) => asString(part)).filter(Boolean).join(".") : asString(raw.host);
      const path = Array.isArray(raw.path) ? raw.path.map((part) => asString(part)).join("/") : asString(raw.path);
      if (host) rawUrl = `${protocol}://${host}${path ? `/${path}` : ""}`;
      else rawUrl = path;
    }
    if (Array.isArray(raw.query)) {
      queryItems = parseKeyValueArray(raw.query);
    }
  }
  const { base, query } = splitUrlQuery(rawUrl);
  let params;
  if (queryItems && queryItems.length > 0) {
    params = queryItems;
  } else if (query) {
    params = parseQueryString(query);
  } else {
    params = [];
  }
  return { url: base, params };
}
function parseRequestBody(raw) {
  if (!isObject(raw)) return { mode: "none" };
  const mode = asString(raw.mode);
  if (mode === "raw") {
    const options = isObject(raw.options) ? raw.options : null;
    const rawOptions = options && isObject(options.raw) ? options.raw : null;
    const language = asString(rawOptions?.language, "text").toLowerCase();
    return {
      mode: "raw",
      content: asString(raw.raw),
      language: language === "json" || language === "xml" || language === "html" ? language : "text"
    };
  }
  if (mode === "urlencoded") {
    return { mode: "urlencoded", items: parseKeyValueArray(raw.urlencoded) };
  }
  if (mode === "formdata") {
    const items = [];
    for (const entry of asArray(raw.formdata)) {
      if (!isObject(entry)) continue;
      if (asString(entry.type) === "file") continue;
      items.push({
        id: newPostmanId("kv"),
        key: asString(entry.key),
        value: asString(entry.value),
        enabled: entry.disabled !== true
      });
    }
    return { mode: "formdata", items };
  }
  if (mode === "graphql") {
    const graphql = isObject(raw.graphql) ? raw.graphql : null;
    const variables = graphql?.variables;
    return {
      mode: "graphql",
      query: asString(graphql?.query),
      variables: typeof variables === "string" ? variables : variables ? JSON.stringify(variables, null, 2) : ""
    };
  }
  return { mode: "none" };
}
function authValue(collection, containerKey, key) {
  const container = isObject(collection) ? collection : null;
  const direct = container?.[key];
  if (typeof direct === "string") return direct;
  const entries = container ? asArray(container[containerKey]) : [];
  for (const entry of entries) {
    if (isObject(entry) && asString(entry.key) === key) {
      return asString(entry.value);
    }
  }
  return "";
}
function parseRequestAuth(raw) {
  if (!isObject(raw)) return { mode: "inherit" };
  switch (asString(raw.type).toLowerCase()) {
    case "noauth":
      return { mode: "none" };
    case "bearer": {
      const token = authValue(raw, "bearer", "token");
      return token === "" ? { mode: "none" } : { mode: "bearer", token };
    }
    case "basic":
      return {
        mode: "basic",
        username: authValue(raw, "basic", "username"),
        password: authValue(raw, "basic", "password")
      };
    case "apikey": {
      const key = authValue(raw, "apikey", "key");
      if (key === "") return { mode: "none" };
      return {
        mode: "apikey",
        key,
        value: authValue(raw, "apikey", "value"),
        in: authValue(raw, "apikey", "in") === "query" ? "query" : "header"
      };
    }
    default:
      return { mode: "inherit" };
  }
}
function parseContainerSettings(raw) {
  if (!isObject(raw)) return void 0;
  const timeoutMs = Number(raw.timeoutMs);
  return {
    verifyTls: raw.verifyTls !== false,
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_HTTP_TIMEOUT_MS
  };
}
function parseEventScripts(rawEvents) {
  let preRequestScript = "";
  let postResponseScript = "";
  for (const event of asArray(rawEvents)) {
    if (!isObject(event) || !isObject(event.script) || event.disabled === true) {
      continue;
    }
    const listen = asString(event.listen).toLowerCase();
    const exec = event.script.exec;
    const source = Array.isArray(exec) ? exec.map((line) => asString(line)).join("\n") : asString(exec);
    if (listen === "prerequest") {
      preRequestScript = [preRequestScript, source].filter(Boolean).join("\n");
    }
    if (listen === "test" || listen === "preresponse" || listen === "postresponse") {
      postResponseScript = [postResponseScript, source].filter(Boolean).join("\n");
    }
  }
  return {
    ...preRequestScript ? { preRequestScript } : {},
    ...postResponseScript ? { postResponseScript } : {}
  };
}
function parseRequest(raw) {
  if (typeof raw === "string") {
    const { url: url2, params: params2 } = parseRequestUrl(raw);
    return { ...emptyHttpRequest(), url: url2, params: params2 };
  }
  if (!isObject(raw)) return null;
  const { url, params } = parseRequestUrl(raw.url);
  return {
    method: asString(raw.method, "GET").toUpperCase() || "GET",
    url,
    params,
    headers: parseKeyValueArray(raw.header),
    body: parseRequestBody(raw.body),
    auth: parseRequestAuth(raw.auth),
    inheritSettings: raw.inheritSettings === true || raw.inheritSettings === void 0 && raw.settings === void 0,
    settings: parseContainerSettings(raw.settings) ?? {
      verifyTls: true,
      timeoutMs: DEFAULT_HTTP_TIMEOUT_MS
    }
  };
}
function parseItems(rawItems) {
  const nodes = [];
  for (const entry of rawItems) {
    if (!isObject(entry)) continue;
    const name = asString(entry.name, "Untitled").trim() || "Untitled";
    const hasFolderItems = Array.isArray(entry.item);
    if (hasFolderItems || entry.request === void 0) {
      nodes.push({
        id: newPostmanId("fld"),
        kind: "folder",
        name,
        description: descriptionText(entry.description),
        ...Array.isArray(entry.variable) ? { variables: parseKeyValueArray(entry.variable) } : {},
        ...entry.auth !== void 0 ? { auth: parseRequestAuth(entry.auth) } : {},
        ...parseContainerSettings(entry.settings) ? { settings: parseContainerSettings(entry.settings) } : {},
        ...parseEventScripts(entry.event),
        items: parseItems(asArray(entry.item))
      });
      continue;
    }
    const request = parseRequest(entry.request);
    if (request) {
      Object.assign(request, parseEventScripts(entry.event));
      nodes.push({
        id: newPostmanId("req"),
        kind: "request",
        name,
        request
      });
    }
  }
  return nodes;
}
function parsePostmanCollection(input) {
  if (!isObject(input)) {
    throw new Error("Not a Postman collection: expected a JSON object");
  }
  const info = isObject(input.info) ? input.info : null;
  if (!info && !Array.isArray(input.item)) {
    throw new Error('Not a Postman collection: missing "info" and "item"');
  }
  const now = Date.now();
  return {
    id: asString(info?._postman_id) || newPostmanId("col"),
    name: asString(info?.name, "Imported collection").trim() || "Imported collection",
    description: descriptionText(info?.description),
    variables: parseKeyValueArray(input.variable),
    ...input.auth !== void 0 ? { auth: parseRequestAuth(input.auth) } : {},
    ...parseContainerSettings(input.settings) ? { settings: parseContainerSettings(input.settings) } : {},
    ...parseEventScripts(input.event),
    items: parseItems(asArray(input.item)),
    createdAt: now,
    updatedAt: now
  };
}
function exportKeyValue(item) {
  return {
    key: item.key,
    value: item.value,
    type: "text",
    ...item.description ? { description: item.description } : {},
    ...item.enabled ? {} : { disabled: true }
  };
}
function exportBody(body) {
  switch (body.mode) {
    case "none":
      return void 0;
    case "raw":
      return {
        mode: "raw",
        raw: body.content,
        options: { raw: { language: body.language } }
      };
    case "urlencoded":
      return {
        mode: "urlencoded",
        urlencoded: body.items.map(exportKeyValue)
      };
    case "formdata":
      return {
        mode: "formdata",
        formdata: body.items.map((item) => ({
          ...exportKeyValue(item),
          type: "text"
        }))
      };
    case "graphql":
      return {
        mode: "graphql",
        graphql: { query: body.query, variables: body.variables }
      };
  }
}
function exportAuth(auth) {
  switch (auth.mode) {
    case "inherit":
      return {};
    case "none":
      return { type: "noauth" };
    case "bearer":
      return {
        type: "bearer",
        bearer: [{ key: "token", value: auth.token, type: "string" }]
      };
    case "basic":
      return {
        type: "basic",
        basic: [
          { key: "username", value: auth.username, type: "string" },
          { key: "password", value: auth.password, type: "string" }
        ]
      };
    case "apikey":
      return {
        type: "apikey",
        apikey: [
          { key: "key", value: auth.key, type: "string" },
          { key: "value", value: auth.value, type: "string" },
          { key: "in", value: auth.in, type: "string" }
        ]
      };
  }
}
function exportRequest(request) {
  const body = exportBody(request.body);
  return {
    method: request.method,
    header: request.headers.map(exportKeyValue),
    url: {
      raw: buildUrl(request),
      query: request.params.map(exportKeyValue)
    },
    ...body ? { body } : {},
    settings: request.settings,
    inheritSettings: request.inheritSettings === true,
    ...request.auth.mode === "inherit" ? {} : { auth: exportAuth(request.auth) }
  };
}
function exportNode(node) {
  if (node.kind === "folder") {
    return {
      name: node.name,
      ...node.description ? { description: node.description } : {},
      ...node.auth && node.auth.mode !== "inherit" ? { auth: exportAuth(node.auth) } : {},
      ...node.variables?.length ? { variable: node.variables.map(exportKeyValue) } : {},
      ...node.settings ? { settings: node.settings } : {},
      ...exportEventScripts(node.preRequestScript, node.postResponseScript),
      item: node.items.map(exportNode)
    };
  }
  const event = exportEventScripts(
    node.request.preRequestScript,
    node.request.postResponseScript
  ).event;
  return {
    name: node.name,
    request: exportRequest(node.request),
    ...event && event.length > 0 ? { event } : {},
    response: []
  };
}
function exportEventScripts(preRequestScript, postResponseScript) {
  const event = [
    ...preRequestScript ? [
      {
        listen: "prerequest",
        script: {
          type: "text/javascript",
          exec: preRequestScript.split("\n")
        }
      }
    ] : [],
    ...postResponseScript ? [
      {
        listen: "test",
        script: {
          type: "text/javascript",
          exec: postResponseScript.split("\n")
        }
      }
    ] : []
  ];
  return event.length > 0 ? { event } : {};
}
function exportPostmanCollection(collection) {
  return {
    info: {
      _postman_id: collection.id,
      name: collection.name,
      ...collection.description ? { description: collection.description } : {},
      schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
    },
    ...collection.auth && collection.auth.mode !== "inherit" ? { auth: exportAuth(collection.auth) } : {},
    ...collection.settings ? { settings: collection.settings } : {},
    ...exportEventScripts(
      collection.preRequestScript,
      collection.postResponseScript
    ),
    item: collection.items.map(exportNode),
    variable: collection.variables.map(exportKeyValue)
  };
}
function cloneKeyValue(item) {
  return { ...item, id: newPostmanId("kv") };
}
function cloneRequest(request) {
  let body;
  switch (request.body.mode) {
    case "none":
    case "raw":
    case "graphql":
      body = { ...request.body };
      break;
    case "urlencoded":
    case "formdata":
      body = {
        ...request.body,
        items: request.body.items.map(cloneKeyValue)
      };
      break;
  }
  return {
    ...request,
    params: request.params.map(cloneKeyValue),
    headers: request.headers.map(cloneKeyValue),
    body,
    auth: { ...request.auth },
    settings: { ...request.settings }
  };
}
function cloneNodes(nodes) {
  return nodes.map((node) => {
    if (node.kind === "folder") {
      return {
        ...node,
        id: newPostmanId("fld"),
        variables: (node.variables ?? []).map(cloneKeyValue),
        items: cloneNodes(node.items)
      };
    }
    return {
      ...node,
      id: newPostmanId("req"),
      request: cloneRequest(node.request)
    };
  });
}
function cloneCollectionWithNewIds(collection) {
  const now = Date.now();
  return {
    ...collection,
    id: newPostmanId("col"),
    variables: collection.variables.map(cloneKeyValue),
    items: cloneNodes(collection.items),
    createdAt: now,
    updatedAt: now
  };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DEFAULT_HTTP_TIMEOUT_MS,
  DYNAMIC_VARIABLES,
  HTTP_METHODS,
  appendQueryPairs,
  base64Encode,
  buildRequestBody,
  buildUrl,
  cloneCollectionWithNewIds,
  cloneNodeWithNewIds,
  collectionContainsNode,
  countRequests,
  createPostmanCollection,
  duplicateNode,
  emptyHttpRequest,
  exportPostmanCollection,
  findNode,
  findParentFolders,
  findRequestInCollections,
  findRequestItem,
  flattenRequests,
  formatUnresolvedVariables,
  insertNode,
  makeFolder,
  makeKeyValue,
  makeRequestItem,
  mapRequestItem,
  moveNode,
  moveNodeBetweenTrees,
  newPostmanId,
  parsePostmanCollection,
  parseQueryString,
  prepareHttpRequest,
  removeNode,
  renameNode,
  resolveHeaders,
  resolveRequestVariables,
  resolveVariables,
  resolvedUrl,
  splitUrlQuery,
  subtreeContainsId
});
