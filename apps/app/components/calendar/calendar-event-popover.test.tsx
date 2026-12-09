import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CalendarEventPopover } from "./calendar-event-popover";

const CORRELATION_COPY = /correlation/iu;
const HTTP_STATUS_COPY = /HTTP 500/iu;

describe("CalendarEventPopover", () => {
  afterEach(() => cleanup());

  it("renders authorised fields and the edit link", async () => {
    render(
      <CalendarEventPopover event={event()} orgQueryValue={null}>
        <button type="button">Open</button>
      </CalendarEventPopover>
    );

    fireEvent.click(screen.getByRole("button", { name: "Open" }));

    expect(await screen.findByText("Ari Report")).toBeDefined();
    expect(screen.getByText("Annual leave")).toBeDefined();
    expect(screen.getByText("Source")).toBeDefined();
    expect(screen.getByText("Acme Restaurants")).toBeDefined();
    expect(screen.getByText("Team Calendar leave")).toBeDefined();
    expect(screen.getByText("Note")).toBeDefined();
    expect(screen.getByRole("link", { name: "View plan" })).toBeDefined();
  });

  it("shows an overnight span in the explicit organisation timezone", async () => {
    render(
      <CalendarEventPopover
        event={{
          ...event(),
          allDay: false,
          endsAt: new Date("2026-04-15T16:00:00Z"),
          startsAt: new Date("2026-04-15T13:00:00Z"),
        }}
        orgQueryValue={null}
        timezone="Australia/Brisbane"
      >
        <button type="button">Open</button>
      </CalendarEventPopover>
    );
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(
      await screen.findByText("15 April 2026, 23:00 to 16 April 2026, 02:00")
    ).toBeDefined();
  });

  it("shows plain Xero errors without raw details", async () => {
    render(
      <CalendarEventPopover
        event={{
          ...event(),
          renderTreatment: "failed",
          xeroWriteError: "Xero could not save this leave.",
        }}
        orgQueryValue={null}
      >
        <button type="button">Open</button>
      </CalendarEventPopover>
    );

    fireEvent.click(screen.getByRole("button", { name: "Open" }));

    expect(
      await screen.findByText("Xero could not save this leave.")
    ).toBeDefined();
    expect(screen.queryByText(CORRELATION_COPY)).toBeNull();
    expect(screen.queryByText(HTTP_STATUS_COPY)).toBeNull();
  });
});

function event() {
  return {
    allDay: true,
    approvalStatus: "approved",
    avatarUrl: null,
    companyId: "00000000-0000-4000-8000-000000000001",
    companyName: "Acme Restaurants",
    contactabilityStatus: "contactable",
    displayName: "Ari Report",
    endsAt: new Date("2026-04-16T00:00:00.000Z"),
    id: "00000000-0000-4000-8000-000000000099",
    isEditableByActor: true,
    notesInternal: "Note",
    personId: "00000000-0000-4000-8000-000000000011",
    privacyMode: "named",
    recordType: "annual_leave",
    recordTypeCategory: "xero_leave",
    renderTreatment: "solid",
    sourceType: "team_calendar_leave",
    startsAt: new Date("2026-04-15T00:00:00.000Z"),
    xeroWriteError: null,
  } as const;
}
