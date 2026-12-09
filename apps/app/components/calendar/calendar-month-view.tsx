import type { CalendarRange } from "@repo/availability";
import { Button } from "@repo/design-system/components/ui/button";
import { cn } from "@repo/design-system/lib/utils";
import Link from "next/link";
import { statusToneClasses } from "@/components/availability/availability-status";
import type { CalendarFilterInput } from "../../app/(authenticated)/calendar/_schemas";
import { CalendarCreateLauncher } from "./calendar-create-launcher";
import { CalendarEventChip } from "./calendar-event-chip";
import { calendarDayHref } from "./calendar-url-state";
import { publicHolidayLabel } from "./public-holiday-label";

interface CalendarMonthViewProps {
  actingPersonId: string | null;
  data: CalendarRange;
  filters?: CalendarFilterInput;
  maxEventsPerDay?: number;
  orgQueryValue: string | null;
  selectedPersonId: string | null;
}

const dayLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function CalendarMonthView({
  actingPersonId,
  data,
  filters,
  maxEventsPerDay = 3,
  orgQueryValue,
  selectedPersonId,
}: CalendarMonthViewProps) {
  const createPersonId = selectedPersonId ?? actingPersonId;
  const firstVisibleMonth =
    data.days[Math.min(7, data.days.length - 1)]?.date.getUTCMonth();

  return (
    <section className="space-y-3">
      {data.truncated ? (
        <div className="bg-muted text-label-lg text-muted-foreground rounded-2xl p-4">
          Showing {data.people.length} of {data.totalPeopleInScope} people.
          Narrow the scope or filters to see everyone.
        </div>
      ) : null}

      <section
        aria-label="Month calendar"
        className="bg-muted hidden overflow-x-auto rounded-2xl p-1 md:block"
      >
        <div className="grid min-w-[56rem] grid-cols-7 gap-1">
          {dayLabels.map((label) => (
            <div
              className="text-label-md text-muted-foreground p-2 text-center font-medium tracking-wide uppercase"
              key={label}
            >
              {label}
            </div>
          ))}
        </div>
        <div className="mt-1 grid min-w-[56rem] grid-cols-7 gap-1">
          {data.days.map((day) => {
            const dateOnly = day.date.toISOString().slice(0, 10);
            const visibleEvents = day.events.slice(0, maxEventsPerDay);
            const hiddenCount = day.events.length - visibleEvents.length;
            return (
              <div
                className={cn(
                  "bg-background flex min-h-36 flex-col justify-between rounded-xl p-2",
                  day.isToday && "ring-primary/30 ring-2",
                  firstVisibleMonth !== undefined &&
                    day.date.getUTCMonth() !== firstVisibleMonth &&
                    "opacity-50"
                )}
                key={dateOnly}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        "text-label-lg flex size-7 items-center justify-center rounded-xl font-medium tabular-nums",
                        day.isToday && "bg-primary text-primary-foreground",
                        day.publicHolidays.length > 0 &&
                          "decoration-on-accent-container underline decoration-2 underline-offset-4"
                      )}
                    >
                      {day.date.getUTCDate()}
                    </span>
                    {day.publicHolidays.length > 0 && (
                      <span
                        className={`text-label-md rounded-lg px-1.5 py-0.5 ${statusToneClasses.holiday}`}
                      >
                        Holiday
                      </span>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {visibleEvents.map((event) => (
                      <CalendarEventChip
                        event={event}
                        key={`${event.id}-${dateOnly}`}
                        orgQueryValue={orgQueryValue}
                        timezone={
                          data.companies.find(
                            (company) => company.id === event.companyId
                          )?.timezone ?? data.range.timezone
                        }
                      />
                    ))}
                    {hiddenCount > 0 && (
                      <Button asChild size="sm" variant="ghost">
                        <Link
                          href={calendarDayHref(
                            dateOnly,
                            filters,
                            orgQueryValue
                          )}
                        >
                          +{hiddenCount} more
                        </Link>
                      </Button>
                    )}
                  </div>
                </div>
                <CalendarCreateLauncher
                  className="mt-2 w-full"
                  date={day.date}
                  personId={createPersonId}
                  startsAt={dateOnly}
                />
              </div>
            );
          })}
        </div>
      </section>
      <section
        aria-label="Month agenda"
        className="bg-muted space-y-3 rounded-xl p-3 md:hidden"
      >
        {data.days.map((day) => {
          const dateOnly = day.date.toISOString().slice(0, 10);
          const dateLabel = new Intl.DateTimeFormat("en-AU", {
            day: "numeric",
            month: "long",
            timeZone: "UTC",
            weekday: "long",
            year: "numeric",
          }).format(day.date);
          return (
            <article
              className={cn(
                "bg-background min-w-0 rounded-xl p-3",
                day.isToday && "ring-primary/30 ring-2"
              )}
              key={dateOnly}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-title-sm font-semibold">{dateLabel}</h3>
                <Button asChild size="sm" variant="ghost">
                  <Link
                    href={calendarDayHref(dateOnly, filters, orgQueryValue)}
                  >
                    View day
                  </Link>
                </Button>
              </div>
              {day.publicHolidays.map((holiday) => (
                <p
                  className={`text-body-sm mt-2 rounded-xl px-2.5 py-1.5 ${statusToneClasses.holiday}`}
                  key={holiday.name}
                >
                  {publicHolidayLabel(holiday)}
                </p>
              ))}
              <div className="mt-2 space-y-2">
                {day.events.length > 0 ? (
                  day.events.map((event) => (
                    <CalendarEventChip
                      event={event}
                      key={`${event.id}-${dateOnly}-agenda`}
                      orgQueryValue={orgQueryValue}
                      timezone={
                        data.companies.find(
                          (company) => company.id === event.companyId
                        )?.timezone ?? data.range.timezone
                      }
                    />
                  ))
                ) : (
                  <p className="text-body-sm text-muted-foreground">
                    No leave or availability
                  </p>
                )}
              </div>
              <CalendarCreateLauncher
                className="mt-3 w-full"
                date={day.date}
                personId={createPersonId}
                startsAt={dateOnly}
              />
            </article>
          );
        })}
      </section>
    </section>
  );
}
