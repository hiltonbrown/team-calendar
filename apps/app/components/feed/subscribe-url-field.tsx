"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { Input } from "@repo/design-system/components/ui/input";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";

export function SubscribeUrlField({
  description,
  feedName,
  url,
}: {
  description?: string;
  feedName: string;
  url: string | null;
}) {
  const [copyStatus, setCopyStatus] = useState<"copied" | "error" | "idle">(
    "idle"
  );

  const copy = async () => {
    if (!url) {
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopyStatus("copied");
      window.setTimeout(() => setCopyStatus("idle"), 2000);
    } catch {
      setCopyStatus("error");
    }
  };

  return (
    <div className="space-y-2">
      <div>
        <div className="text-label-lg font-medium">Subscribe URL</div>
        {description ? (
          <p className="text-label-md text-muted-foreground mt-1">
            {description}
          </p>
        ) : null}
      </div>
      {url ? (
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            aria-label={`Subscribe URL for ${feedName}`}
            className="text-label-md min-w-0 font-mono"
            onFocus={(event) => event.currentTarget.select()}
            readOnly
            value={url}
          />
          <Button onClick={copy} type="button" variant="secondary">
            {copyStatus === "copied" ? (
              <CheckIcon className="mr-2 size-4" />
            ) : (
              <CopyIcon className="mr-2 size-4" />
            )}
            {copyStatus === "copied" ? "Copied" : "Copy URL"}
          </Button>
        </div>
      ) : (
        <p className="bg-background text-body-sm text-muted-foreground rounded-xl p-3">
          No active subscribe URL
        </p>
      )}
      {copyStatus === "copied" ? (
        <p className="text-body-sm" role="status">
          Subscribe URL copied.
        </p>
      ) : null}
      {copyStatus === "error" ? (
        <p className="text-body-sm text-destructive" role="alert">
          Could not copy the URL. Select the URL and copy it manually.
        </p>
      ) : null}
    </div>
  );
}
