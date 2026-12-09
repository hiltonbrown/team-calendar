export type SettingSaveState = "error" | "idle" | "saved" | "saving";

export function SettingSaveStatus({
  id,
  state,
}: {
  id: string;
  state: SettingSaveState;
}) {
  return (
    <p
      aria-live="polite"
      className={
        state === "error"
          ? "text-destructive text-label-md min-h-5"
          : "text-label-md text-muted-foreground min-h-5"
      }
      id={id}
    >
      {statusLabel(state)}
    </p>
  );
}

function statusLabel(state: SettingSaveState) {
  if (state === "saving") {
    return "Saving…";
  }
  if (state === "saved") {
    return "Saved";
  }
  if (state === "error") {
    return "Not saved. Try again.";
  }
  return "Changes save automatically.";
}
