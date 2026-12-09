"use client";

import { Button } from "@repo/design-system/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@repo/design-system/components/ui/popover";
import { useNotificationEvents } from "@repo/notifications/components/provider";
import {
  AlertTriangleIcon,
  BellIcon,
  CheckCircleIcon,
  InboxIcon,
  KeyRoundIcon,
  MessageCircleIcon,
  RefreshCwIcon,
  ReplyIcon,
  ShieldAlertIcon,
  UserPlusIcon,
  XCircleIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import {
  listRecentUnreadAction,
  markAllAsReadAction,
  markAsReadAction,
  refreshUnreadCountAction,
} from "@/app/(authenticated)/notifications/_actions";
import { withOrg } from "@/lib/navigation/org-url";

export interface BellNotificationItem {
  actionUrl: string | null;
  body: string;
  createdAt: string;
  iconKey: string;
  id: string;
  organisationId: string;
  organisationName: string;
  title: string;
}

interface NotificationsBellProps {
  initialRecent: BellNotificationItem[];
  initialUnreadCount: number;
}

export function NotificationsBell({
  initialRecent,
  initialUnreadCount,
}: NotificationsBellProps) {
  const router = useRouter();
  const { connectionVersion, status, subscribe } = useNotificationEvents();
  const [isPending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount);
  const [recent, setRecent] = useState(initialRecent);
  const [message, setMessage] = useState<{
    text: string;
    tone: "error" | "status";
  } | null>(null);

  useEffect(
    () =>
      subscribe((event) => {
        if (event.type === "notification.created") {
          setUnreadCount(event.payload.unreadCount);
          setRecent((items) =>
            [
              {
                actionUrl: event.payload.actionUrl,
                body: event.payload.body,
                createdAt: event.payload.createdAt,
                iconKey: iconForType(event.payload.type),
                id: event.payload.notificationId,
                organisationId: event.payload.organisationId,
                organisationName: event.payload.organisationName,
                title: event.payload.title,
              },
              ...items,
            ].slice(0, 3)
          );
        }
        if (event.type === "notification.read") {
          setUnreadCount(event.payload.unreadCount);
          setRecent((items) =>
            items.filter((item) => item.id !== event.payload.notificationId)
          );
        }
        if (event.type === "notification.all_read") {
          setUnreadCount(0);
          setRecent([]);
        }
      }),
    [subscribe]
  );

  useEffect(() => {
    if (connectionVersion === 0) {
      return;
    }
    startTransition(async () => {
      const [countResult, recentResult] = await Promise.all([
        refreshUnreadCountAction(),
        listRecentUnreadAction(),
      ]);
      if (countResult.ok) {
        setUnreadCount(countResult.value);
      }
      if (recentResult.ok) {
        setRecent(
          recentResult.value.map((item) => ({
            actionUrl: item.actionUrl,
            body: item.body,
            createdAt: item.createdAt.toISOString(),
            iconKey: item.iconKey,
            id: item.id,
            organisationId: item.organisationId,
            organisationName: item.organisationName,
            title: item.title,
          }))
        );
      }
      if (!(countResult.ok && recentResult.ok)) {
        setMessage({
          text: "Notifications could not be refreshed. Try again shortly.",
          tone: "error",
        });
      }
    });
  }, [connectionVersion]);

  const badge = useMemo(() => formatBadge(unreadCount), [unreadCount]);

  const markAll = () => {
    startTransition(async () => {
      const result = await markAllAsReadAction();
      if (result.ok) {
        setUnreadCount(0);
        setRecent([]);
        setMessage({
          text: "All notifications marked as read.",
          tone: "status",
        });
      } else {
        setMessage({ text: result.error.message, tone: "error" });
      }
    });
  };

  const openNotification = (item: BellNotificationItem) => {
    startTransition(async () => {
      const result = await markAsReadAction({
        notificationId: item.id,
      });
      if (result.ok) {
        setUnreadCount(result.value.unreadCount);
        setRecent((items) => items.filter((current) => current.id !== item.id));
        if (item.actionUrl) {
          router.push(withOrg(item.actionUrl, item.organisationId));
        }
      } else {
        setMessage({ text: result.error.message, tone: "error" });
      }
    });
  };

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <Button
          aria-label={`Notifications, ${unreadCount} unread`}
          className="text-muted-foreground hover:bg-muted hover:text-foreground relative size-11 rounded-xl"
          size="icon"
          type="button"
          variant="ghost"
        >
          <BellIcon className="size-4" />
          {badge && (
            <span className="bg-destructive text-destructive-foreground text-label-md absolute top-0.5 right-0.5 min-w-5 rounded-full px-1.5 py-0.5 text-center font-semibold">
              {badge}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 rounded-2xl p-0">
        <div className="border-border border-b p-4">
          <p className="text-body-sm font-semibold">Notifications</p>
          <p className="text-label-md text-muted-foreground">
            {unreadCount > 0 ? `${unreadCount} unread` : "No new notifications"}
          </p>
          {status === "connecting" ? (
            <p
              className="text-label-md text-muted-foreground mt-2"
              role="status"
            >
              Connecting to live notifications…
            </p>
          ) : null}
          {status === "closed" ? (
            <p
              className="text-label-md text-muted-foreground mt-2"
              role="status"
            >
              Live notifications are unavailable. Updates may be delayed.
            </p>
          ) : null}
          {message ? (
            <p
              aria-live={message.tone === "error" ? "assertive" : "polite"}
              className="text-label-md mt-2"
              role={message.tone === "error" ? "alert" : "status"}
            >
              {message.text}
            </p>
          ) : null}
        </div>
        {recent.length === 0 ? (
          <div className="text-label-lg text-muted-foreground p-4">
            No new notifications
          </div>
        ) : (
          <ul className="divide-border divide-y">
            {recent.map((item) => (
              <li key={item.id}>
                <button
                  className="hover:bg-muted focus-visible:ring-ring flex w-full items-start gap-3 p-4 text-left transition focus-visible:ring-2 focus-visible:outline-none"
                  disabled={isPending}
                  onClick={() => openNotification(item)}
                  type="button"
                >
                  <NotificationIcon iconKey={item.iconKey} />
                  <span className="min-w-0 flex-1">
                    <span className="text-label-lg block truncate font-medium">
                      {item.title}
                    </span>
                    <span className="text-label-md text-muted-foreground block truncate">
                      {item.body}
                    </span>
                    <span className="text-label-md text-muted-foreground mt-1 block">
                      {item.organisationName} · {relativeTime(item.createdAt)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="border-border flex items-center justify-between border-t p-3">
          <Button
            disabled={isPending || unreadCount === 0}
            onClick={markAll}
            size="sm"
            variant="ghost"
          >
            Mark all as read
          </Button>
          <Button asChild size="sm" variant="ghost">
            <Link href="/notifications">View all</Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function NotificationIcon({ iconKey }: { iconKey: string }) {
  const Icon = iconComponent(iconKey);
  return (
    <span className="bg-muted text-primary mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-xl">
      <Icon className="size-4" />
    </span>
  );
}

function iconComponent(iconKey: string) {
  switch (iconKey) {
    case "check-circle":
      return CheckCircleIcon;
    case "x-circle":
      return XCircleIcon;
    case "inbox-in":
      return InboxIcon;
    case "message-circle":
      return MessageCircleIcon;
    case "reply":
      return ReplyIcon;
    case "refresh-check":
      return RefreshCwIcon;
    case "alert-triangle":
      return AlertTriangleIcon;
    case "key-round":
      return KeyRoundIcon;
    case "shield-alert":
      return ShieldAlertIcon;
    case "user-plus":
      return UserPlusIcon;
    default:
      return BellIcon;
  }
}

function iconForType(type: string): string {
  switch (type) {
    case "leave_approved":
      return "check-circle";
    case "leave_declined":
      return "x-circle";
    case "leave_submitted":
      return "inbox-in";
    case "leave_info_requested":
      return "message-circle";
    case "leave_withdrawn":
      return "reply";
    case "feed_token_rotated":
      return "key-round";
    case "privacy_conflict":
      return "shield-alert";
    case "missing_alternative_contact":
      return "user-plus";
    case "sync_reconciliation_complete":
      return "refresh-check";
    default:
      return "alert-triangle";
  }
}

function formatBadge(count: number): string | null {
  if (count <= 0) {
    return null;
  }
  return count > 99 ? "99+" : String(count);
}

function relativeTime(iso: string): string {
  const deltaSeconds = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(iso)) / 1000)
  );
  if (deltaSeconds < 60) {
    return "Just now";
  }
  const deltaMinutes = Math.floor(deltaSeconds / 60);
  if (deltaMinutes < 60) {
    return `${deltaMinutes} min ago`;
  }
  const deltaHours = Math.floor(deltaMinutes / 60);
  if (deltaHours < 24) {
    return `${deltaHours} hr ago`;
  }
  const deltaDays = Math.floor(deltaHours / 24);
  return `${deltaDays} d ago`;
}
