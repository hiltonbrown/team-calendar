"use client";

import type {
  RunDetail,
  SyncRunStatus,
  SyncRunType,
  SyncTriggerType,
  TenantSummary,
} from "@repo/availability";
import { Badge } from "@repo/design-system/components/ui/badge";
import { Button } from "@repo/design-system/components/ui/button";
import { useNotificationEvents } from "@repo/notifications/components/provider";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { statusToneClasses } from "@/components/availability/availability-status";
import { EmptyState } from "@/components/states/empty-state";
import { withOrg } from "@/lib/navigation/org-url";
import {
  cancelRunAction,
  dispatchManualSyncAction,
  exportFailedRecordsCsvAction,
  loadFailedRecordsPageAction,
  loadRedactedFailurePayloadAction,
  loadTimelinePageAction,
} from "../_actions";

const FIRST_LINE_PATTERN = /\r?\n/u;
type PendingAction = "cancel" | "export" | "rerun" | null;

interface SyncRunDetailClientProperties {
  detail: RunDetail;
  organisationId: string;
  orgQueryValue: string | null;
  tenantSummary: TenantSummary | null;
}

export function SyncRunDetailClient({
  detail,
  orgQueryValue,
  organisationId,
  tenantSummary,
}: SyncRunDetailClientProperties) {
  const router = useRouter();
  const { subscribe } = useNotificationEvents();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [rawPayloads, setRawPayloads] = useState<Record<string, unknown>>({});
  const [failedRecords, setFailedRecords] = useState(detail.failedRecords);
  const [failedCursor, setFailedCursor] = useState(
    detail.failedRecordsNextCursor
  );
  const [timeline, setTimeline] = useState(detail.timeline);
  const [timelineCursor, setTimelineCursor] = useState(
    detail.timelineNextCursor
  );
  const [message, setMessage] = useState<{
    text: string;
    tone: "error" | "status";
  } | null>(null);
  const [confirmRerun, setConfirmRerun] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [, startTransition] = useTransition();
  const pendingActionRef = useRef<PendingAction>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const { run } = detail;
  const runningSameType = tenantSummary?.currentRun?.runType === run.runType;
  const connectionInactive = tenantSummary?.connectionStatus !== "active";
  const rerunDisabledReason = actionDisabledReason(
    connectionInactive,
    runningSameType
  );

  const beginAction = (action: Exclude<PendingAction, null>): boolean => {
    if (pendingActionRef.current !== null) {
      return false;
    }
    pendingActionRef.current = action;
    setPendingAction(action);
    return true;
  };

  const finishAction = () => {
    pendingActionRef.current = null;
    setPendingAction(null);
  };

  const revealPayload = async (failureId: string) => {
    if (Object.hasOwn(rawPayloads, failureId)) {
      setRawPayloads((current) => {
        const next = { ...current };
        delete next[failureId];
        return next;
      });
      return;
    }
    const result = await loadRedactedFailurePayloadAction({
      failureId,
      organisationId,
      runId: run.id,
    });
    if (!result.ok) {
      setMessage({ text: result.error.message, tone: "error" });
      return;
    }
    setRawPayloads((current) => ({
      ...current,
      [failureId]: result.value.payload,
    }));
  };

  const loadMoreFailures = async () => {
    if (!failedCursor) {
      return;
    }
    const result = await loadFailedRecordsPageAction({
      cursor: failedCursor,
      organisationId,
      runId: run.id,
    });
    if (!result.ok) {
      setMessage({ text: result.error.message, tone: "error" });
      return;
    }
    setFailedRecords((current) => [...current, ...result.value.records]);
    setFailedCursor(result.value.nextCursor);
  };

  const loadMoreTimeline = async () => {
    if (!timelineCursor) {
      return;
    }
    const result = await loadTimelinePageAction({
      cursor: timelineCursor,
      organisationId,
      runId: run.id,
    });
    if (!result.ok) {
      setMessage({ text: result.error.message, tone: "error" });
      return;
    }
    setTimeline((current) => [...current, ...result.value.events]);
    setTimelineCursor(result.value.nextCursor);
  };

  useEffect(
    () =>
      subscribe((event) => {
        if (
          event.type === "sync.run_status_changed" &&
          event.payload.organisationId === organisationId &&
          event.payload.runId === run.id
        ) {
          router.refresh();
        }
      }),
    [organisationId, router, run.id, subscribe]
  );

  const rerun = () => {
    if (!run.connectionId) {
      setMessage({
        text: "This run is not linked to a Xero tenant.",
        tone: "error",
      });
      return;
    }
    if (!confirmRerun) {
      setConfirmRerun(true);
      setMessage({
        text: "Re-running starts a fresh sync. Previous failed records stay in the audit trail. Select Continue re-run to proceed.",
        tone: "status",
      });
      return;
    }
    if (!beginAction("rerun")) {
      return;
    }
    startTransition(async () => {
      try {
        setConfirmRerun(false);
        const result = await dispatchManualSyncAction({
          connectionId: run.connectionId ?? "",
          organisationId,
          runType: run.runType,
        });
        if (!result.ok) {
          setMessage({ text: result.error.message, tone: "error" });
          return;
        }
        setMessage({
          text: result.value.queued
            ? "Sync queued."
            : reasonLabel(result.value.reason),
          tone: result.value.queued ? "status" : "error",
        });
        router.refresh();
      } catch {
        setMessage({
          text: "The sync could not be queued. Try again.",
          tone: "error",
        });
      } finally {
        finishAction();
      }
    });
  };

  const cancel = () => {
    if (!beginAction("cancel")) {
      return;
    }
    startTransition(async () => {
      try {
        const result = await cancelRunAction({ organisationId, runId: run.id });
        if (!result.ok) {
          setMessage({ text: result.error.message, tone: "error" });
          return;
        }
        setMessage({ text: "Cancellation requested.", tone: "status" });
        router.refresh();
      } catch {
        setMessage({
          text: "Cancellation could not be requested. Try again.",
          tone: "error",
        });
      } finally {
        finishAction();
      }
    });
  };

  const exportCsv = () => {
    if (!beginAction("export")) {
      return;
    }
    startTransition(async () => {
      try {
        const result = await exportFailedRecordsCsvAction({
          organisationId,
          runId: run.id,
        });
        if (!result.ok) {
          setMessage({ text: result.error.message, tone: "error" });
          return;
        }
        const blob = new Blob([result.value.csvContent], {
          type: "text/csv;charset=utf-8",
        });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = result.value.filename;
        anchor.click();
        URL.revokeObjectURL(url);
        setMessage({ text: "CSV export ready.", tone: "status" });
      } catch {
        setMessage({ text: "CSV export failed. Try again.", tone: "error" });
      } finally {
        finishAction();
      }
    });
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_280px]">
      <section className="space-y-6">
        <div className="space-y-2">
          <Link
            className="text-label-lg text-muted-foreground"
            href={withOrg("/sync", orgQueryValue)}
          >
            Sync health / Run {run.id.slice(0, 8)}
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-headline-md font-semibold">
              {run.tenantName} {runTypeLabel(run.runType)}
            </h1>
            <StatusBadge status={run.status} />
            <Badge variant="secondary">
              {triggerTypeLabel(run.triggerType)}
            </Badge>
          </div>
          <p className="text-body-sm text-muted-foreground">
            Started {formatDateTime(run.startedAt)}
            {run.completedAt
              ? `, completed ${formatDateTime(run.completedAt)}`
              : ", still running"}
            , duration {formatDuration(run.durationSeconds)}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCell label="Records fetched" value={run.recordsFetched} />
          <StatCell label="Records upserted" value={run.recordsUpserted} />
          <StatCell label="Records skipped" value={run.recordsSkipped} />
          <StatCell label="Records failed" value={run.recordsFailed} />
        </div>

        {run.errorSummary ? (
          <div
            className={`text-label-lg rounded-2xl p-4 ${statusToneClasses.failed}`}
          >
            <p>{run.errorSummary}</p>
            <p className="text-muted-foreground mt-2">
              Expand failed records below for details.
            </p>
          </div>
        ) : null}

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-title-lg font-semibold">Failed records</h2>
              <p className="text-body-sm text-muted-foreground">
                Raw payloads stay collapsed unless opened by an admin or owner.
              </p>
            </div>
            {failedRecords.length > 0 && (
              <Button
                aria-busy={pendingAction === "export"}
                disabled={pendingAction !== null}
                onClick={exportCsv}
                type="button"
                variant="secondary"
              >
                {pendingAction === "export"
                  ? "Preparing CSV…"
                  : "Export as CSV"}
              </Button>
            )}
          </div>

          {failedRecords.length === 0 ? (
            <EmptyState description="This run completed without any failures." />
          ) : (
            <div className="space-y-2">
              {failedRecords.map((record) => {
                const isOpen = expanded === record.id;
                return (
                  <article className="bg-muted rounded-2xl p-4" key={record.id}>
                    <button
                      className="grid w-full gap-3 text-left md:grid-cols-[minmax(0,1fr)_auto_auto_auto]"
                      onClick={() => setExpanded(isOpen ? null : record.id)}
                      type="button"
                    >
                      <span
                        className="text-label-lg truncate font-mono"
                        title={record.sourceRemoteId ?? ""}
                      >
                        {record.sourceRemoteId ?? "No remote ID"}
                      </span>
                      <Badge variant="secondary">{record.recordType}</Badge>
                      <Badge variant="outline">{record.errorCode}</Badge>
                      <span className="text-label-lg text-muted-foreground">
                        {formatDateTime(record.createdAt)}
                      </span>
                    </button>
                    <p className="text-body-sm mt-3">
                      {firstLine(record.errorMessage)}
                    </p>
                    {isOpen && (
                      <div className="mt-4 space-y-3">
                        <p className="text-body-sm whitespace-pre-wrap">
                          {record.errorMessage}
                        </p>
                        <Button
                          onClick={() => revealPayload(record.id)}
                          size="sm"
                          type="button"
                          variant="secondary"
                        >
                          {Object.hasOwn(rawPayloads, record.id)
                            ? "Hide raw payload"
                            : "Show redacted raw payload"}
                        </Button>
                        {Object.hasOwn(rawPayloads, record.id) && (
                          <pre className="bg-background text-label-md overflow-auto rounded-xl p-3">
                            {JSON.stringify(rawPayloads[record.id], null, 2)}
                          </pre>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
              {failedCursor ? (
                <Button
                  onClick={loadMoreFailures}
                  type="button"
                  variant="secondary"
                >
                  Load more failures
                </Button>
              ) : null}
            </div>
          )}
        </section>
      </section>

      <aside className="bg-muted space-y-3 rounded-2xl p-4 xl:sticky xl:top-20 xl:self-start">
        <h2 className="font-semibold">Actions</h2>
        {message ? (
          <p
            aria-live={message.tone === "error" ? "assertive" : "polite"}
            className="text-body-sm text-muted-foreground"
            role={message.tone === "error" ? "alert" : "status"}
          >
            {message.text}
          </p>
        ) : null}
        <Button
          aria-busy={pendingAction === "rerun"}
          aria-describedby="rerun-sync-description"
          className="w-full"
          disabled={pendingAction !== null || rerunDisabledReason !== null}
          onClick={rerun}
          type="button"
        >
          {rerunActionLabel(pendingAction, confirmRerun)}
        </Button>
        <p
          className="text-body-sm text-muted-foreground"
          id="rerun-sync-description"
        >
          {rerunDisabledReason ??
            "Starts a fresh sync and keeps this run in the audit trail."}
        </p>
        {run.status === "running" && (
          <div className="space-y-2">
            <Button
              aria-busy={pendingAction === "cancel"}
              aria-describedby="cancel-sync-description"
              className="w-full"
              disabled={pendingAction !== null}
              onClick={cancel}
              type="button"
              variant="secondary"
            >
              {pendingAction === "cancel"
                ? "Requesting cancellation…"
                : "Cancel running sync"}
            </Button>
            <p
              className="text-body-sm text-muted-foreground"
              id="cancel-sync-description"
            >
              Stops future work after the current operation reaches a safe
              point.
            </p>
          </div>
        )}
        {timeline.length > 0 && (
          <Button
            className="w-full"
            onClick={() => setTimelineOpen((value) => !value)}
            type="button"
            variant="secondary"
          >
            View timeline
          </Button>
        )}
        {timelineOpen ? (
          <ol className="text-label-lg space-y-2">
            {timeline.map((event) => (
              <li key={event.id}>
                <p className="font-medium">{event.action}</p>
                <p className="text-muted-foreground">
                  {formatDateTime(event.createdAt)}
                </p>
              </li>
            ))}
            {timelineCursor ? (
              <li>
                <Button
                  onClick={loadMoreTimeline}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  Load more timeline events
                </Button>
              </li>
            ) : null}
          </ol>
        ) : null}
      </aside>
    </div>
  );
}

function StatCell({ label, value }: { label: string; value: number }) {
  const isFailed = label === "Records failed" && value > 0;
  return (
    <div
      className={`rounded-2xl p-4 ${isFailed ? "bg-error-container" : "bg-muted"}`}
    >
      <p
        className={`text-headline-md font-semibold ${isFailed ? "text-destructive" : ""}`}
      >
        {value}
      </p>
      <p
        className={`text-body-sm mt-1 ${isFailed ? "text-destructive" : "text-muted-foreground"}`}
      >
        {label}
      </p>
    </div>
  );
}

function StatusBadge({ status }: { status: SyncRunStatus }) {
  const className = {
    cancelled: statusToneClasses.private,
    failed: statusToneClasses.failed,
    partial_success: statusToneClasses.holiday,
    running: `${statusToneClasses.manual} motion-safe:animate-pulse`,
    succeeded: statusToneClasses.leave,
  }[status];
  return (
    <Badge className={`border-0 ring-1 ${className}`}>
      {status.replaceAll("_", " ")}
    </Badge>
  );
}

function runTypeLabel(runType: SyncRunType): string {
  return {
    approval_state_reconciliation: "Approval reconciliation",
    leave_balances: "Leave balances",
    leave_records: "Leave records",
    people: "People",
  }[runType];
}

function triggerTypeLabel(triggerType: SyncTriggerType): string {
  return {
    manual: "Manual",
    scheduled: "Scheduled",
    webhook: "Webhook",
  }[triggerType];
}

function actionDisabledReason(
  connectionInactive: boolean,
  runningSameType: boolean
): string | null {
  if (connectionInactive) {
    return "Reconnect Xero in Settings before re-running this sync.";
  }
  if (runningSameType) {
    return "Another run of this type is already running.";
  }
  return null;
}

function rerunActionLabel(
  pendingAction: PendingAction,
  confirmRerun: boolean
): string {
  if (pendingAction === "rerun") {
    return "Queuing re-run…";
  }
  if (confirmRerun) {
    return "Continue re-run";
  }
  return "Re-run this sync";
}

function reasonLabel(reason?: string): string {
  if (reason === "connection_not_active") {
    return "Reconnect Xero before running this sync.";
  }
  if (reason === "tenant_sync_paused") {
    return "Resume Xero syncing before running this sync.";
  }
  if (reason === "dispatch_not_wired") {
    return "This sync job is not registered yet.";
  }
  return "Sync was not queued.";
}

function firstLine(value: string): string {
  return value.split(FIRST_LINE_PATTERN)[0] ?? value;
}

function formatDateTime(value: Date): string {
  return new Intl.DateTimeFormat("en-AU", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function formatDuration(seconds: number | null): string {
  if (seconds === null) {
    return "Running";
  }
  if (seconds < 60) {
    return `${seconds}s`;
  }
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
