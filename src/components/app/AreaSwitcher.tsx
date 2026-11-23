import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Layers } from "lucide-react";

import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMurabiAreaScope } from "@/hooks/useMurabiAreaScope";
import { setAreaScope, useAreaScope } from "@/lib/areaScope";
import { cn } from "@/lib/utils";

const ALL = "all";

/**
 * Murabi area switcher: "All my areas" or one of them. Shown only to a Murabi Admin
 * with 2+ areas. Changing it drops cached data so every page refetches for the area.
 */
export function AreaSwitcher({ className }: { className?: string }) {
  const queryClient = useQueryClient();
  const stored = useAreaScope();
  const { areas, selected } = useMurabiAreaScope();

  useEffect(() => {
    if (stored && !selected) setAreaScope(null);
  }, [stored, selected]);

  if (areas.length < 2) return null;

  const change = (value: string) => {
    queryClient.removeQueries();
    setAreaScope(value === ALL ? null : value);
  };

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Layers className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <Label htmlFor="murabi-area-switcher" className="sr-only">Area</Label>
      <Select value={selected ?? ALL} onValueChange={change}>
        <SelectTrigger id="murabi-area-switcher" className="h-11 w-full min-w-[12rem] sm:h-9 sm:w-auto">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>All my areas ({areas.length})</SelectItem>
          {areas.map((area) => (
            <SelectItem key={area.group} value={area.group}>{area.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
