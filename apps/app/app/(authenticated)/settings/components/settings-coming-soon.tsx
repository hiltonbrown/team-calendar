import { Card, CardContent } from "@repo/design-system/components/ui/card";
import { LockIcon } from "lucide-react";

interface SettingsComingSoonProps {
  feature: string;
}

export const SettingsComingSoon = ({ feature }: SettingsComingSoonProps) => (
  <Card
    className="bg-muted/40 rounded-2xl border border-dashed"
    variant="plain"
  >
    <CardContent className="flex items-center gap-3 p-4">
      <div className="bg-muted flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
        <LockIcon
          className="text-muted-foreground h-4 w-4"
          strokeWidth={1.75}
        />
      </div>
      <div>
        <p className="text-body-sm font-medium">{feature}</p>
        <p className="text-label-md text-muted-foreground">
          Not available in the manual MVP
        </p>
      </div>
    </CardContent>
  </Card>
);
