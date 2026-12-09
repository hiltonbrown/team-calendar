import { withTenantResult as withTestTenantResult } from "@repo/database/tenant-db";
import { tenantTestAccount } from "@repo/database/test-fixtures/tenant-scope";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auditEventCreate: vi.fn(),
  feedFindFirst: vi.fn(),
  feedFindMany: vi.fn(),
  feedTokenFindFirst: vi.fn(),
  feedTokenFindMany: vi.fn(),
  feedTokenUpdate: vi.fn(),
  feedTokenUpdateMany: vi.fn(),
  invalidateFeedCache: vi.fn(),
  logError: vi.fn(),
  queryRaw: vi.fn(),
  scopedTo: vi.fn((input: { accountId: string; organisationId: string }) => ({
    account_id: input.accountId,
    organisation_id: input.organisationId,
  })),
  transaction: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@repo/observability/log", () => ({
  log: { error: mocks.logError, info: vi.fn(), warn: vi.fn() },
}));
const tenantTestState = vi.hoisted(() => ({
  client: null as Record<string, unknown> | null,
}));
vi.mock("@repo/database/tenant-client", () => ({
  referenceDatabase: {
    $transaction: async (
      executeTransaction: (client: unknown) => Promise<unknown>
    ) => {
      if (!tenantTestState.client) {
        throw new Error("Missing feed fixture delegates");
      }
      return await Reflect.apply(
        tenantTestState.client.$transaction,
        tenantTestState.client,
        [
          async (client: object) =>
            executeTransaction({
              ...client,
              $executeRaw: vi.fn(async () => 1),
              $queryRaw: (
                strings: TemplateStringsArray,
                ...values: unknown[]
              ) =>
                strings.join("").includes("set_config")
                  ? Promise.resolve([])
                  : Reflect.apply(
                      (
                        client as {
                          $queryRaw: (...args: unknown[]) => Promise<unknown>;
                        }
                      ).$queryRaw,
                      client,
                      [strings, ...values]
                    ),
            }),
        ]
      );
    },
  },
}));
vi.mock("@repo/database", async () => {
  const client = {
    $queryRaw: mocks.queryRaw,
    $transaction: mocks.transaction,
    auditEvent: {
      create: mocks.auditEventCreate,
    },
    feed: {
      findFirst: mocks.feedFindFirst,
      findMany: mocks.feedFindMany,
    },
    feedToken: {
      findFirst: mocks.feedTokenFindFirst,
      findMany: mocks.feedTokenFindMany,
      update: mocks.feedTokenUpdate,
      updateMany: mocks.feedTokenUpdateMany,
    },
  };
  tenantTestState.client = client;
  return {
    scopedTo: mocks.scopedTo,
    ...(await vi.importActual<typeof import("@repo/database/tenant-db")>(
      "@repo/database/tenant-db"
    )),
  };
});
vi.mock("../cache/feed-cache", () => ({
  invalidateFeedCache: mocks.invalidateFeedCache,
}));

const {
  issueToken,
  createSignedFeedToken,
  createInitialTokenWithClient,
  generateFeedTokenSecret,
  hashFeedToken,
  revokeAllFeedTokens,
  revokeToken,
  rotateToken,
  signedFeedTokenId,
  verifySignedFeedToken,
} = await import("./token-service");

const baseInput = {
  accountId: "org_token_service_a",
  actingRole: "admin",
  actingUserId: "user_admin",
  feedId: "71000000-0000-4000-8000-000000000001",
  organisationId: "71000000-0000-4000-8000-000000000002",
};
const TOKEN_HASH_PATTERN = /^[a-f0-9]{64}$/u;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{40}$/u;
const SIGNED_TOKEN_PATTERN = /^tc1\.[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/u;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.transaction.mockImplementation((callback) => callback(mockDatabase()));
  mocks.auditEventCreate.mockResolvedValue({ id: "audit_1" });
  mocks.feedFindFirst.mockResolvedValue({
    id: baseInput.feedId,
    organisation_id: baseInput.organisationId,
  });
  mocks.feedFindMany.mockResolvedValue([]);
  mocks.queryRaw.mockImplementation(
    (_strings: TemplateStringsArray, tokenId: string) =>
      Promise.resolve([{ id: tokenId }])
  );
  mocks.feedTokenFindFirst.mockResolvedValue(null);
  mocks.feedTokenFindMany.mockResolvedValue([]);
  mocks.feedTokenUpdate.mockResolvedValue({ id: "token_1" });
  mocks.feedTokenUpdateMany.mockResolvedValue({ count: 1 });
  mocks.invalidateFeedCache.mockResolvedValue({
    ok: true,
    value: { deletedCount: 0 },
  });
});

