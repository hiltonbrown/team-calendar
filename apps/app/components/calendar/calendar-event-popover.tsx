"use client";

import type { CalendarEvent } from "@repo/availability";
import { getAvailabilityRecordLabel } from "@repo/core";
import { Button } from "@repo/design-system/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@repo/design-system/components/ui/popover";
import { AlertTriangleIcon, XIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { statusToneClasses } from "@/components/availability/availability-status";
import { withOrg } from "@/lib/navigation/org-url";
import { calendarEventSourceLabel } from "./calendar-event-provenance";
import { formatCalendarEventDateRange } from "./calendar-local-time";

interface CalendarEventPopoverProps {
  children: ReactNode;
  event: CalendarEvent;
  orgQueryValue: string | null;
  timezone?: string;
}

export function CalendarEventPopover({
  children,
  event,
  timezone = "UTC",
}: CalendarEventPopoverProps) {
  const recordTypeLabel =
    event.recordType === "private"
      ? "Private"
      : getAvailabilityRecordLabel(event.recordType);

  return (
    <Popover>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-80 rounded-2xl p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-foreground font-semibold">{event.displayName}</p>
            <p className="text-body-sm text-muted-foreground">
              {recordTypeLabel}
            </p>
          </div>
          {event.renderTreatment === "failed" && (
            <AlertTriangleIcon className="text-destructive size-4" />
          )}
        </div>

        <dl className="text-label-lg mt-4 grid gap-3">
          {event.companyName ? (
            <Detail label="Company" value={event.companyName} />
          ) : null}
          <Detail label="Status" value={statusLabel(event.approvalStatus)} />
          <Detail label="Source" value={calendarEventSourceLabel(event)} />
          <Detail
            label="When"
            value={formatCalendarEventDateRange(event, timezone)}
          />
          {event.contactabilityStatus ? (
            <Detail
              label="Contactability"
              value={labelForValue(event.contactabilityStatus)}
            />
          ) : null}
          {event.notesInternal ? (
            <Detail label="Notes" value={event.notesInternal} />
          ) : null}
        </dl>

        {event.xeroWriteError ? (
          <div
            className={`text-label-lg mt-4 rounded-2xl p-3 ${statusToneClasses.failed}`}
          >
            {event.xeroWriteError}
          </div>
        ) : null}

        <div className="mt-4 flex justify-end">
          {event.isEditableByActor ? (
            <Button asChild size="sm" variant="secondary">
              <Link href={withOrg(`/plans/${event.id}/edit`, event.companyId)}>
                View plan
              </Link>
            </Button>
          ) : (
            <span className="bg-muted text-label-lg text-muted-foreground inline-flex items-center gap-2 rounded-xl px-3 py-2">
              <XIcon className="size-3" />
              View-only access
            </span>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-label-md text-muted-foreground font-medium tracking-wide uppercase">
        {label}
      </dt>
      <dd className="text-foreground mt-0.5">{value}</dd>
    </div>
  );
}

function labelForValue(value: string): string {
  return value
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    approved: "Approved",
    draft: "Draft",
    submitted: "Pending",
    xero_sync_failed: "Xero sync failed",
  };
  return labels[status] ?? labelForValue(status);
}
