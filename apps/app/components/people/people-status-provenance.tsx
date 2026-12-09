import { Badge } from "@repo/design-system/components/ui/badge";
import { PencilIcon, RefreshCwIcon } from "lucide-react";
import {
  statusToneClasses,
  toneForStatusKey,
} from "@/components/availability/availability-status";

export function PeopleStatusChip({
  label,
  statusKey,
}: {
  label: string;
  statusKey: string;
}) {
  const tone = statusToneClasses[toneForStatusKey({ statusKey })];
  return (
    <span
      className={`text-label-md inline-flex items-center gap-1.5 rounded-xl px-3 py-1 font-medium ring-1 ${tone}`}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

export function PeopleProvenanceBadge({ xeroLinked }: { xeroLinked: boolean }) {
  return (
    <Badge
      className={
        xeroLinked
          ? "bg-secondary text-secondary-foreground ring-secondary-foreground/30 gap-1 border-transparent ring-1"
          : "bg-accent-container text-on-accent-container ring-on-accent-container/30 gap-1 border-transparent ring-1"
      }
      variant="secondary"
    >
      {xeroLinked ? (
        <RefreshCwIcon aria-hidden="true" className="size-3" />
      ) : (
        <PencilIcon aria-hidden="true" className="size-3" />
      )}
      {xeroLinked ? "Linked" : "Manual"}
      <span className="sr-only">
        Source: {xeroLinked ? "Synced from Xero" : "Manual entry"}.
      </span>
    </Badge>
  );
}
