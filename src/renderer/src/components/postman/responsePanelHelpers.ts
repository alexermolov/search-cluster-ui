import type {
  HttpRequestDef,
  HttpResponseData,
} from "../../../../shared/postman";
import { buildRequestBody } from "../../../../shared/postman";

export type ResponseTab =
  | "body"
  | "headers"
  | "cookies"
  | "request"
  | "tests"
  | "timing"
  | "console";

export interface ResponseCookieView {
  name: string;
  value: string;
  attributes: string;
}

export function responseCookies(
  headers: HttpResponseData["headers"],
): ResponseCookieView[] {
  const result: ResponseCookieView[] = [];
  for (const header of headers) {
    if (header.key.toLowerCase() !== "set-cookie") continue;
    const parts = header.value.split(";").map((part) => part.trim());
    const pair = parts[0] ?? "";
    const separator = pair.indexOf("=");
    const name = separator >= 0 ? pair.slice(0, separator).trim() : pair;
    if (name === "") continue;
    result.push({
      name,
      value: separator >= 0 ? pair.slice(separator + 1).trim() : "",
      attributes: parts.slice(1).join("; "),
    });
  }
  return result;
}

export type RequestBodyView =
  | { kind: "none" }
  | { kind: "text"; text: string }
  | { kind: "fields"; fields: Array<{ key: string; value: string }> };

export function requestBodyView(request: HttpRequestDef): RequestBodyView {
  try {
    const body = buildRequestBody(request);
    if (body.kind === "none") return { kind: "none" };
    if (body.kind === "text") return { kind: "text", text: body.text };
    return { kind: "fields", fields: body.fields };
  } catch {
    return {
      kind: "text",
      text:
        request.body.mode === "graphql"
          ? request.body.query
          : "(unable to render request body)",
    };
  }
}

export function responseExtension(response: HttpResponseData): string {
  const type = response.contentType.toLowerCase();
  if (type.includes("json")) return "json";
  if (type.includes("xml")) return "xml";
  if (type.includes("html")) return "html";
  if (type.includes("csv")) return "csv";
  if (type.includes("javascript")) return "js";
  if (type.includes("yaml")) return "yaml";
  if (type.includes("pdf")) return "pdf";
  if (type.includes("zip")) return "zip";
  if (type.includes("image/png")) return "png";
  if (type.includes("image/jpeg")) return "jpg";
  if (type.includes("image/gif")) return "gif";
  if (type.includes("image/webp")) return "webp";
  if (type.includes("image/svg")) return "svg";
  if (type.startsWith("text/")) return "txt";
  return response.binary ? "bin" : "txt";
}

export function responseFileName(response: HttpResponseData): string {
  let base = "response";
  try {
    const url = new URL(response.finalUrl);
    const last = url.pathname.split("/").filter(Boolean).pop();
    if (last) base = last.replace(/\.[^.]+$/, "") || "response";
  } catch {
    // Fall back to the generic name.
  }
  return `${base}.${responseExtension(response)}`;
}

export function statusClass(status: number): string {
  if (status >= 200 && status < 300) return "ok";
  if (status >= 300 && status < 400) return "redirect";
  return "error";
}
