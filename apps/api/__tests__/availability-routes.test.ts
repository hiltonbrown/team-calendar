import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@repo/auth/helpers", () => ({
  getCurrentUser: vi.fn(),
  getSession: vi.fn(),
  requireAccount: vi.fn(),
}));
vi.mock("@repo/availability", () => ({
  archiveManualAvailability: vi.fn(),
  createManualAvailability: vi.fn(),
  updateManualAvailability: vi.fn(),
}));
vi.mock("@repo/database/queries/organisations", () => ({
  getOrganisationById: vi.fn(),
}));
vi.mock("@repo/database/queries/people", () => ({
  listPeopleForOrganisation: vi.fn(),
}));
vi.mock("@repo/database/queries/availability-records", () => ({
  getAvailabilityRecordById: vi.fn(),
}));
vi.mock("@repo/observability/log", () => ({
  log: {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));
const { getSession, requireAccount, getCurrentUser } = await import(
  "@repo/auth/helpers"
);
const {
  createManualAvailability,
  archiveManualAvailability,
  updateManualAvailability,
} = await import("@repo/availability");
const { getOrganisationById } = await import(
  "@repo/database/queries/organisations"
);
const { listPeopleForOrganisation } = await import(
  "@repo/database/queries/people"
);
const { getAvailabilityRecordById } = await import(
  "@repo/database/queries/availability-records"
);
const { POST } = await import("../app/api/availability/route");
const { PATCH, DELETE } = await import(
  "../app/api/availability/[recordId]/route"
);
const validPostPayload = {
  allDay: false,
  endsAt: "2026-07-01T17:00:00.000Z",
  organisationId: "22222222-2222-4222-a222-222222222222",
  personId: "11111111-1111-4111-a111-111111111111",
  recordType: "wfh",
  startsAt: "2026-07-01T09:00:00.000Z",
  title: "WFH Day",
};
const validPatchPayload = {
  organisationId: "22222222-2222-4222-a222-222222222222",
  title: "Changed",
};
describe("Availability Collection Route (POST)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getSession).mockResolvedValue({ role: "viewer" } as never);
  });
  it("returns 401 when requireAccount throws", async () => {
    vi.mocked(requireAccount).mockRejectedValue(new Error("Not authenticated"));
    const response = await POST(
      new Request("http://localhost/api/availability", {
        body: JSON.stringify(validPostPayload),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("unauthorised");
  });
  it("returns 401 for malformed JSON when unauthenticated", async () => {
    vi.mocked(requireAccount).mockRejectedValue(new Error("Not authenticated"));
    const response = await POST(
      new Request("http://localhost/api/availability", {
        body: "{",
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(response.status).toBe(401);
    expect(getOrganisationById).not.toHaveBeenCalled();
    expect(listPeopleForOrganisation).not.toHaveBeenCalled();
    expect(createManualAvailability).not.toHaveBeenCalled();
  });
  it("returns 400 for malformed JSON without querying domain data", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    const response = await POST(
      new Request("http://localhost/api/availability", {
        body: "{",
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "invalid", message: "Malformed JSON request body" },
      ok: false,
    });
    expect(getOrganisationById).not.toHaveBeenCalled();
    expect(listPeopleForOrganisation).not.toHaveBeenCalled();
    expect(createManualAvailability).not.toHaveBeenCalled();
  });
  it("returns 401 when getCurrentUser is null", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    const response = await POST(
      new Request("http://localhost/api/availability", {
        body: JSON.stringify(validPostPayload),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.error.code).toBe("unauthorised");
  });
  it("returns 400 when body does not match validation schema (missing personId)", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    const invalidPayload = { ...validPostPayload, personId: undefined };
    const response = await POST(
      new Request("http://localhost/api/availability", {
        body: JSON.stringify(invalidPayload),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("invalid");
    expect(body.error.details).toBeDefined();
  });
  it("returns 400 when organisationId is missing in body", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    const invalidPayload = { ...validPostPayload, organisationId: undefined };
    const response = await POST(
      new Request("http://localhost/api/availability", {
        body: JSON.stringify(invalidPayload),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("invalid");
    expect(getOrganisationById).not.toHaveBeenCalled();
    expect(createManualAvailability).not.toHaveBeenCalled();
  });
  it("returns 400 when organisationId is not a valid UUID", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    const invalidPayload = {
      ...validPostPayload,
      organisationId: "not-a-valid-uuid",
    };
    const response = await POST(
      new Request("http://localhost/api/availability", {
        body: JSON.stringify(invalidPayload),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("invalid");
    expect(getOrganisationById).not.toHaveBeenCalled();
    expect(createManualAvailability).not.toHaveBeenCalled();
  });
  it("returns 404 when getOrganisationById returns not_found", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    vi.mocked(getOrganisationById).mockResolvedValue({
      error: { code: "not_found", message: "Org not found" } as never,
      ok: false,
    });
    const response = await POST(
      new Request("http://localhost/api/availability", {
        body: JSON.stringify(validPostPayload),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body.error.code).toBe("not_found");
  });
  it("returns 500 when listPeopleForOrganisation fails", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    vi.mocked(getOrganisationById).mockResolvedValue({
      ok: true,
      value: { id: "org-1" } as never,
    });
    vi.mocked(listPeopleForOrganisation).mockResolvedValue({
      error: { code: "internal", message: "DB Error" } as never,
      ok: false,
    });
    const response = await POST(
      new Request("http://localhost/api/availability", {
        body: JSON.stringify(validPostPayload),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(response.status).toBe(500);
  });
  it("returns 404 when the person is not in the organisation", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    vi.mocked(getOrganisationById).mockResolvedValue({
      ok: true,
      value: { id: "org-1" } as never,
    });
    vi.mocked(listPeopleForOrganisation).mockResolvedValue({
      ok: true,
      value: [{ id: "other-person-id" }] as never,
    });
    const response = await POST(
      new Request("http://localhost/api/availability", {
        body: JSON.stringify(validPostPayload),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body.error.message).toBe("Person not found");
  });
  it("returns 201 and creates availability when happy path, verifying tenant isolation", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    vi.mocked(getOrganisationById).mockResolvedValue({
      ok: true,
      value: { id: "org-1" } as never,
    });
    vi.mocked(listPeopleForOrganisation).mockResolvedValue({
      ok: true,
      value: [{ id: validPostPayload.personId }] as never,
    });
    vi.mocked(createManualAvailability).mockResolvedValue({
      ok: true,
      value: { id: "rec_123" } as never,
    });
    const response = await POST(
      new Request("http://localhost/api/availability", {
        body: JSON.stringify(validPostPayload),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.value.id).toBe("rec_123");
    // Tenant isolation verification: getOrganisationById called with authenticated accountId
    expect(getOrganisationById).toHaveBeenCalledWith(
      "org_account_123",
      validPostPayload.organisationId,
      expect.any(Object)
    );
    expect(createManualAvailability).toHaveBeenCalledWith(
      {
        accountId: "org_account_123",
        organisationId: validPostPayload.organisationId,
      },
      expect.objectContaining({
        personId: validPostPayload.personId,
        recordType: validPostPayload.recordType,
      }),
      { role: "viewer", userId: "user_123" },
      expect.any(Object)
    );
  });
  it("returns 403 when createManualAvailability returns not_authorised", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    vi.mocked(getOrganisationById).mockResolvedValue({
      ok: true,
      value: { id: "org-1" } as never,
    });
    vi.mocked(listPeopleForOrganisation).mockResolvedValue({
      ok: true,
      value: [{ id: validPostPayload.personId }] as never,
    });
    vi.mocked(createManualAvailability).mockResolvedValue({
      error: {
        code: "not_authorised",
        message:
          "You do not have permission to manage this availability record.",
      } as never,
      ok: false,
    });
    const response = await POST(
      new Request("http://localhost/api/availability", {
        body: JSON.stringify(validPostPayload),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(response.status).toBe(403);
  });
  it("returns mapped error code on createManualAvailability failure", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    vi.mocked(getOrganisationById).mockResolvedValue({
      ok: true,
      value: { id: "org-1" } as never,
    });
    vi.mocked(listPeopleForOrganisation).mockResolvedValue({
      ok: true,
      value: [{ id: validPostPayload.personId }] as never,
    });
    vi.mocked(createManualAvailability).mockResolvedValue({
      error: { code: "conflict", message: "Overlap detected" } as never,
      ok: false,
    });
    const response = await POST(
      new Request("http://localhost/api/availability", {
        body: JSON.stringify(validPostPayload),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(response.status).toBe(409);
  });
});
describe("Availability Single Record Route (PATCH)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getSession).mockResolvedValue({ role: "viewer" } as never);
  });
  it("returns 401 when requireAccount throws", async () => {
    vi.mocked(requireAccount).mockRejectedValue(new Error("Not authenticated"));
    const response = await PATCH(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: JSON.stringify(validPatchPayload),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(401);
  });
  it("returns 400 when organisationId is missing in body", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    const response = await PATCH(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: JSON.stringify({}),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("invalid");
    expect(getOrganisationById).not.toHaveBeenCalled();
    expect(getAvailabilityRecordById).not.toHaveBeenCalled();
    expect(updateManualAvailability).not.toHaveBeenCalled();
  });
  it("returns 400 for malformed JSON", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    const response = await PATCH(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: "{",
          headers: { "content-type": "application/json" },
          method: "PATCH",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(400);
    expect(updateManualAvailability).not.toHaveBeenCalled();
  });
  it("returns 400 when organisationId is not a valid UUID", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    const response = await PATCH(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: JSON.stringify({
            ...validPatchPayload,
            organisationId: "not-a-valid-uuid",
          }),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("invalid");
    expect(getOrganisationById).not.toHaveBeenCalled();
    expect(getAvailabilityRecordById).not.toHaveBeenCalled();
    expect(updateManualAvailability).not.toHaveBeenCalled();
  });
  it("returns 400 when recordId route parameter is not a valid UUID", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    const response = await PATCH(
      new Request("http://localhost/api/availability/not-a-valid-uuid", {
        body: JSON.stringify(validPatchPayload),
        headers: { "content-type": "application/json" },
        method: "PATCH",
      }),
      {
        params: Promise.resolve({
          recordId: "not-a-valid-uuid",
        }),
      }
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("invalid");
    expect(getOrganisationById).not.toHaveBeenCalled();
    expect(getAvailabilityRecordById).not.toHaveBeenCalled();
    expect(updateManualAvailability).not.toHaveBeenCalled();
  });
  it("returns 404 when organisation not found", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    vi.mocked(getOrganisationById).mockResolvedValue({
      error: { code: "not_found", message: "Not found" } as never,
      ok: false,
    });
    const response = await PATCH(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: JSON.stringify(validPatchPayload),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(404);
  });
  it("returns 404 when availability record not found", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    vi.mocked(getOrganisationById).mockResolvedValue({
      ok: true,
      value: { id: "org-1" } as never,
    });
    vi.mocked(updateManualAvailability).mockResolvedValue({
      error: { code: "not_found", message: "Record not found" } as never,
      ok: false,
    });
    const response = await PATCH(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: JSON.stringify(validPatchPayload),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(404);
  });
  it("returns 404 when the service rejects a source mismatch", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    vi.mocked(getOrganisationById).mockResolvedValue({
      ok: true,
      value: { id: "org-1" } as never,
    });
    vi.mocked(updateManualAvailability).mockResolvedValue({
      error: { code: "not_found", message: "Record not found" } as never,
      ok: false,
    });
    const response = await PATCH(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: JSON.stringify(validPatchPayload),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body.error.message).toBe("Record not found");
  });
  it("returns 200 for a title-only PATCH without personId", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    vi.mocked(getOrganisationById).mockResolvedValue({
      ok: true,
      value: { id: "org-1" } as never,
    });
    vi.mocked(getAvailabilityRecordById).mockResolvedValue({
      ok: true,
      value: {
        id: "33333333-3333-4333-a333-333333333333",
        sourceType: "manual",
      } as never,
    });
    vi.mocked(updateManualAvailability).mockResolvedValue({
      ok: true,
      value: {
        id: "33333333-3333-4333-a333-333333333333",
        title: "Updated",
      } as never,
    });
    const response = await PATCH(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: JSON.stringify(validPatchPayload),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.value.title).toBe("Updated");
    expect(updateManualAvailability).toHaveBeenCalledWith(
      {
        accountId: "org_account_123",
        organisationId: validPatchPayload.organisationId,
      },
      "33333333-3333-4333-a333-333333333333",
      { title: "Changed" },
      { role: "viewer", userId: "user_123" },
      expect.any(Object)
    );
  });
  it.each([
    ["bad_request", 400],
    ["conflict", 409],
    ["not_found", 404],
    ["internal", 500],
  ] as const)("maps %s service errors to %i", async (code, status) => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    vi.mocked(getOrganisationById).mockResolvedValue({
      ok: true,
      value: { id: "org-1" } as never,
    });
    vi.mocked(getAvailabilityRecordById).mockResolvedValue({
      ok: true,
      value: {
        id: "33333333-3333-4333-a333-333333333333",
        sourceType: "manual",
      } as never,
    });
    vi.mocked(updateManualAvailability).mockResolvedValue({
      error: { code, message: "Update failed" } as never,
      ok: false,
    });
    const response = await PATCH(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: JSON.stringify(validPatchPayload),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(status);
  });
  it("returns 403 when updateManualAvailability returns not_authorised", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    vi.mocked(getOrganisationById).mockResolvedValue({
      ok: true,
      value: { id: "org-1" } as never,
    });
    vi.mocked(getAvailabilityRecordById).mockResolvedValue({
      ok: true,
      value: {
        id: "33333333-3333-4333-a333-333333333333",
        sourceType: "manual",
      } as never,
    });
    vi.mocked(updateManualAvailability).mockResolvedValue({
      error: {
        code: "not_authorised",
        message:
          "You do not have permission to manage this availability record.",
      } as never,
      ok: false,
    });
    const response = await PATCH(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: JSON.stringify(validPatchPayload),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(403);
  });
});
describe("Availability Single Record Route (DELETE)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getSession).mockResolvedValue({ role: "viewer" } as never);
  });
  it("returns 401 when requireAccount throws", async () => {
    vi.mocked(requireAccount).mockRejectedValue(new Error("Not authenticated"));
    const response = await DELETE(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: JSON.stringify({
            organisationId: "22222222-2222-4222-a222-222222222222",
          }),
          headers: { "content-type": "application/json" },
          method: "DELETE",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(401);
  });
  it("returns 401 for malformed JSON when unauthenticated", async () => {
    vi.mocked(requireAccount).mockRejectedValue(new Error("Not authenticated"));
    const response = await DELETE(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: "{",
          headers: { "content-type": "application/json" },
          method: "DELETE",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(401);
    expect(getOrganisationById).not.toHaveBeenCalled();
    expect(getAvailabilityRecordById).not.toHaveBeenCalled();
    expect(archiveManualAvailability).not.toHaveBeenCalled();
  });
  it("returns 400 for malformed JSON without querying domain data", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    const response = await DELETE(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: "{",
          headers: { "content-type": "application/json" },
          method: "DELETE",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "invalid", message: "Malformed JSON request body" },
      ok: false,
    });
    expect(getOrganisationById).not.toHaveBeenCalled();
    expect(getAvailabilityRecordById).not.toHaveBeenCalled();
    expect(archiveManualAvailability).not.toHaveBeenCalled();
  });
  it("returns 400 when organisationId is missing in body", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    const response = await DELETE(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: JSON.stringify({}),
          headers: { "content-type": "application/json" },
          method: "DELETE",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("invalid");
    expect(getOrganisationById).not.toHaveBeenCalled();
    expect(getAvailabilityRecordById).not.toHaveBeenCalled();
    expect(archiveManualAvailability).not.toHaveBeenCalled();
  });
  it("returns 400 when organisationId is not a valid UUID", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    const response = await DELETE(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: JSON.stringify({
            organisationId: "not-a-valid-uuid",
          }),
          headers: { "content-type": "application/json" },
          method: "DELETE",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("invalid");
    expect(getOrganisationById).not.toHaveBeenCalled();
    expect(getAvailabilityRecordById).not.toHaveBeenCalled();
    expect(archiveManualAvailability).not.toHaveBeenCalled();
  });
  it("returns 400 when recordId route parameter is not a valid UUID", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    const response = await DELETE(
      new Request("http://localhost/api/availability/not-a-valid-uuid", {
        body: JSON.stringify({
          organisationId: "22222222-2222-4222-a222-222222222222",
        }),
        headers: { "content-type": "application/json" },
        method: "DELETE",
      }),
      {
        params: Promise.resolve({
          recordId: "not-a-valid-uuid",
        }),
      }
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("invalid");
    expect(getOrganisationById).not.toHaveBeenCalled();
    expect(getAvailabilityRecordById).not.toHaveBeenCalled();
    expect(archiveManualAvailability).not.toHaveBeenCalled();
  });
  it("returns 403 when record is not manual", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    vi.mocked(getOrganisationById).mockResolvedValue({
      ok: true,
      value: { id: "org-1" } as never,
    });
    vi.mocked(getAvailabilityRecordById).mockResolvedValue({
      ok: true,
      value: {
        id: "33333333-3333-4333-a333-333333333333",
        sourceType: "xero",
      } as never,
    });
    const response = await DELETE(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: JSON.stringify({
            organisationId: "22222222-2222-4222-a222-222222222222",
          }),
          headers: { "content-type": "application/json" },
          method: "DELETE",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(403);
  });
  it("returns 204 on happy path DELETE, verifying tenant isolation", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    vi.mocked(getOrganisationById).mockResolvedValue({
      ok: true,
      value: { id: "org-1" } as never,
    });
    vi.mocked(getAvailabilityRecordById).mockResolvedValue({
      ok: true,
      value: {
        id: "33333333-3333-4333-a333-333333333333",
        sourceType: "manual",
      } as never,
    });
    vi.mocked(archiveManualAvailability).mockResolvedValue({
      ok: true,
      value: { id: "33333333-3333-4333-a333-333333333333" } as never,
    });
    const response = await DELETE(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: JSON.stringify({
            organisationId: "22222222-2222-4222-a222-222222222222",
          }),
          headers: { "content-type": "application/json" },
          method: "DELETE",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(204);
    // Tenant isolation verification
    expect(getAvailabilityRecordById).toHaveBeenCalledWith(
      "org_account_123",
      "22222222-2222-4222-a222-222222222222",
      "33333333-3333-4333-a333-333333333333",
      expect.any(Object)
    );
    expect(archiveManualAvailability).toHaveBeenCalledWith(
      {
        accountId: "org_account_123",
        organisationId: "22222222-2222-4222-a222-222222222222",
      },
      "33333333-3333-4333-a333-333333333333",
      { role: "viewer", userId: "user_123" },
      expect.any(Object)
    );
  });
  it("returns 403 when archiveManualAvailability returns not_authorised", async () => {
    vi.mocked(requireAccount).mockResolvedValue("org_account_123");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "user_123" } as never);
    vi.mocked(getOrganisationById).mockResolvedValue({
      ok: true,
      value: { id: "org-1" } as never,
    });
    vi.mocked(getAvailabilityRecordById).mockResolvedValue({
      ok: true,
      value: {
        id: "33333333-3333-4333-a333-333333333333",
        sourceType: "manual",
      } as never,
    });
    vi.mocked(archiveManualAvailability).mockResolvedValue({
      error: {
        code: "not_authorised",
        message:
          "You do not have permission to manage this availability record.",
      } as never,
      ok: false,
    });
    const response = await DELETE(
      new Request(
        "http://localhost/api/availability/33333333-3333-4333-a333-333333333333",
        {
          body: JSON.stringify({
            organisationId: "22222222-2222-4222-a222-222222222222",
          }),
          headers: { "content-type": "application/json" },
          method: "DELETE",
        }
      ),
      {
        params: Promise.resolve({
          recordId: "33333333-3333-4333-a333-333333333333",
        }),
      }
    );
    expect(response.status).toBe(403);
  });
});

vi.mock("@repo/database/tenant-client", () => ({
  referenceDatabase: {
    $transaction: (run: (db: unknown) => Promise<unknown>) =>
      run({
        $executeRaw: vi.fn(() => Promise.resolve(1)),
        $queryRaw: vi.fn(() => Promise.resolve([])),
      }),
  },
}));
vi.mock("@repo/database", async () => ({
  ...(await vi.importActual<typeof import("@repo/database/tenant-db")>(
    "@repo/database/tenant-db"
  )),
}));
