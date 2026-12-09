import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getRequestAuthContext: vi.fn(),
  logError: vi.fn(),
  logWarn: vi.fn(),
  organisationFindFirst: vi.fn(),
  pollNotificationStream: vi.fn(),
}));

vi.mock("@repo/auth/transport", () => ({
  getRequestAuthContext: mocks.getRequestAuthContext,
}));
vi.mock("@repo/database/tenant-client", () => ({
  referenceDatabase: {
    $transaction: async (
      executeTransaction: (client: unknown) => Promise<unknown>
    ) =>
      executeTransaction({
        $executeRaw: vi.fn(async () => 1),
        $queryRaw: vi.fn(async () => []),
        ...buildTenantTestDatabase(),
      }),
  },
}));
vi.mock("@repo/database", async () => ({
  ...(await vi.importActual<typeof import("@repo/database/tenant-db")>(
    "@repo/database/tenant-db"
  )),
}));
function buildTenantTestDatabase() {
  return {
    organisation: { findFirst: mocks.organisationFindFirst },
  };
}
vi.mock("@repo/notifications", () => ({
  pollNotificationStream: mocks.pollNotificationStream,
}));
vi.mock("@repo/observability/log", () => ({
  log: {
    error: mocks.logError,
    info: vi.fn(),
    warn: mocks.logWarn,
  },
}));

const { GET } = await import("./route");

const ORIGINAL_ENV = { ...process.env };
const WALL_CLOCK_FALLBACK_PATTERN = /^\d+-0$/u;

