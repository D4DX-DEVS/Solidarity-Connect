import { useState } from "react";
import { BadgeCheck, CheckCircle2, Circle, Loader2, Undo2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { markerKindLabel } from "@/lib/adminKinds";
import { confirmAction } from "@/lib/confirm";
import { markedByLine } from "@/lib/reportMarks";
import { cn } from "@/lib/utils";
import type { ReportArea, ReportMark } from "@/services/monthlyReportService";

/** One area's state for the picked month, as the chips show it. */
export interface AreaMonthStatus {
  submitted: boolean;
  marked: boolean;
}

interface AreaChipsProps {
  areas: ReportArea[];
  selected: string | null;
  onSelect: (id: string) => void;
  /** Per area id; missing while it loads. */
  status: Record<string, AreaMonthStatus>;
}

/** A Murabi's areas for My Report: one report per area, with submitted / marked for the month. */
export function AreaChips({ areas, selected, onSelect, status }: AreaChipsProps) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Areas">
      {areas.map((area) => {
        const s = status[area.id];
        const active = area.id === selected;
        const state = s ? `${s.submitted ? "submitted" : "not submitted"}, ${s.marked ? "marked" : "not marked"}` : "";
        return (
          <button
            key={area.id}
            type="button"
            onClick={() => onSelect(area.id)}
            aria-pressed={active}
            aria-label={`${area.name}${state ? `, ${state}` : ""}`}
            className={cn(
              "flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9",
              active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
            )}
          >
            {s?.marked ? <BadgeCheck className="size-4" aria-hidden /> : s?.submitted ? <CheckCircle2 className="size-4" aria-hidden /> : <Circle className="size-4 opacity-50" aria-hidden />}
            {area.name}
          </button>
        );
      })}
    </div>
  );
}

interface MarkPanelProps {
  areaName: string;
  periodLabel: string;
  mark: ReportMark | null | undefined;
  canMark: boolean;
  /** The Setup question the mark answers, when one is flagged. */
  question?: string | null;
  onMark: (value: boolean) => Promise<void>;
}

/** The one-click area mark: who marked it, and Mark / Remove mark for a Murabi or the Area Admin. */
export function MarkPanel({ areaName, periodLabel, mark, canMark, question, onMark }: MarkPanelProps) {
  const [busy, setBusy] = useState(false);
  const marked = Boolean(mark?.value);

  const run = async (value: boolean) => {
    const confirmed = await confirmAction({
      title: value ? `Mark ${areaName} for ${periodLabel}?` : `Remove the mark from ${areaName}?`,
      description: value
        ? `${question ? `This answers "${question}" with Yes. ` : ""}Everyone who sees this area's report sees who marked it.`
        : "The area goes back to not marked. The change is recorded in the history.",
      confirmLabel: value ? "Mark" : "Remove mark",
      tone: value ? "primary" : "warning",
      icon: value ? BadgeCheck : Undo2,
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await onMark(value);
    } finally {
      setBusy(false);
    }
  };

  if (!canMark && !mark) return null;

  return (
    <div className="flex flex-col gap-2 rounded-lg border px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-0.5 text-sm">
        <div className="flex items-center gap-1.5 font-medium">
          {marked ? <BadgeCheck className="size-4 text-success" aria-hidden /> : <Circle className="size-4 text-muted-foreground" aria-hidden />}
          {marked ? "Marked" : "Not marked"}
          {marked && mark?.byKind ? <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">{markerKindLabel(mark.byKind)}</Badge> : null}
        </div>
        {mark ? <p className="text-xs text-muted-foreground">{markedByLine(mark, mark.by?.name)}</p> : null}
        {question ? <p className="text-xs text-muted-foreground">Mark = {question}</p> : null}
      </div>
      {canMark ? (
        <Button
          size="sm"
          variant={marked ? "outline" : "default"}
          onClick={() => run(!marked)}
          disabled={busy}
          className="min-h-11 shrink-0 gap-1.5 sm:min-h-9"
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : marked ? <Undo2 className="size-4" /> : <BadgeCheck className="size-4" />}
          {marked ? "Remove mark" : "Mark"}
        </Button>
      ) : null}
    </div>
  );
}
