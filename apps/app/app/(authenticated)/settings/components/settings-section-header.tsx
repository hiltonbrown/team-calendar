import type { ReactNode } from "react";

interface SettingsSectionHeaderProps {
  action?: ReactNode;
  description: string;
  title: string;
}

export const SettingsSectionHeader = ({
  title,
  description,
  action,
}: SettingsSectionHeaderProps) => (
  <div className="flex items-start justify-between gap-4 pb-6">
    <div className="space-y-1">
      <p className="text-label-sm text-muted-foreground font-medium tracking-wider uppercase">
        Configuration
      </p>
      <h2 className="text-title-lg font-semibold tracking-tight">{title}</h2>
      <p className="text-body-sm text-muted-foreground">{description}</p>
    </div>
    {action ? <div className="shrink-0 pt-1">{action}</div> : null}
  </div>
);