describe("notifications stream route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    mocks.getRequestAuthContext.mockResolvedValue({
      context: {
        expiresAt: null,
        session: { accountId: "org_1", role: "owner", userId: "user_1" },
        user: { emailVerified: true, id: "user_1" },
      },
      responseHeaders: new Headers(),
    });
    mocks.organisationFindFirst.mockResolvedValue({
      id: "00000000-0000-4000-8000-000000000001",
    });
    mocks.pollNotificationStream.mockResolvedValue([]);
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    vi.useRealTimers();
  });

  it("opens the account stream without a company parameter", async () => {
    const response = await GET(
      new Request("http://api.test/api/notifications/stream")
    );

    expect(response.status).toBe(200);
    await response.body?.cancel();
  });

  it("rejects missing authenticated account context", async () => {
    mocks.getRequestAuthContext.mockResolvedValue({
      context: null,
      responseHeaders: new Headers(),
    });

    const response = await GET(
      new Request(
        "http://api.test/api/notifications/stream?organisationId=00000000-0000-4000-8000-000000000001"
      )
    );

    expect(response.status).toBe(401);
  });

  it("uses the authenticated account rather than account or company query parameters", async () => {
    const response = await GET(
      new Request(
        "http://api.test/api/notifications/stream?accountId=foreign-account&organisationId=foreign-company"
      )
    );
    expect(response.status).toBe(200);
    await response.body?.cancel();
    expect(mocks.pollNotificationStream).toHaveBeenCalledWith(
      { accountId: "org_1", userId: "user_1" },
      expect.any(String)
    );
    expect(mocks.organisationFindFirst).not.toHaveBeenCalled();
  });

  it("opens an event stream for scoped users", async () => {
    const response = await GET(
      new Request(
        "http://api.test/api/notifications/stream?organisationId=00000000-0000-4000-8000-000000000001"
      )
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/event-stream");
    await response.body?.cancel();
  });

  it("allows the configured app origin to read the event stream", async () => {
    const response = await GET(
      new Request(
        "http://api.test/api/notifications/stream?organisationId=00000000-0000-4000-8000-000000000001",
        { headers: { Origin: "http://localhost:3000" } }
      )
    );

    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "http://localhost:3000"
    );
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe(
      "true"
    );
    expect(response.headers.get("Vary")).toBe("Origin");
    await response.body?.cancel();
  });

  it("does not allow unconfigured origins to read the event stream", async () => {
    const response = await GET(
      new Request(
        "http://api.test/api/notifications/stream?organisationId=00000000-0000-4000-8000-000000000001",
        { headers: { Origin: "https://evil.example" } }
      )
    );

    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    await response.body?.cancel();
  });

  it("returns an event stream without CORS headers when no origin is sent", async () => {
    const response = await GET(
      new Request(
        "http://api.test/api/notifications/stream?organisationId=00000000-0000-4000-8000-000000000001"
      )
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBeNull();
    await response.body?.cancel();
  });

  it("re-checks the session remotely at most once every 30 seconds while polling", async () => {
    vi.useFakeTimers();
    const response = await GET(
      new Request("http://api.test/api/notifications/stream")
    );
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(mocks.getRequestAuthContext).toHaveBeenCalledTimes(3);
    expect(mocks.pollNotificationStream.mock.calls.length).toBeGreaterThan(25);
    await response.body?.cancel();
  });

  it.each(["revoked", "account switched", "role changed"])(
    "closes within 30 seconds, before reading more notifications, when the session is %s",
    async (change) => {
      vi.useFakeTimers();
      const response = await GET(
        new Request("http://api.test/api/notifications/stream")
      );
      const reader = response.body?.getReader();
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(1);
      const context =
        change === "revoked"
          ? null
          : {
              expiresAt: null,
              session: {
                accountId:
                  change === "account switched" ? "other-account" : "org_1",
                role: change === "role changed" ? "viewer" : "owner",
                userId: "user_1",
              },
              user: { emailVerified: true, id: "user_1" },
            };
      mocks.getRequestAuthContext.mockResolvedValue({
        context,
        responseHeaders: new Headers(),
      });
      await vi.advanceTimersByTimeAsync(29_000);
      const polled = mocks.pollNotificationStream.mock.calls.length;
      expect(polled).toBeGreaterThan(1);
      await vi.advanceTimersByTimeAsync(1000);
      expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(polled);
      let next = await reader?.read();
      while (!next?.done) {
        next = await reader?.read();
      }
      expect(next).toEqual({ done: true, value: undefined });
    }
  );

  it("closes at the original session expiry even if a later lookup might renew it", async () => {
    vi.useFakeTimers();
    mocks.getRequestAuthContext.mockResolvedValue({
      context: {
        expiresAt: new Date(Date.now() + 1500).toISOString(),
        session: { accountId: "org_1", role: "owner", userId: "user_1" },
        user: { emailVerified: true, id: "user_1" },
      },
      responseHeaders: new Headers(),
    });
    const response = await GET(
      new Request("http://api.test/api/notifications/stream")
    );
    const reader = response.body?.getReader();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(1);
    await reader?.read();
    expect(await reader?.read()).toEqual({ done: true, value: undefined });
  });

  it("returns a retryable 503 for resolver outages instead of a signed-out response", async () => {
    mocks.getRequestAuthContext.mockRejectedValue(
      new Error("Auth context resolver failed (429)")
    );
    const response = await GET(
      new Request("http://api.test/api/notifications/stream")
    );
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("30");
  });

  it("returns 401 for ambiguous duplicate auth cookies", async () => {
    mocks.getRequestAuthContext.mockRejectedValue(
      new Error("Duplicate auth cookie")
    );
    const response = await GET(
      new Request("http://api.test/api/notifications/stream")
    );
    expect(response.status).toBe(401);
  });

  it("keeps the stream open past the original expiry once revalidation extends the session", async () => {
    vi.useFakeTimers();
    const session = (expiresInMs: number) => ({
      context: {
        expiresAt: new Date(Date.now() + expiresInMs).toISOString(),
        session: { accountId: "org_1", role: "owner", userId: "user_1" },
        user: { emailVerified: true, id: "user_1" },
      },
      responseHeaders: new Headers(),
    });
    mocks.getRequestAuthContext.mockResolvedValueOnce(session(40_000));
    mocks.getRequestAuthContext.mockResolvedValue(session(3_600_000));
    const response = await GET(
      new Request("http://api.test/api/notifications/stream")
    );
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(45_000);
    const polled = mocks.pollNotificationStream.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.pollNotificationStream.mock.calls.length).toBeGreaterThan(
      polled
    );
    await response.body?.cancel();
  });

  it("stops polling and clears timers when the stream is cancelled", async () => {
    vi.useFakeTimers();

    const response = await GET(
      new Request(
        "http://api.test/api/notifications/stream?organisationId=00000000-0000-4000-8000-000000000001"
      )
    );
    const reader = response.body?.getReader();

    await reader?.cancel();

    await vi.advanceTimersByTimeAsync(25_001);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(1);
  });

  it("closes the stream and logs after three consecutive poll failures", async () => {
    vi.useFakeTimers();
    mocks.pollNotificationStream.mockRejectedValue(
      new Error("Redis connection failure")
    );

    const response = await GET(
      new Request(
        "http://api.test/api/notifications/stream?organisationId=00000000-0000-4000-8000-000000000001"
      )
    );
    const reader = response.body?.getReader();

    // Flush initial poll (failure 1)
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(1);
    expect(mocks.logWarn).toHaveBeenCalledTimes(1);
    expect(mocks.logWarn).toHaveBeenCalledWith(
      "Notification stream poll failed",
      expect.objectContaining({
        accountId: "org_1",
        consecutiveFailures: 1,
        userId: "user_1",
      })
    );

    // Second poll (failure 2)
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(2);
    expect(mocks.logWarn).toHaveBeenCalledTimes(2);

    // Third poll (failure 3 -> terminal failure)
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(3);
    expect(mocks.logWarn).toHaveBeenCalledTimes(3);
    expect(mocks.logError).toHaveBeenCalledTimes(1);
    expect(mocks.logError).toHaveBeenCalledWith(
      "Notification stream closing after consecutive poll failures",
      expect.objectContaining({
        accountId: "org_1",
        consecutiveFailures: 3,
        userId: "user_1",
      })
    );

    // Advancing timers further does not schedule any more polls
    await vi.advanceTimersByTimeAsync(30_000);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(3);

    // The reader reports the stream error
    await expect(reader?.read()).rejects.toThrow("Redis connection failure");
  });

  it("resets consecutive failure counter on a successful poll", async () => {
    vi.useFakeTimers();
    mocks.pollNotificationStream
      .mockRejectedValueOnce(new Error("Transient failure 1"))
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error("Transient failure 2"))
      .mockRejectedValueOnce(new Error("Transient failure 3"))
      .mockResolvedValueOnce([]);

    const response = await GET(
      new Request(
        "http://api.test/api/notifications/stream?organisationId=00000000-0000-4000-8000-000000000001"
      )
    );

    // Initial poll fails (consecutive = 1)
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(1);

    // Second poll succeeds (consecutive reset to 0)
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(2);

    // Third poll fails (consecutive = 1)
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(3);

    // Fourth poll fails (consecutive = 2)
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(4);

    // Fifth poll succeeds (consecutive reset to 0)
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(5);

    // No terminal error was triggered
    expect(mocks.logError).not.toHaveBeenCalled();
    await response.body?.cancel();
  });

  it("backs off poll interval to 10s after sustained idleness (1 minute without events)", async () => {
    vi.useFakeTimers();
    mocks.pollNotificationStream.mockResolvedValue([]);

    const response = await GET(
      new Request(
        "http://api.test/api/notifications/stream?organisationId=00000000-0000-4000-8000-000000000001"
      )
    );

    // Initial poll at t=0
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(1);

    // Advance 30 polls * 2000ms = 60,000ms (1 minute)
    for (let i = 0; i < 30; i += 1) {
      await vi.advanceTimersByTimeAsync(2000);
    }
    // Total polls so far: 1 + 30 = 31 polls
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(31);

    // At t=60,000ms, now - lastEventAt >= 60,000ms, so the NEXT poll delay is 10,000ms.
    // Advancing 2000ms should NOT trigger another poll.
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(31);

    // Advancing the remaining 8000ms (total 10,000ms from the 31st poll) triggers poll 32.
    await vi.advanceTimersByTimeAsync(8000);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(32);

    // Next poll is also scheduled at 10,000ms delay
    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(32);
    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(33);

    await response.body?.cancel();
  });

  it("restores 2s poll interval immediately when an event is received", async () => {
    vi.useFakeTimers();
    mocks.pollNotificationStream.mockResolvedValue([]);

    const response = await GET(
      new Request(
        "http://api.test/api/notifications/stream?organisationId=00000000-0000-4000-8000-000000000001"
      )
    );

    // Initial poll
    await vi.advanceTimersByTimeAsync(0);

    // Advance 60s into idle state
    for (let i = 0; i < 30; i += 1) {
      await vi.advanceTimersByTimeAsync(2000);
    }
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(31);

    // Now in idle mode (10s delay). Mock an event for the next poll at +10s.
    mocks.pollNotificationStream.mockResolvedValueOnce([
      {
        event: {
          payload: {
            actionUrl: null,
            body: "Leave approved",
            category: "leave",
            createdAt: new Date().toISOString(),
            notificationId: "notif_1",
            organisationId: "company-B",
            organisationName: "Company B",
            title: "Leave Approved",
            type: "leave_request_approved",
            unreadCount: 1,
          },
          type: "notification.created",
        },
        id: "1724500000000-1",
      },
    ]);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(32);

    // Since an event was received, the subsequent poll must be scheduled at 2000ms, not 10,000ms
    mocks.pollNotificationStream.mockResolvedValue([]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.pollNotificationStream).toHaveBeenCalledTimes(33);

    await response.body?.cancel();
  });

  it("honours valid Last-Event-ID header on reconnect", async () => {
    vi.useFakeTimers();

    const response = await GET(
      new Request(
        "http://api.test/api/notifications/stream?organisationId=00000000-0000-4000-8000-000000000001",
        { headers: { "Last-Event-ID": "1724500000000-5" } }
      )
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.pollNotificationStream).toHaveBeenCalledWith(
      {
        accountId: "org_1",
        userId: "user_1",
      },
      "1724500000000-5"
    );

    await response.body?.cancel();
  });

  it("falls back to wall-clock timestamp when Last-Event-ID is invalid or missing", async () => {
    vi.useFakeTimers();

    const response = await GET(
      new Request(
        "http://api.test/api/notifications/stream?organisationId=00000000-0000-4000-8000-000000000001",
        { headers: { "Last-Event-ID": "invalid-injection; DROP TABLE;" } }
      )
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.pollNotificationStream).toHaveBeenCalledWith(
      {
        accountId: "org_1",
        userId: "user_1",
      },
      expect.stringMatching(WALL_CLOCK_FALLBACK_PATTERN)
    );

    await response.body?.cancel();
  });

  it("emits chunks with id, event, and data lines and advances lastId", async () => {
    vi.useFakeTimers();
    const decoder = new TextDecoder();

    mocks.pollNotificationStream.mockResolvedValueOnce([
      {
        event: {
          payload: {
            actionUrl: "/requests",
            body: "New leave request submitted",
            category: "leave",
            createdAt: "2026-08-26T10:00:00.000Z",
            notificationId: "notif_99",
            organisationId: "company-B",
            organisationName: "Company B",
            title: "Leave Requested",
            type: "leave_request_submitted",
            unreadCount: 3,
          },
          type: "notification.created",
        },
        id: "1724500000000-2",
      },
    ]);

    const response = await GET(
      new Request(
        "http://api.test/api/notifications/stream?organisationId=00000000-0000-4000-8000-000000000001"
      )
    );
    const reader = response.body?.getReader();

    // Read connected comment
    const firstChunk = await reader?.read();
    expect(decoder.decode(firstChunk?.value)).toBe(": connected\n\n");

    // Flush initial poll
    await vi.advanceTimersByTimeAsync(0);

    const eventChunk = await reader?.read();
    const decodedEvent = decoder.decode(eventChunk?.value);
    expect(decodedEvent).toContain("id: 1724500000000-2\n");
    expect(decodedEvent).toContain("event: notification.created\n");
    expect(decodedEvent).toContain('"notificationId":"notif_99"');

    // Next poll should use the advanced lastId "1724500000000-2"
    mocks.pollNotificationStream.mockResolvedValueOnce([]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.pollNotificationStream).toHaveBeenLastCalledWith(
      {
        accountId: "org_1",
        userId: "user_1",
      },
      "1724500000000-2"
    );

    await reader?.cancel();
  });
});
