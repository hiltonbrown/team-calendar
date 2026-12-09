"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { SubscribeUrlField } from "./subscribe-url-field";

export function SubscribeUrlPanel({
  feedName,
  onDone,
  url,
}: {
  feedName: string;
  onDone: () => void;
  url: string;
}) {
  return (
    <div className="bg-primary-container text-on-primary-container rounded-2xl p-4">
      <div className="text-label-lg font-semibold">Feed created</div>
      <p className="text-body-sm mt-1">
        Copy this URL into your calendar app. You can return to the feed at any
        time to copy it again.
      </p>
      <div className="mt-3">
        <SubscribeUrlField feedName={feedName} url={url} />
      </div>
      <div className="mt-3">
        <Button onClick={onDone} type="button" variant="secondary">
          Open feed
        </Button>
      </div>
    </div>
  );
}