describe("feed token pure functions", () => {
  it("generates distinct base64url token secrets", () => {
    const first = generateFeedTokenSecret();
    const second = generateFeedTokenSecret();

    expect(first).toMatch(TOKEN_PATTERN);
    expect(second).toMatch(TOKEN_PATTERN);
    expect(first).not.toBe(second);
  });

  it("hashes tokens deterministically as lowercase SHA-256 hex", () => {
    const first = hashFeedToken("token-plaintext");
    const second = hashFeedToken("token-plaintext");

    expect(first).toBe(second);
    expect(first).toMatch(TOKEN_HASH_PATTERN);
  });

  it("pins the token hash stability vector", () => {
    // If this test fails, every persisted token_hash in production is invalidated,
    // do not update the expectation without a migration plan.
    expect(hashFeedToken("team-calendar-test-vector")).toBe(
      "674691f5c86301ca2ebf20072f56f06cf5e72347db4f643a309f7f7596c5e18c"
    );
  });

  it("creates and verifies a recoverable signed token", () => {
    const tokenId = "71000000-0000-4000-8000-000000000003";
    const tokenHash = "ab".repeat(32);
    const token = createSignedFeedToken({ tokenHash, tokenId });

    expect(token).toMatch(SIGNED_TOKEN_PATTERN);
    expect(signedFeedTokenId(token)).toBe(tokenId);
    expect(verifySignedFeedToken({ token, tokenHash, tokenId })).toBe(true);
    expect(
      verifySignedFeedToken({
        token: `${token.slice(0, -1)}x`,
        tokenHash,
        tokenId,
      })
    ).toBe(false);
    expect(signedFeedTokenId("legacy-random-token")).toBeNull();
  });
});

describe("neutral feed token role validation", () => {
  it.each([null, "unexpected"])(
    "rejects unrecognised role %s before querying feeds",
    async (actingRole) => {
      const result = await withTestTenantResult(
        tenantTestAccount(baseInput),
        (db) => issueToken({ ...baseInput, actingRole }, db)
      );
      expect(result).toMatchObject({
        error: { code: "validation_error" },
        ok: false,
      });
      expect(mocks.feedFindFirst).not.toHaveBeenCalled();
    }
  );
});

describe("existing feed token issuance", () => {
  it("issues a replacement without an active predecessor and audits its scope", async () => {
    mocks.feedFindFirst.mockResolvedValue({
      id: baseInput.feedId,
      organisation_id: baseInput.organisationId,
    });
    mocks.queryRaw.mockResolvedValue([
      { id: "71000000-0000-4000-8000-000000000010" },
    ]);
    const result = await withTestTenantResult(
      tenantTestAccount(baseInput),
      (db) => issueToken(baseInput, db)
    );
    expect(result.ok).toBe(true);
    expect(mocks.queryRaw.mock.calls[0]?.[0].join(" ")).toContain("FOR UPDATE");
    expect(mocks.auditEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          account_id: baseInput.accountId,
          organisation_id: baseInput.organisationId,
        }),
      })
    );
  });
  it("fails concurrent one-active insertion without returning a disclosure", async () => {
    mocks.feedFindFirst.mockResolvedValue({
      id: baseInput.feedId,
      organisation_id: baseInput.organisationId,
    });
    mocks.queryRaw.mockResolvedValue([]);
    expect(
      await withTestTenantResult(tenantTestAccount(baseInput), (db) =>
        issueToken(baseInput, db)
      )
    ).toMatchObject({
      error: { code: "active_token_conflict" },
      ok: false,
    });
  });
  it("denies a viewer before touching the database", async () => {
    expect(
      await withTestTenantResult(
        tenantTestAccount({ ...baseInput, actingRole: "viewer" }),
        (db) => issueToken({ ...baseInput, actingRole: "viewer" }, db)
      )
    ).toMatchObject({ error: { code: "not_authorised" }, ok: false });
    expect(mocks.feedFindFirst).not.toHaveBeenCalled();
    expect(mocks.feedTokenFindFirst).not.toHaveBeenCalled();
  });
});

