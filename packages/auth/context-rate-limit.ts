import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { forwardAuthCookies } from "./cookie-transport";

/** Mirrors Better Auth's signed cookie format: encodeURIComponent(`${token}.${base64 HMAC-SHA256}`). */
function hasValidSessionSignature(cookie: string, secret: string): boolean {
  let value: string;
  try {
    value = decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1));
  } catch {
    return false;
  }
  const separator = value.lastIndexOf(".");
  if (separator < 1) {
    return false;
  }
  const signature = Buffer.from(value.slice(separator + 1), "base64");
  const expected = createHmac("sha256", secret)
    .update(value.slice(0, separator))
    .digest();
  return (
    signature.length === expected.length && timingSafeEqual(signature, expected)
  );
}

/** Signed session hashes isolate authenticated callers across shared API egress IPs; unsigned or forged cookies share the client-address bucket. */
export function authContextBuckets(
  request: Request,
  appOrigin: string,
  vercel: boolean,
  secret: string
) {
  const address = vercel
    ? (request.headers.get("x-vercel-forwarded-for") ?? "unknown")
    : "development";
  const digest = (value: string) =>
    createHash("sha256").update(value).digest("hex");
  const cookie = forwardAuthCookies(request.headers, appOrigin).get("cookie");
  return cookie && hasValidSessionSignature(cookie, secret)
    ? [{ key: `auth-context:session:${digest(cookie)}`, limit: 100 }]
    : [{ key: `auth-context:anonymous:${digest(address)}`, limit: 100 }];
}
