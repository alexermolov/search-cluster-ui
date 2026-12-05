import type { HttpResponseData } from "../../../../shared/postman";
import type { PostmanCookie } from "./postmanStorage";

export function cookieDomainMatches(domain: string, hostname: string): boolean {
  const normalizedDomain = domain.toLowerCase().replace(/^\./, "");
  const normalizedHost = hostname.toLowerCase().replace(/\.$/, "");
  return (
    normalizedHost === normalizedDomain ||
    normalizedHost.endsWith(`.${normalizedDomain}`)
  );
}

export function cookiePathMatches(cookiePath: string, requestPath: string): boolean {
  if (!cookiePath.startsWith("/")) return false;
  if (requestPath === cookiePath) return true;
  if (!requestPath.startsWith(cookiePath)) return false;
  if (cookiePath.endsWith("/")) return true;
  return requestPath[cookiePath.length] === "/";
}

export function getRequestCookies(url: string, cookies: PostmanCookie[]): string {
  try {
    const parsed = new URL(url);
    return cookies
      .filter((cookie) => {
        if (cookie.expiresAt !== null && cookie.expiresAt <= Date.now()) {
          return false;
        }
        if (cookie.secure && parsed.protocol !== "https:") return false;
        return (
          cookieDomainMatches(cookie.domain, parsed.hostname) &&
          cookiePathMatches(cookie.path || "/", parsed.pathname || "/")
        );
      })
      .map((cookie) => `${cookie.name}=${cookie.value}`)
      .join("; ");
  } catch {
    return "";
  }
}

export function parseSetCookieHeaders(
  headers: HttpResponseData["headers"],
  requestUrl: string,
  existing: PostmanCookie[],
): PostmanCookie[] {
  let hostname = "";
  try {
    hostname = new URL(requestUrl).hostname;
  } catch {
    return existing;
  }
  let next = existing.filter(
    (cookie) => cookie.expiresAt === null || cookie.expiresAt > Date.now(),
  );
  let changed = next.length !== existing.length;

  for (const header of headers) {
    if (header.key.toLowerCase() !== "set-cookie") continue;
    changed = true;
    const parts = header.value.split(";").map((part) => part.trim());
    const separator = parts[0]?.indexOf("=") ?? -1;
    if (separator <= 0) continue;
    const name = parts[0].slice(0, separator).trim();
    const value = parts[0].slice(separator + 1).trim();
    let domain = hostname;
    let path = "/";
    let expiresAt: number | null = null;
    let secure = false;
    let httpOnly = false;
    let sameSite: PostmanCookie["sameSite"];

    for (const attribute of parts.slice(1)) {
      const equal = attribute.indexOf("=");
      const key = (equal >= 0 ? attribute.slice(0, equal) : attribute)
        .trim()
        .toLowerCase();
      const attributeValue =
        equal >= 0 ? attribute.slice(equal + 1).trim() : "";
      if (key === "domain") domain = attributeValue.replace(/^\./, "");
      if (key === "path" && attributeValue) path = attributeValue;
      if (key === "expires") {
        const timestamp = Date.parse(attributeValue);
        if (Number.isFinite(timestamp)) expiresAt = timestamp;
      }
      if (key === "max-age") {
        const seconds = Number(attributeValue);
        if (Number.isFinite(seconds)) {
          expiresAt =
            seconds <= 0 ? 0 : Date.now() + Math.max(0, seconds) * 1000;
        }
      }
      if (key === "secure") secure = true;
      if (key === "httponly") httpOnly = true;
      if (key === "samesite") {
        const normalized = attributeValue.toLowerCase();
        if (normalized === "strict" || normalized === "lax") {
          sameSite = normalized;
        } else if (normalized === "none") {
          sameSite = "none";
        }
      }
    }

    if (expiresAt !== null && expiresAt <= Date.now()) {
      next = next.filter(
        (cookie) =>
          !(
            cookie.domain === domain &&
            cookie.path === path &&
            cookie.name === name
          ),
      );
      continue;
    }

    const cookie: PostmanCookie = {
      id: `cookie_${domain}_${path}_${name}`,
      domain,
      path,
      name,
      value,
      secure,
      httpOnly,
      expiresAt,
      sameSite,
    };
    next = [
      ...next.filter(
        (entry) =>
          !(
            entry.domain === domain &&
            entry.path === path &&
            entry.name === name
          ),
      ),
      cookie,
    ];
  }
  return changed ? next : existing;
}
