import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { authContextBuckets } from "./context-rate-limit";

const origin = "http://localhost:3000";
const secret = "s".repeat(32);
const sign = (token: string, key = secret) =>
  encodeURIComponent(
    `${token}.${createHmac("sha256", key).update(token).digest("base64")}`
  );
const request = (value?: string) =>
  new Request(origin, {
    headers: {
      "x-vercel-forwarded-for": "192.0.2.5",
      ...(value
        ? {
            cookie: `team-calendar-dev-auth.session_token=${value}; unrelated=secret`,
          }
        : {}),
    },
  });
const buckets = (value?: string) =>
  authContextBuckets(request(value), origin, true, secret);

describe("online auth resolver admission", () => {
  it("isolates signed sessions sharing an API egress address without a shared address bucket", () => {
    const first = buckets(sign("first"));
    const second = buckets(sign("second"));
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(first[0].key).toContain(":session:");
    expect(second[0].key).toContain(":session:");
    expect(first[0].key).not.toBe(second[0].key);
    expect(first[0].limit).toBe(100);
    expect(JSON.stringify(first)).not.toContain("first");
    expect(JSON.stringify(first)).not.toContain("secret");
  });
  it("gives anonymous attempts a separate bounded bucket", () => {
    expect(buckets()).toMatchObject([{ limit: 100 }]);
    expect(buckets()[0].key).toContain(":anonymous:");
  });
  it("puts forged or unsigned session cookies in the shared address bucket", () => {
    const anonymous = buckets()[0].key;
    expect(buckets("random-one")[0].key).toBe(anonymous);
    expect(buckets("random.two")[0].key).toBe(anonymous);
    expect(buckets(sign("forged", "x".repeat(32)))[0].key).toBe(anonymous);
    expect(buckets("%E0%A4%A")[0].key).toBe(anonymous);
  });
  it("rejects ambiguous duplicate session cookies", () => {
    const input = request(sign("first"));
    input.headers.append(
      "cookie",
      "; team-calendar-dev-auth.session_token=second"
    );
    expect(() => authContextBuckets(input, origin, true, secret)).toThrow(
      "Duplicate auth cookie"
    );
  });
});
