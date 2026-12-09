import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCalendarRange: vi.fn(),
  getCurrentUser: vi.fn(),
  getSession: vi.fn(),
  locationFindMany: vi.fn(),
  organisationFindFirst: vi.fn(),
  personFindFirst: vi.fn(),
  requireActiveOrgPageContext: vi.fn(),
  requirePagePermission: vi.fn(),
  resolveAccountCompanies: vi.fn(),
  scopedQuery: vi.fn((accountId: string, organisationId: string) => ({
    account_id: accountId,
    organisation_id: organisationId,
  })),
  teamFindMany: vi.fn(),
  xeroTenantFindFirst: vi.fn(),
}));
const XERO_NOT_CONNECTED_COPY = /Xero is not connected/u;
const LEAVE_SYNCED_REGEX = /Leave synced/u;
const UNLINKED_PERSON_COPY =
  /Your account is not linked to a person in this organisation/u;
vi.mock("@repo/auth/helpers", () => ({
  requireAccount: vi.fn(async () => "org_1"),
}));
vi.mock("@repo/auth/server", () => ({
  getCurrentUser: mocks.getCurrentUser,
  getSession: mocks.getSession,
}));
vi.mock("@repo/availability", () => ({
  getCalendarRange: mocks.getCalendarRange,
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
  resolveAccountCompanies: mocks.resolveAccountCompanies,
  scopedQuery: mocks.scopedQuery,
  ...(await vi.importActual<typeof import("@repo/database/tenant-db")>(
    "@repo/database/tenant-db"
  )),
}));
function buildTenantTestDatabase() {
  return {
    location: { findMany: mocks.locationFindMany },
    organisation: { findFirst: mocks.organisationFindFirst },
    person: { findFirst: mocks.personFindFirst },
    team: { findMany: mocks.teamFindMany },
    xeroConnection: { findFirst: mocks.xeroTenantFindFirst },
  };
}
vi.mock("@/lib/auth/require-page-permission", () => ({
  requirePagePermission: mocks.requirePagePermission,
}));
vi.mock("@/lib/server/require-active-org-page-context", () => ({
  requireActiveOrgPageContext: mocks.requireActiveOrgPageContext,
  resolveActiveOrgPageContext: mocks.requireActiveOrgPageContext,
}));
vi.mock("next/navigation", () => ({
  redirect: (href: string) => {
    throw new Error(`redirect:${href}`);
  },
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("../components/header", () => ({
  Header: ({ page }: { page: string }) => <header>{page}</header>,
}));
vi.mock("@/components/calendar/calendar-live-updates", () => ({
  CalendarLiveUpdates: () => <div data-testid="calendar-live-updates" />,
}));
vi.mock("@/components/calendar/calendar-toolbar", () => ({
  CalendarToolbar: () => <div>Toolbar</div>,
}));
vi.mock("@/components/calendar/calendar-scan-panel", () => ({
  CalendarScanPanel: () => <div>Today in view</div>,
}));
vi.mock("@/components/calendar/calendar-timeline", () => ({
  CalendarTimeline: () => (
    <section aria-label="Calendar">Calendar surface</section>
  ),
}));
vi.mock("@/components/calendar/calendar-day-view", () => ({
  CalendarDayView: () => <div>Day view</div>,
}));
vi.mock("@/components/calendar/calendar-week-view", () => ({
  CalendarWeekView: () => <div>Week view</div>,
}));
vi.mock("@/components/calendar/calendar-month-view", () => ({
  CalendarMonthView: () => <div>Month view</div>,
}));
const Page = (await import("./page")).default;
describe("CalendarPage", () => {
  afterEach(() => cleanup());
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveAccountCompanies.mockResolvedValue([
      {
        id: "00000000-0000-4000-8000-000000000001",
        name: "Acme",
        timezone: "Australia/Brisbane",
      },
    ]);
    mocks.getSession.mockResolvedValue({ role: "viewer" });
    mocks.getCurrentUser.mockResolvedValue({ id: "user_1" });
    mocks.requireActiveOrgPageContext.mockResolvedValue({
      accountId: "org_1",
      organisationId: "00000000-0000-4000-8000-000000000001",
      orgQueryValue: null,
    });
    mocks.personFindFirst.mockResolvedValue({
      id: "00000000-0000-4000-8000-000000000011",
    });
    mocks.organisationFindFirst.mockResolvedValue({
      timezone: "Australia/Brisbane",
    });
    mocks.teamFindMany.mockResolvedValue([]);
    mocks.locationFindMany.mockResolvedValue([]);
    mocks.xeroTenantFindFirst.mockResolvedValue(null);
    mocks.getCalendarRange.mockResolvedValue({
      ok: true,
      value: calendarRange(),
    });
  });
  it("loads all account companies without selecting the oldest by default", async () => {
    render(await Page({ searchParams: Promise.resolve({}) }));
    expect(mocks.getCalendarRange).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: "org_1",
        actingUserId: "user_1",
        companyIds: undefined,
      }),
      expect.any(Object)
    );
    expect(mocks.getCalendarRange.mock.calls[0]?.[0]).not.toHaveProperty(
      "organisationId"
    );
  });
  it("passes the validated company filter to the account calendar", async () => {
    const companyId = "00000000-0000-4000-8000-000000000001";
    render(
      await Page({ searchParams: Promise.resolve({ companyIds: companyId }) })
    );
    expect(mocks.getCalendarRange).toHaveBeenCalledWith(
      expect.objectContaining({ companyIds: [companyId] }),
      expect.any(Object)
    );
  });
  it("uses the account calendar as the viewer default", async () => {
    render(await Page({ searchParams: Promise.resolve({}) }));
    expect(mocks.getCalendarRange).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: { type: "all_teams" },
      }),
      expect.any(Object)
    );
    expect(screen.getByRole("region", { name: "Calendar" })).toBeDefined();
    expect(screen.queryByText("Today in view")).toBeNull();
  });
  it("uses admin default scope all_teams", async () => {
    mocks.getSession.mockResolvedValue({ role: "admin" });
    render(await Page({ searchParams: Promise.resolve({}) }));
    expect(mocks.getCalendarRange).toHaveBeenCalledWith(
      expect.objectContaining({
        role: "admin",
        scope: { type: "all_teams" },
      }),
      expect.any(Object)
    );
  });
  it("loads connection health with the supported tenant and company filters", async () => {
    render(await Page({ searchParams: Promise.resolve({}) }));
    expect(mocks.xeroTenantFindFirst).toHaveBeenCalledWith({
      select: {
        last_leave_records_sync_at: true,
        last_sync_error_message: true,
        leave_records_stale_since: true,
        sync_paused_at: true,
        tenant_name: true,
      },
      where: {
        account_id: "org_1",
        organisation_id: "00000000-0000-4000-8000-000000000001",
        released_at: null,
      },
    });
    expect(screen.getByRole("region", { name: "Calendar" })).toBeDefined();
  });
  it("renders the disconnected Xero banner", async () => {
    render(await Page({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText(XERO_NOT_CONNECTED_COPY)).toBeDefined();
  });
  it("normalises the legacy coverage URL to the integrated runway", async () => {
    render(
      await Page({ searchParams: Promise.resolve({ surface: "coverage" }) })
    );
    expect(screen.getByRole("region", { name: "Calendar" })).toBeDefined();
    expect(screen.queryByText("Week view")).toBeNull();
  });
  it("preserves the focused day view with scan context", async () => {
    mocks.getCalendarRange.mockResolvedValue({
      ok: true,
      value: { ...calendarRange(), view: "day" },
    });
    render(await Page({ searchParams: Promise.resolve({ view: "day" }) }));
    expect(screen.getByText("Day view")).toBeDefined();
    expect(screen.getByText("Today in view")).toBeDefined();
    expect(screen.queryByRole("region", { name: "Calendar" })).toBeNull();
  });
  it("renders FetchErrorState on loader failure", async () => {
    mocks.getCalendarRange.mockResolvedValue({
      error: { code: "unknown_error", message: "Nope" },
      ok: false,
    });
    render(await Page({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText("Unable to load calendar")).toBeDefined();
    expect(screen.getByRole("button", { name: "Try again" })).toBeDefined();
  });
  it("renders connected Xero sync status when connected", async () => {
    mocks.getCalendarRange.mockResolvedValue({
      ok: true,
      value: { ...calendarRange(), xeroConnectionState: "connected" },
    });
    mocks.xeroTenantFindFirst.mockResolvedValue({
      last_leave_records_sync_at: new Date(),
      last_sync_error_message: null,
      leave_records_stale_since: null,
      sync_paused_at: null,
      tenant_name: "Acme Payroll AU",
    });
    render(await Page({ searchParams: Promise.resolve({}) }));
    expect(screen.queryByText(XERO_NOT_CONNECTED_COPY)).toBeNull();
    expect(screen.getByText("Acme Payroll AU")).toBeDefined();
    expect(screen.getByText(LEAVE_SYNCED_REGEX)).toBeDefined();
  });
  it("renders unlinked person notice when current user is not linked to an employee", async () => {
    mocks.getCalendarRange.mockResolvedValue({
      ok: true,
      value: { ...calendarRange(), xeroConnectionState: "connected" },
    });
    mocks.personFindFirst.mockResolvedValue(null);
    mocks.xeroTenantFindFirst.mockResolvedValue({
      last_leave_records_sync_at: new Date(),
      last_sync_error_message: null,
      leave_records_stale_since: null,
      sync_paused_at: null,
      tenant_name: "Acme Payroll AU",
    });
    render(await Page({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText(UNLINKED_PERSON_COPY)).toBeDefined();
  });
});
function calendarRange() {
  return {
    days: [
      {
        date: new Date("2026-04-15T00:00:00.000Z"),
        dayOfWeek: 3,
        events: [],
        isToday: true,
        publicHolidays: [],
      },
    ],
    people: [],
    range: {
      end: new Date("2026-04-16T00:00:00.000Z"),
      start: new Date("2026-04-15T00:00:00.000Z"),
      timezone: "Australia/Brisbane",
    },
    totalPeopleInScope: 0,
    truncated: false,
    view: "week",
    xeroConnectionState: "not_connected",
    xeroSyncFailedCount: 0,
  };
}
