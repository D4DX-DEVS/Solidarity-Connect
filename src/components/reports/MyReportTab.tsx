import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Clock, Loader2, Lock, Pencil, Save, Send } from "lucide-react";
import { SectionCard } from "@/components/app/AppShell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { MonthPicker } from "@/components/ui/month-picker";
import { EmptyState, ErrorState } from "@/components/shared/StateMessage";
import { useToast } from "@/hooks/use-toast";
import { confirmAction } from "@/lib/confirm";
import { cn } from "@/lib/utils";
import { ReportFormView } from "./ReportFormView";
import { ReportHistory } from "./ReportHistory";
import { AreaChips, MarkPanel, type AreaMonthStatus } from "./AreaMark";
import { useMurabiAreaScope } from "@/hooks/useMurabiAreaScope";
import {
  LEVEL_LABELS, MONTH_NAMES, answersForSubmit, errorKey, formatDate, formatDateTime, fromMonthValue,
  periodLabel, toMonthValue, validateReport, withEntries, type Answers, type ReportErrors,
} from "@/lib/reportForm";
import { monthlyReportService, type MyReport, type ReportApiError } from "@/services/monthlyReportService";

const SHORT_MONTHS = MONTH_NAMES.map(m => m.slice(0, 3));

/** The caller's own monthly report: pick a month, see who filled it, fill or edit it. */
export function MyReportTab({ month, onMonthChange }: { month: string; onMonthChange: (value: string) => void }) {
  const { toast } = useToast();
  const { year, month: monthNumber } = fromMonthValue(month);
  const [data, setData] = useState<MyReport | null>(null);
  const [status, setStatus] = useState<{ month: number; submitted: boolean }[]>([]);
  const [answers, setAnswers] = useState<Answers>({});
  const [errors, setErrors] = useState<ReportErrors>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // A submitted report opens read-only; Edit (confirmed) unlocks it until it is saved or cancelled
  const [editing, setEditing] = useState(false);
  // A Murabi has one report per area: which one is shown (starts on the area switcher's pick)
  const { selected: switcherArea } = useMurabiAreaScope();
  const [area, setArea] = useState<string | null>(switcherArea);
  const [areaStatus, setAreaStatus] = useState<Record<string, AreaMonthStatus>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setErrors({});
    setEditing(false);
    try {
      const [mine, months] = await Promise.all([
        monthlyReportService.getMine(year, monthNumber, area),
        monthlyReportService.getStatus(year, area),
      ]);
      setData(mine);
      setStatus(months);
      setAnswers(startingAnswers(mine));
      // Several areas: each one's submitted / marked state for the chips (best effort)
      if ((mine.areas?.length ?? 0) > 1) {
        monthlyReportService.getConsolidated(year, monthNumber)
          .then((tree) => setAreaStatus(Object.fromEntries(tree.districts.flatMap((d) => d.areas).map((a) => [
            a.id, { submitted: a.report.submitted, marked: Boolean(a.report.mark?.value) },
          ]))))
          .catch(() => setAreaStatus({}));
      }
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load the report");
    } finally {
      setLoading(false);
    }
  }, [year, monthNumber, area]);

  const mark = async (value: boolean) => {
    if (!data) return;
    try {
      const report = await monthlyReportService.mark({ area: data.area, year, month: monthNumber, value });
      setData({ ...data, report });
      if (data.area) setAreaStatus(prev => ({ ...prev, [data.area as string]: { submitted: Boolean(report.submitted), marked: value } }));
      toast({ title: value ? "Marked" : "Mark removed", description: `${data.scopeLabel} · ${periodLabel(year, monthNumber)}` });
    } catch (error) {
      toast({ title: "Not saved", description: error instanceof Error ? error.message : "Could not save the mark", variant: "destructive" });
      if ((error as ReportApiError).status === 409) load();
    }
  };

  useEffect(() => { load(); }, [load]);

  // Keep the picked month in view on the phone strip (sideways only, the page does not move)
  const stripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = stripRef.current;
    const chip = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !chip || strip.scrollWidth <= strip.clientWidth) return;
    strip.scrollTo({ left: chip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2 });
  }, [monthNumber]);

  const dirty = useMemo(
    () => JSON.stringify(answers) !== JSON.stringify(data?.report?.answers || {}),
    [answers, data],
  );

  const startEditing = async () => {
    const confirmed = await confirmAction({
      title: "Edit this submitted report?",
      description: "The saved answers open for changes. Nothing changes until you save, and every save is recorded in the history.",
      itemName: periodLabel(year, monthNumber),
      confirmLabel: "Edit report",
      tone: "primary",
      icon: Pencil,
    });
    if (confirmed) setEditing(true);
  };

  const cancelEditing = async () => {
    if (dirty) {
      const confirmed = await confirmAction({
        title: "Discard your changes?",
        description: "The report goes back to its saved answers.",
        confirmLabel: "Discard",
        cancelLabel: "Keep editing",
        tone: "warning",
      });
      if (!confirmed) return;
    }
    if (data) setAnswers(startingAnswers(data));
    setErrors({});
    setEditing(false);
  };

  const save = async () => {
    if (!data?.form) return;
    const found = validateReport(data.form.fields, answers);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      toast({ title: "Check the highlighted answers", variant: "destructive" });
      return;
    }
    const updating = Boolean(data.report?.submitted);
    const confirmed = await confirmAction({
      title: updating ? "Save changes to this report?" : "Submit this report?",
      description: updating
        ? "The saved report is replaced with these answers. The change is recorded in the history."
        : `It is saved as this month's report for your scope. You can still edit it until ${formatDate(data.editableUntil)}.`,
      itemName: periodLabel(year, monthNumber),
      confirmLabel: updating ? "Save changes" : "Submit report",
      tone: "primary",
      icon: updating ? Save : Send,
    });
    if (!confirmed) return;
    setSaving(true);
    try {
      const report = await monthlyReportService.saveMine(
        year, monthNumber, answersForSubmit(data.form.fields, answers), data.report?.submitted ? data.report.updatedAt : undefined, data.area,
      );
      setData({ ...data, report });
      setAnswers(startingAnswers({ ...data, report }));
      setEditing(false);
      setStatus(prev => prev.map(s => (s.month === monthNumber ? { ...s, submitted: true } : s)));
      toast({ title: updating ? "Report updated" : "Report submitted", description: periodLabel(year, monthNumber) });
    } catch (error) {
      const err = error as ReportApiError;
      if (err.data?.errors?.length) setErrors(Object.fromEntries(err.data.errors.map(e => [errorKey(e.fieldId, e.entry), e.message])));
      toast({ title: "Not saved", description: err.message, variant: "destructive" });
      if (err.status === 409) load();
    } finally {
      setSaving(false);
    }
  };

  const monthStrip = (
    // Phones: one swipeable row, the picked month scrolled into view; a 12-column grid from sm up
    <div
      ref={stripRef}
      className="relative flex gap-1.5 overflow-x-auto [scrollbar-width:none] sm:grid sm:grid-cols-12 sm:overflow-visible [&::-webkit-scrollbar]:hidden"
      aria-label={`Months of ${year}`}
    >
      {SHORT_MONTHS.map((label, i) => {
        const m = i + 1;
        const done = status.find(s => s.month === m)?.submitted;
        const selected = m === monthNumber;
        return (
          <button
            key={label}
            type="button"
            onClick={() => onMonthChange(toMonthValue(year, m))}
            aria-pressed={selected}
            aria-label={`${MONTH_NAMES[i]}${done ? ", submitted" : ""}`}
            className={cn(
              "flex min-h-11 min-w-12 shrink-0 flex-col items-center justify-center rounded-lg border text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:min-w-0",
              selected ? "border-primary bg-primary text-primary-foreground"
                : done ? "border-success/40 bg-success/10 text-success" : "hover:bg-muted",
            )}
          >
            {label}
            {done ? <CheckCircle2 className="mt-0.5 size-3" aria-hidden /> : null}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-4">
      <SectionCard
        title={data ? `${data.scopeLabel} · ${LEVEL_LABELS[data.level]} report` : "My report"}
        description={(data?.areas?.length ?? 0) > 1
          ? "One report per area each month. You or the Area Admin can fill it, and you mark it."
          : data?.canMark && !data.canFill
            ? "One report per month. The Area Admin fills it; you mark it."
            : "One shared report per month. Any admin of your scope can fill or update it."}
        action={<MonthPicker value={month} onChange={onMonthChange} className="w-40" />}
      >
        <div className="space-y-3">
          {data?.areas && data.areas.length > 1 ? (
            <AreaChips areas={data.areas} selected={data.area ?? null} onSelect={setArea} status={areaStatus} />
          ) : null}
          {monthStrip}
        </div>
      </SectionCard>

      {loading ? (
        <SectionCard title={periodLabel(year, monthNumber)}>
          <div className="space-y-4">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="space-y-2"><Skeleton className="h-4 w-48" /><Skeleton className="h-11 w-48" /></div>
            ))}
          </div>
        </SectionCard>
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={load} />
      ) : data && !data.form ? (
        <EmptyState title="No report form yet" description="The state admin has not published this report form. Check back later." />
      ) : data && data.form ? (
        <SectionCard
          title={periodLabel(year, monthNumber)}
          description={data.form.title || undefined}
          action={<StatusBadge data={data} />}
        >
          <div className="space-y-5">
            <StatusLine data={data} editing={editing} onEdit={startEditing} />

            {data.level === "area" ? (
              <MarkPanel
                areaName={data.scopeLabel}
                periodLabel={periodLabel(year, monthNumber)}
                mark={data.report?.mark}
                canMark={Boolean(data.canMark)}
                question={data.markQuestion}
                onMark={mark}
              />
            ) : null}

            {data.canEdit && data.report?.submitted && !editing ? (
              <ReportFormView fields={data.form.fields} answers={data.report.answers} />
            ) : data.canEdit ? (
              <>
                <ReportFormView
                  fields={data.form.fields}
                  answers={answers}
                  onChange={setAnswers}
                  errors={errors}
                  disabled={saving}
                />
                <div className="sticky bottom-20 z-10 flex justify-end gap-2 md:bottom-4">
                  {editing ? (
                    <Button variant="outline" onClick={cancelEditing} disabled={saving} className="min-h-11 bg-background shadow-lg">
                      Cancel
                    </Button>
                  ) : null}
                  <Button onClick={save} disabled={saving || (editing && !dirty)} className="min-h-11 gap-2 shadow-lg">
                    {saving ? <Loader2 className="size-4 animate-spin" /> : editing ? <Save className="size-4" /> : <Send className="size-4" />}
                    {editing ? "Save changes" : "Submit report"}
                  </Button>
                </div>
              </>
            ) : data.report?.submitted ? (
              <ReportFormView fields={data.form.fields} answers={data.report.answers} />
            ) : (
              <EmptyState
                title="Not submitted"
                description={data.canFill ? "This month can no longer be filled." : "Your area admin has not filled this month's report yet."}
              />
            )}

            {data.report ? <ReportHistory history={data.report.history} fields={data.form.fields} /> : null}
          </div>
        </SectionCard>
      ) : null}
    </div>
  );
}