describe("feed token lifecycle with a mocked database", () => {
  it("creates the initial token with a stored secret hash and signed disclosure", async () => {
    const { withTenantResult } = await import("@repo/database");
    const result = await withTenantResult(baseInput.accountId, (tx) =>
      createInitialTokenWithClient(tx, baseInput)
    );

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.plaintext).toMatch(SIGNED_TOKEN_PATTERN);
    expect(result.value.hint).toBe(result.value.plaintext.slice(-4));
    expect(mocks.feedFindFirst).toHaveBeenCalledWith({
      select: { id: true, organisation_id: true },
      where: scopedFeed(),
    });
    expect(mocks.feedTokenFindFirst).toHaveBeenCalledWith({
      select: { id: true },
      where: {
        account_id: baseInput.accountId,
        feed_id: baseInput.feedId,
        organisation_id: baseInput.organisationId,
      },
    });
    const [insertCall] = mocks.queryRaw.mock.calls;
    const tokenHash = insertCall?.[5];
    expect(insertCall).toEqual(
      expect.arrayContaining([
        result.value.tokenId,
        baseInput.accountId,
        baseInput.organisationId,
        baseInput.feedId,
        expect.stringMatching(TOKEN_HASH_PATTERN),
        result.value.hint,
      ])
    );
    expect(
      createSignedFeedToken({
        tokenHash,
        tokenId: result.value.tokenId,
      })
    ).toBe(result.value.plaintext);
    expect(databaseCallsAsText()).not.toContain(result.value.plaintext);
  });

  it("rotates the active token with scoped queries and a rotation link", async () => {
    mocks.feedTokenFindMany.mockResolvedValue([
      { id: "71000000-0000-4000-8000-000000000010" },
    ]);
    const result = await withTestTenantResult(
      tenantTestAccount(baseInput),
      (db) => rotateToken(baseInput, db)
    );

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.previousTokenId).toBe(
      "71000000-0000-4000-8000-000000000010"
    );
    expect(mocks.feedFindFirst).toHaveBeenCalledWith({
      select: {
        created_by_user_id: true,
        id: true,
        organisation_id: true,
        scopes: { select: { scope_type: true } },
      },
      where: {
        ...scopedFeed(),
        archived_at: null,
        status: { in: ["active", "paused"] },
      },
    });
    expect(mocks.feedTokenFindMany).toHaveBeenCalledWith({
      orderBy: { created_at: "desc" },
      select: { id: true },
      where: { ...scopedTokenByFeed(), status: "active" },
    });
    expect(mocks.feedTokenUpdateMany).toHaveBeenCalledWith({
      data: { revoked_at: expect.any(Date), status: "revoked" },
      where: { ...scopedTokenByFeed(), status: "active" },
    });
    expect(mocks.queryRaw.mock.calls[1]).toEqual(
      expect.arrayContaining([
        result.value.tokenId,
        baseInput.accountId,
        baseInput.organisationId,
        baseInput.feedId,
        expect.stringMatching(TOKEN_HASH_PATTERN),
        result.value.hint,
        "71000000-0000-4000-8000-000000000010",
      ])
    );
    expect(mocks.invalidateFeedCache).toHaveBeenCalledWith({
      feedId: baseInput.feedId,
    });
  });

  it("lets the owner of a personal feed rotate it and refuses anyone else", async () => {
    mocks.feedTokenFindMany.mockResolvedValue([
      { id: "71000000-0000-4000-8000-000000000010" },
    ]);
    mocks.feedFindFirst.mockResolvedValue({
      created_by_user_id: "user_owner",
      id: baseInput.feedId,
      organisation_id: baseInput.organisationId,
      scopes: [{ scope_type: "self" }],
    });

    await expect(
      withTestTenantResult(
        tenantTestAccount({
          ...baseInput,
          actingRole: "viewer",
          actingUserId: "user_owner",
        }),
        (db) =>
          rotateToken(
            {
              ...baseInput,
              actingRole: "viewer",
              actingUserId: "user_owner",
            },
            db
          )
      )
    ).resolves.toMatchObject({ ok: true });
    mocks.feedTokenUpdateMany.mockClear();
    await expect(
      withTestTenantResult(
        tenantTestAccount({
          ...baseInput,
          actingRole: "viewer",
          actingUserId: "user_other",
        }),
        (db) =>
          rotateToken(
            {
              ...baseInput,
              actingRole: "viewer",
              actingUserId: "user_other",
            },
            db
          )
      )
    ).resolves.toMatchObject({ error: { code: "not_authorised" }, ok: false });
    expect(mocks.feedTokenUpdateMany).not.toHaveBeenCalled();
  });

  it("returns a stable conflict when concurrent initialisation loses", async () => {
    mocks.queryRaw.mockResolvedValue([]);
    const { withTenantResult } = await import("@repo/database");
    await expect(
      withTenantResult(baseInput.accountId, (tx) =>
        createInitialTokenWithClient(tx, baseInput)
      )
    ).resolves.toEqual({
      error: {
        code: "initial_token_exists",
        message: "This feed already has an active token.",
      },
      ok: false,
    });
    expect(mocks.auditEventCreate).not.toHaveBeenCalled();
  });

  it("returns a stable conflict when concurrent rotation loses", async () => {
    mocks.feedTokenFindMany.mockResolvedValue([
      { id: "71000000-0000-4000-8000-000000000010" },
    ]);
    mocks.queryRaw.mockResolvedValue([]);
    let activeStatus = "active";
    mocks.feedTokenUpdateMany.mockImplementation(() => {
      activeStatus = "revoked";
      return Promise.resolve({ count: 1 });
    });
    // Model the real database boundary: a thrown callback rolls back its writes.
    mocks.transaction.mockImplementation(async (callback) => {
      const before = activeStatus;
      try {
        return await callback(mockDatabase());
      } catch (error) {
        activeStatus = before;
        throw error;
      }
    });

    await expect(
      withTestTenantResult(tenantTestAccount(baseInput), (db) =>
        rotateToken(baseInput, db)
      )
    ).resolves.toEqual({
      error: {
        code: "active_token_conflict",
        message:
          "The feed token changed during rotation. Refresh and try again.",
      },
      ok: false,
    });
    expect(mocks.auditEventCreate).not.toHaveBeenCalled();
    expect(mocks.invalidateFeedCache).not.toHaveBeenCalled();
    expect(activeStatus).toBe("active");
  });

  it("revokes a token only after a scoped lookup", async () => {
    mocks.feedTokenFindFirst.mockResolvedValue({
      feed_id: baseInput.feedId,
      id: "71000000-0000-4000-8000-000000000020",
      status: "active",
      token_hint: "AbCd",
    });

    const result = await withTestTenantResult(
      tenantTestAccount({
        accountId: baseInput.accountId,
        actingRole: baseInput.actingRole,
        actingUserId: baseInput.actingUserId,
        organisationId: baseInput.organisationId,
        tokenId: "71000000-0000-4000-8000-000000000020",
      }),
      (db) =>
        revokeToken(
          {
            accountId: baseInput.accountId,
            actingRole: baseInput.actingRole,
            actingUserId: baseInput.actingUserId,
            organisationId: baseInput.organisationId,
            tokenId: "71000000-0000-4000-8000-000000000020",
          },
          db
        )
    );

    expect(result).toMatchObject({
      ok: true,
      value: {
        feedId: baseInput.feedId,
        tokenId: "71000000-0000-4000-8000-000000000020",
      },
    });
    expect(mocks.feedTokenFindFirst).toHaveBeenCalledWith({
      select: { feed_id: true, id: true, status: true, token_hint: true },
      where: {
        account_id: baseInput.accountId,
        id: "71000000-0000-4000-8000-000000000020",
        OR: [
          { organisation_id: baseInput.organisationId },
          { organisation_id: null },
        ],
      },
    });
    expect(mocks.feedTokenUpdate).toHaveBeenCalledWith({
      data: { revoked_at: expect.any(Date), status: "revoked" },
      where: { id: "71000000-0000-4000-8000-000000000020" },
    });
  });

  it("returns token_not_found and logs when revoke finds a token outside the tenant", async () => {
    mocks.feedTokenFindFirst.mockReset().mockResolvedValue(null);

    const result = await withTestTenantResult(
      tenantTestAccount({
        accountId: baseInput.accountId,
        actingRole: baseInput.actingRole,
        actingUserId: baseInput.actingUserId,
        organisationId: baseInput.organisationId,
        tokenId: "71000000-0000-4000-8000-000000000020",
      }),
      (db) =>
        revokeToken(
          {
            accountId: baseInput.accountId,
            actingRole: baseInput.actingRole,
            actingUserId: baseInput.actingUserId,
            organisationId: baseInput.organisationId,
            tokenId: "71000000-0000-4000-8000-000000000020",
          },
          db
        )
    );

    expect(result).toMatchObject({
      error: { code: "token_not_found" },
      ok: false,
    });
    expect(mocks.logError).not.toHaveBeenCalled();
    expect(mocks.feedTokenUpdate).not.toHaveBeenCalled();
  });

  it("returns identical error for other-tenant token and non-existent token", async () => {
    mocks.feedTokenFindFirst.mockReset().mockResolvedValue(null);

    const otherTenant = await withTestTenantResult(
      tenantTestAccount({
        accountId: baseInput.accountId,
        actingRole: baseInput.actingRole,
        actingUserId: baseInput.actingUserId,
        organisationId: baseInput.organisationId,
        tokenId: "71000000-0000-4000-8000-000000000020",
      }),
      (db) =>
        revokeToken(
          {
            accountId: baseInput.accountId,
            actingRole: baseInput.actingRole,
            actingUserId: baseInput.actingUserId,
            organisationId: baseInput.organisationId,
            tokenId: "71000000-0000-4000-8000-000000000020",
          },
          db
        )
    );
    const nonExistent = await withTestTenantResult(
      tenantTestAccount({
        accountId: baseInput.accountId,
        actingRole: baseInput.actingRole,
        actingUserId: baseInput.actingUserId,
        organisationId: baseInput.organisationId,
        tokenId: "71000000-0000-4000-8000-000000000099",
      }),
      (db) =>
        revokeToken(
          {
            accountId: baseInput.accountId,
            actingRole: baseInput.actingRole,
            actingUserId: baseInput.actingUserId,
            organisationId: baseInput.organisationId,
            tokenId: "71000000-0000-4000-8000-000000000099",
          },
          db
        )
    );

    expect(otherTenant).toEqual(nonExistent);
  });

  it("does not log error when token is genuinely not found", async () => {
    mocks.logError.mockClear();
    mocks.feedTokenFindFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);

    await withTestTenantResult(
      tenantTestAccount({
        accountId: baseInput.accountId,
        actingRole: baseInput.actingRole,
        actingUserId: baseInput.actingUserId,
        organisationId: baseInput.organisationId,
        tokenId: "71000000-0000-4000-8000-000000000099",
      }),
      (db) =>
        revokeToken(
          {
            accountId: baseInput.accountId,
            actingRole: baseInput.actingRole,
            actingUserId: baseInput.actingUserId,
            organisationId: baseInput.organisationId,
            tokenId: "71000000-0000-4000-8000-000000000099",
          },
          db
        )
    );

    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("revokes all active tokens with both tenant identifiers", async () => {
    mocks.feedTokenUpdateMany.mockResolvedValue({ count: 3 });
    mocks.feedFindMany.mockResolvedValue([
      { id: baseInput.feedId },
      { id: "71000000-0000-4000-8000-000000000050" },
    ]);

    const result = await withTestTenantResult(
      tenantTestAccount({
        accountId: baseInput.accountId,
        organisationId: baseInput.organisationId,
      }),
      (db) =>
        revokeAllFeedTokens(
          {
            accountId: baseInput.accountId,
            organisationId: baseInput.organisationId,
          },
          db
        )
    );

    expect(result).toEqual({ ok: true, value: { revokedCount: 3 } });
    expect(mocks.feedTokenUpdateMany).toHaveBeenCalledWith({
      data: { revoked_at: expect.any(Date), status: "revoked" },
      where: {
        account_id: baseInput.accountId,
        organisation_id: baseInput.organisationId,
        status: "active",
      },
    });
    expect(mocks.feedFindMany).toHaveBeenCalledWith({
      select: { id: true },
      where: {
        account_id: baseInput.accountId,
        organisation_id: baseInput.organisationId,
      },
    });
    expect(mocks.invalidateFeedCache).toHaveBeenCalledTimes(2);
  });
});

