import { SectionCard } from "@/components/app/AppShell";
import { markedByLine } from "@/lib/reportMarks";
import type { Consolidated } from "@/services/monthlyReportService";
import { NumberList, ReportStatus, RowActions, type UnlockTarget } from "./ConsolidatedBreakdown";

interface MurabiAreaCardsProps {
  data: Consolidated;
  onView: (reportId: string) => void;
  onUnlock: (target: UnlockTarget) => void;
}

/**
 * A Murabi's consolidated view: one card per area with its own status, mark and
 * numbers. Their areas are never added together.
 */
export function MurabiAreaCards({ data, onView, onUnlock }: MurabiAreaCardsProps) {
  const areas = data.districts.flatMap((d) => d.areas);
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {areas.map((area) => (
        <SectionCard
          key={area.id}
          title={area.name}
          description={area.report.mark ? markedByLine(area.report.mark, area.report.mark.byName) : "Not marked yet."}
          className="h-full"
        >
          <div className="flex h-full flex-col gap-3">
            <ReportStatus data={data} report={area.report} />
            {area.report.submitted ? (
              <NumberList columns={data.columns.area} numbers={area.report.numbers} />
            ) : (
              <p className="text-sm text-muted-foreground">
                {data.span === "year" ? "No month submitted yet." : "The Area Admin has not submitted this report yet."}
              </p>
            )}
            <div className="mt-auto">
              <RowActions data={data} level="area" report={area.report} scopeId={area.id} name={area.name} onView={onView} onUnlock={onUnlock} />
            </div>
          </div>
        </SectionCard>
      ))}
    </div>
  );
}