/** The answers to edit: the saved ones, with per-unit sections started (last month's unit names, or one unit). */
function startingAnswers(data: MyReport): Answers {
  const saved = data.report?.answers || {};
  return data.form && data.canEdit ? withEntries(data.form.fields, saved, data.previousEntries) : saved;
}

/** Who saved it, so a Murabi sees at a glance that the Area Admin already did (and vice versa). */
const SAVER_LABELS: Record<string, string> = {
  state: "State Admin", district: "District Admin", area: "Area Admin", murabi: "Murabi Admin", coordinator: "Coordinator",
};
const withKind = (name: string, kind?: string | null) => (kind && SAVER_LABELS[kind] ? `${name} (${SAVER_LABELS[kind]})` : name);

function StatusBadge({ data }: { data: MyReport }) {
  if (data.report?.submitted) {
    const by = data.level === "area" ? SAVER_LABELS[data.report.submittedByKind || ""] : "";
    return <Badge className="gap-1 bg-success text-success-foreground hover:bg-success"><CheckCircle2 className="size-3.5" />{by ? `Submitted by ${by}` : "Submitted"}</Badge>;
  }
  return <Badge variant="outline" className="gap-1"><Clock className="size-3.5" />Not submitted</Badge>;
}

interface StatusLineProps {
  data: MyReport;
  editing: boolean;
  /** Unlocks a saved report for changes (asks first). */
  onEdit: () => void;
}

