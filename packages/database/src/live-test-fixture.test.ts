import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  allocateLiveTestFixture,
  LIVE_FIXTURE_GLOBAL_KEY_KINDS,
  LIVE_FIXTURE_SUITES,
  REQUIRED_LIVE_FIXTURE_TENANT_SLOTS,
  selectOwnedGlobalKeyValues,
} from "./live-test-fixture";

const runId = "11111111-1111-4111-8111-111111111111";
const fixtureUuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/u;
const manifestPath = join(
  process.env.TMPDIR ?? "/tmp",
  `team-calendar-live-fixture-${process.pid}.json`
);
const organisationIds = Array.from(
  { length: REQUIRED_LIVE_FIXTURE_TENANT_SLOTS },
  (_, index) => `00000000-0000-4000-8000-${index.toString().padStart(12, "0")}`
);
const accountIds = organisationIds.map((_, index) => `org_release_${index}`);
const authorisationIds = Array.from(
  { length: 17 },
  (_, index) => `owner_release_${index}`
);
const environment = { ...process.env };
const configureEnvironment = () => {
  delete process.env.TC_SOURCE_GATES;
  Object.assign(process.env, {
    ALLOW_LIVE_DATABASE_TESTS: "I_ACKNOWLEDGE_LIVE_MUTATION",
    DATABASE_URL: "postgresql://role@host/database",
    NODE_ENV: "test",
    TC_RELEASE_ACTIVE_RUN_VERIFIED: runId,
    TC_RELEASE_DURABLE_VERIFIED: runId,
    TC_RELEASE_MANIFEST: manifestPath,
    TC_RELEASE_RUN_ID: runId,
  });
};
afterEach(() => {
  process.env = { ...environment };
});
describe("live fixture registry", () => {
  it("allocates disjoint exact manifest slots for every reviewed suite", () => {
    writeFileSync(
      manifestPath,
      JSON.stringify({
        active: true,
        durableManifestConfirmed: true,
        namespace: `release:run:${runId}`,
        owned: {
          accountIds,
          globalKeys: [
            ...Array.from(
              { length: 12 },
              (_, index) =>
                `plan_id:22222222-2222-4222-8222-${index.toString().padStart(12, "0")}`
            ),
            ...Array.from(
              { length: 12 },
              (_, index) => `plan_key:release_plan_${index}`
            ),
            ...Array.from(
              { length: 5 },
              (_, index) => `stripe_event:evt_release_${index}`
            ),
            ...authorisationIds.map((id) => `authorisation:${id}`),
            ...Array.from(
              { length: 10 },
              (_, index) => `provider_app:app_release_${index}`
            ),
            ...Array.from(
              { length: 2 },
              (_, index) => `shared_store_namespace:store_release_${index}`
            ),
          ],
          organisationIds,
        },
        runId,
        target: {
          database: "database",
          endpointId: "endpoint",
          hostname: "host",
          role: "role",
        },
        version: 1,
      })
    );
    configureEnvironment();
    const allocations = Object.keys(LIVE_FIXTURE_SUITES).map((suite) =>
      allocateLiveTestFixture(suite as keyof typeof LIVE_FIXTURE_SUITES)
    );
    const allocatedAccountIds = allocations.flatMap((item) =>
      item.tenants.map((tenant) => tenant.accountId)
    );
    const allocatedOrganisationIds = allocations.flatMap((item) =>
      item.tenants.map((tenant) => tenant.organisationId)
    );
    const rlsAllocation = allocations.find(
      (item) =>
        item.suite ===
        "packages/database/row-level-security.integration.test.ts"
    );
    expect(rlsAllocation?.tenants).toHaveLength(2);
    const oauthAllocation = allocations.find(
      (item) =>
        item.suite === "packages/xero/src/oauth/service.integration.test.ts"
    );
    expect(oauthAllocation?.tenants).toHaveLength(5);
    expect(
      oauthAllocation?.tenants
        .slice(2)
        .every((tenant) => organisationIds.includes(tenant.organisationId))
    ).toBe(true);
    const backgroundGrantIds: string[] = [];
    for (const [suite, count] of [
      ["reconcile-xero-approval-state", 2],
      ["schedule-xero-syncs", 2],
      ["sync-xero-leave-balances", 4],
      ["sync-xero-leave-records", 2],
      ["sync-xero-people", 2],
    ] as const) {
      const jobFixture = allocations.find(
        (item) =>
          item.suite ===
          `packages/jobs/src/handlers/${suite}.integration.test.ts`
      );
      if (!jobFixture) {
        throw new Error(`Missing background job fixture: ${suite}`);
      }
      const grantIds = Array.from({ length: count }, (_, index) =>
        jobFixture.globalKey("authorisation", index)
      );
      expect(grantIds.every((id) => authorisationIds.includes(id))).toBe(true);
      expect(() => jobFixture.globalKey("authorisation", count)).toThrow(
        "does not own"
      );
      // Jobs use the configured Xero app; owning that app would also select
      // unrelated canonical grants during protected cleanup.
      expect(() => jobFixture.globalKey("provider_app")).toThrow(
        "does not own"
      );
      backgroundGrantIds.push(...grantIds);
    }
    expect(new Set(backgroundGrantIds).size).toBe(12);
    expect(Object.keys(LIVE_FIXTURE_SUITES)).toHaveLength(37);
    expect(allocatedAccountIds).toHaveLength(
      REQUIRED_LIVE_FIXTURE_TENANT_SLOTS
    );
    expect(new Set(allocatedAccountIds).size).toBe(allocatedAccountIds.length);
    expect(new Set(allocatedOrganisationIds).size).toBe(
      allocatedOrganisationIds.length
    );
    const allocatedGlobalKeys = allocations.flatMap((allocation) => {
      const specification = LIVE_FIXTURE_SUITES[allocation.suite] as {
        globalKeys?: Partial<
          Record<(typeof LIVE_FIXTURE_GLOBAL_KEY_KINDS)[number], number>
        >;
      };
      return LIVE_FIXTURE_GLOBAL_KEY_KINDS.flatMap((kind) =>
        Array.from(
          { length: specification.globalKeys?.[kind] ?? 0 },
          (_, index) => `${kind}:${allocation.globalKey(kind, index)}`
        )
      );
    });
    expect(new Set(allocatedGlobalKeys).size).toBe(allocatedGlobalKeys.length);
    expect(allocations[0]?.id("person")).toMatch(fixtureUuidPattern);
    expect(allocations[0]?.key("record")).toContain(runId.replaceAll("-", ""));
    expect(
      allocations
        .find((item) => item.suite.includes("plan_limits.integration"))
        ?.globalKey("plan_key")
    ).toBe("release_plan_6");
    const planLimitAllocation = allocations.find((item) =>
      item.suite.includes("plan_limits.integration")
    );
    expect(() => planLimitAllocation?.globalKey("plan_key", -1)).toThrow(
      "does not own"
    );
    expect(() => planLimitAllocation?.globalKey("plan_key", 0.5)).toThrow(
      "does not own"
    );
  });
  it("rejects a manifest without the complete disjoint allocation", () => {
    writeFileSync(
      manifestPath,
      JSON.stringify({
        active: true,
        durableManifestConfirmed: true,
        namespace: `release:run:${runId}`,
        owned: {
          accountIds: ["org_only"],
          globalKeys: [],
          organisationIds: ["00000000-0000-4000-8000-000000000000"],
        },
        runId,
        target: {
          database: "database",
          endpointId: "endpoint",
          hostname: "host",
          role: "role",
        },
        version: 1,
      })
    );
    configureEnvironment();
    expect(() =>
      allocateLiveTestFixture(
        "packages/database/availability_records.integration.test.ts"
      )
    ).toThrow("disjoint tenant slots");
  });
  it("rejects duplicate durable global ownership keys", () => {
    writeFileSync(
      manifestPath,
      JSON.stringify({
        active: true,
        durableManifestConfirmed: true,
        namespace: `release:run:${runId}`,
        owned: {
          accountIds,
          globalKeys: Array.from({ length: 17 }, () => "plan_id:duplicate"),
          organisationIds,
        },
        runId,
        target: {
          database: "database",
          endpointId: "endpoint",
          hostname: "host",
          role: "role",
        },
        version: 1,
      })
    );
    configureEnvironment();
    expect(() =>
      allocateLiveTestFixture(
        "packages/database/availability_records.integration.test.ts"
      )
    ).toThrow("ownership slots must be unique");
  });
  it("rejects an unregistered suite", () => {
    configureEnvironment();
    expect(() =>
      allocateLiveTestFixture(
        "packages/database/unknown.integration.test.ts" as keyof typeof LIVE_FIXTURE_SUITES
      )
    ).toThrow("not in the protected registry");
  });
  it("keeps global ownership kind-qualified during cleanup selection", () => {
    const manifestGlobalKeys = [
      "provider_app:shared-identifier",
      "shared_store_namespace:owned-store",
    ];
    expect(
      selectOwnedGlobalKeyValues({
        candidates: ["shared-identifier", "foreign-identifier"],
        kind: "authorisation",
        manifestGlobalKeys,
      })
    ).toEqual([]);
    expect(
      selectOwnedGlobalKeyValues({
        candidates: ["shared-identifier", "foreign-identifier"],
        kind: "provider_app",
        manifestGlobalKeys,
      })
    ).toEqual(["shared-identifier"]);
    for (const kind of LIVE_FIXTURE_GLOBAL_KEY_KINDS.slice(3)) {
      const ownedValue = `owned-${kind}`;
      expect(
        selectOwnedGlobalKeyValues({
          candidates: [ownedValue, `foreign-${kind}`],
          kind,
          manifestGlobalKeys: [`${kind}:${ownedValue}`],
        })
      ).toEqual([ownedValue]);
    }
  });
  it("rejects an allocation when a colliding identifier is owned under another kind", () => {
    writeFileSync(
      manifestPath,
      JSON.stringify({
        active: true,
        durableManifestConfirmed: true,
        namespace: `release:run:${runId}`,
        owned: {
          accountIds,
          globalKeys: [
            ...Array.from(
              { length: 12 },
              (_, index) => `plan_id:plan-${index}`
            ),
            ...Array.from(
              { length: 12 },
              (_, index) => `plan_key:key-${index}`
            ),
            ...Array.from(
              { length: 5 },
              (_, index) => `stripe_event:event-${index}`
            ),
            "provider_app:shared-identifier",
            "provider_app:app-2",
            ...Array.from(
              { length: 2 },
              (_, index) => `shared_store_namespace:store-${index}`
            ),
          ],
          organisationIds,
        },
        runId,
        target: {
          database: "database",
          endpointId: "endpoint",
          hostname: "host",
          role: "role",
        },
        version: 1,
      })
    );
    configureEnvironment();
    expect(() =>
      allocateLiveTestFixture(
        "packages/xero/src/oauth/service.integration.test.ts"
      )
    ).toThrow("authorisation");
  });
  it("allocates disjoint deterministic slots for every suite in local database mode", () => {
    delete process.env.TC_SOURCE_GATES;
    delete process.env.TC_RELEASE_MANIFEST;
    delete process.env.TC_RELEASE_RUN_ID;
    delete process.env.ALLOW_LIVE_DATABASE_TESTS;
    Object.assign(process.env, {
      ALLOW_LOCAL_DATABASE_TESTS: "1",
      DATABASE_URL:
        "postgresql://postgres:postgres@localhost:5432/team-calendar_test",
      NODE_ENV: "test",
    });
    const allocations = Object.keys(LIVE_FIXTURE_SUITES).map((suite) =>
      allocateLiveTestFixture(suite as keyof typeof LIVE_FIXTURE_SUITES)
    );
    const allocatedAccountIds = allocations.flatMap((item) =>
      item.tenants.map((tenant) => tenant.accountId)
    );
    const allocatedOrganisationIds = allocations.flatMap((item) =>
      item.tenants.map((tenant) => tenant.organisationId)
    );
    expect(Object.keys(LIVE_FIXTURE_SUITES)).toHaveLength(37);
    expect(allocatedAccountIds).toHaveLength(
      REQUIRED_LIVE_FIXTURE_TENANT_SLOTS
    );
    expect(new Set(allocatedAccountIds).size).toBe(allocatedAccountIds.length);
    expect(new Set(allocatedOrganisationIds).size).toBe(
      allocatedOrganisationIds.length
    );
    const allocatedGlobalKeys = allocations.flatMap((allocation) => {
      const specification = LIVE_FIXTURE_SUITES[allocation.suite] as {
        globalKeys?: Partial<
          Record<(typeof LIVE_FIXTURE_GLOBAL_KEY_KINDS)[number], number>
        >;
      };
      return LIVE_FIXTURE_GLOBAL_KEY_KINDS.flatMap((kind) =>
        Array.from(
          { length: specification.globalKeys?.[kind] ?? 0 },
          (_, index) => `${kind}:${allocation.globalKey(kind, index)}`
        )
      );
    });
    expect(new Set(allocatedGlobalKeys).size).toBe(allocatedGlobalKeys.length);
    expect(allocations[0]?.id("person")).toMatch(fixtureUuidPattern);
    expect(
      allocations.find((item) => item.tenants.length > 0)?.tenants[0]
        ?.organisationId
    ).toMatch(fixtureUuidPattern);
  });
});