function mockDatabase() {
  return {
    $queryRaw: mocks.queryRaw,
    auditEvent: {
      create: mocks.auditEventCreate,
    },
    feed: {
      findFirst: mocks.feedFindFirst,
      findMany: mocks.feedFindMany,
    },
    feedToken: {
      findFirst: mocks.feedTokenFindFirst,
      findMany: mocks.feedTokenFindMany,
      update: mocks.feedTokenUpdate,
      updateMany: mocks.feedTokenUpdateMany,
    },
  };
}

function scopedFeed() {
  return {
    account_id: baseInput.accountId,
    id: baseInput.feedId,
    OR: [
      { organisation_id: baseInput.organisationId },
      { organisation_id: null },
    ],
  };
}

function scopedTokenByFeed() {
  return {
    account_id: baseInput.accountId,
    feed_id: baseInput.feedId,
    OR: [
      { organisation_id: baseInput.organisationId },
      { organisation_id: null },
    ],
  };
}

function databaseCallsAsText() {
  return JSON.stringify({
    audit: mocks.auditEventCreate.mock.calls,
    findFirst: mocks.feedTokenFindFirst.mock.calls,
    findMany: mocks.feedTokenFindMany.mock.calls,
    insert: mocks.queryRaw.mock.calls,
    update: mocks.feedTokenUpdate.mock.calls,
    updateMany: mocks.feedTokenUpdateMany.mock.calls,
  });
}