function StatusLine({ data, editing, onEdit }: StatusLineProps) {
  const r = data.report;
  const lines: string[] = [];
  if (r?.submitted && r.submittedBy) lines.push(`Submitted by ${withKind(r.submittedBy.name, r.submittedByKind)} on ${formatDateTime(r.submittedAt)}`);
  if (r?.lastEditedBy) lines.push(`Last edited by ${withKind(r.lastEditedBy.name, r.lastEditedByKind)} on ${formatDateTime(r.lastEditedAt)}`);

  return (
    <div className="space-y-1 rounded-lg bg-muted/40 px-3 py-2 text-xs sm:space-y-1.5 sm:py-2.5 sm:text-sm">
      {lines.map(line => <p key={line}>{line}</p>)}
      {data.future ? (
        <p className="flex items-center gap-1.5 text-muted-foreground"><Lock className="size-3.5" />This month has not started yet.</p>
      ) : data.locked ? (
        <p className="flex items-center gap-1.5 text-muted-foreground"><Lock className="size-3.5" />Locked since {formatDate(data.deadline)}. A higher level can unlock it.</p>
      ) : data.canEdit && r?.submitted && !editing ? (
        <div className="flex items-center justify-between gap-3">
          <p className="flex min-w-0 items-center gap-1.5 text-muted-foreground"><Lock className="size-3.5 shrink-0" />Saved · editable until {formatDate(data.editableUntil)}</p>
          <Button size="sm" onClick={onEdit} className="min-h-11 shrink-0 gap-1.5 sm:min-h-9">
            <Pencil className="size-4" />
            Edit
          </Button>
        </div>
      ) : editing ? (
        <p className="flex items-center gap-1.5 font-medium text-primary"><Pencil className="size-3.5" />Editing the saved report. Save or cancel when done.</p>
      ) : data.canFill ? (
        <p className="flex items-center gap-1.5 text-muted-foreground"><Clock className="size-3.5" />Editable until {formatDate(data.editableUntil)}.</p>
      ) : (
        <p className="text-muted-foreground">You can view this report. Only area admins fill it.</p>
      )}
    </div>
  );
}
