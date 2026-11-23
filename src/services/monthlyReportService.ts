import { apiCall } from "@/utils/api";
import type { Answers, ReportField, ReportLevel } from "@/lib/reportForm";

export interface Person {
  _id: string;
  name: string;
  role?: string;
}

/** Kind of admin at save time; missing on reports saved before it was recorded. */
export type SaverKind = "state" | "district" | "area" | "murabi" | "coordinator";

export interface HistoryEntry {
  by: Person | null;
  byKind?: SaverKind | null;
  at: string;
  action: "submitted" | "edited" | "unlocked" | "marked" | "unmarked";
  changed: number[];
}

export interface MonthlyReport {
  id: string;
  level: ReportLevel;
  year: number;
  month: number;
  formVersion: number | null;
  answers: Answers;
  submitted: boolean;
  submittedBy: Person | null;
  submittedByKind?: SaverKind | null;
  submittedAt: string | null;
  lastEditedBy: Person | null;
  lastEditedByKind?: SaverKind | null;
  lastEditedAt: string | null;
  /** Area reports: the one-click mark, null until someone marked it. */
  mark?: ReportMark | null;
  history: HistoryEntry[];
  unlockedUntil: string | null;
  unlockedBy: Person | null;
  updatedAt: string;
}

export interface ReportMark {
  value: boolean;
  by: Person | null;
  byKind: "area" | "murabi" | null;
  at: string;
}

/** One area a viewer can switch between on My Report. */
export interface ReportArea {
  id: string;
  name: string;
}

export interface PublishedForm {
  version: number;
  title: string;
  fields: ReportField[];
}

export interface MyReport {
  level: ReportLevel;
  scopeLabel: string;
  /** Area reports: the area shown and the areas the viewer can switch between (a Murabi: theirs). */
  area?: string | null;
  areas?: ReportArea[];
  period: { year: number; month: number };
  canFill: boolean;
  /** May make the one-click mark now (Murabi or Area Admin, month open). */
  canMark?: boolean;
  /** The Setup question the mark answers, if one is flagged. */
  markQuestion?: string | null;
  canEdit: boolean;
  locked: boolean;
  future: boolean;
  deadline: string;
  editableUntil: string;
  form: PublishedForm | null;
  report: MonthlyReport | null;
  /** Unit names on the area's member records, offered while naming units. */
  entrySuggestions?: string[];
  /** Per-unit heading id → unit names from the last report that listed units. */
  previousEntries?: Record<string, string[]>;
}

export interface ReportFormDraft {
  level: ReportLevel;
  title: string;
  fields: ReportField[];
  nextFieldId: number;
  version: number;
  hasUnpublishedChanges: boolean;
  deadlineDay: number;
  publishedAt: string | null;
  updatedAt: string;
}

export interface ReportSummary {
  submitted: boolean;
  reportId: string | null;
  submittedAt?: string | null;
  lastEditedAt?: string | null;
  submittedByKind?: SaverKind | null;
  lastEditedByKind?: SaverKind | null;
  unlockedUntil?: string | null;
  mark?: { value: boolean; byKind: "area" | "murabi" | null; byName: string | null; at: string };
  /** Add-up numbers keyed by field id. */
  numbers: Record<string, number>;
  /** Year view: how many of the year's months this scope submitted. */
  monthsSubmitted?: number;
  /** Area reports: each unit with its own numbers (a year adds each unit's months up). */
  units?: UnitNumbers[];
}

export interface UnitNumbers {
  name: string;
  /** Numbers keyed by field id. */
  numbers: Record<string, number>;
}

export interface AreaRow {
  id: string;
  name: string;
  report: ReportSummary;
}

export interface DistrictRow {
  id: string;
  name: string;
  report: ReportSummary;
  areas: AreaRow[];
  areasSubmitted: number;
  areaTotals: Record<string, number>;
  /** Year view: area reports submitted across all its areas and months. */
  areaMonthsSubmitted?: number;
}

export interface NumberColumn {
  id: number;
  label: string;
  /** The heading the question sits under, if any. */
  section?: string | null;
  /** The question it is shown under (attendee count under Members Meet). */
  parentId?: number | null;
  retired?: boolean;
}

export interface SubmittedCount {
  submitted: number;
  total: number;
}

export type ConsolidatedSpan = "month" | "year";

export interface Consolidated {
  span: ConsolidatedSpan;
  /** `month` is null for the year view. */
  period: { year: number; month: number | null };
  /** Months counted: 1 for a month, months started so far for a year. */
  months: number;
  current: { year: number; month: number };
  /** "areas": a Murabi — each of their areas on its own, no combined total. */
  viewer: { level: ReportLevel; view: "all" | "district" | "area" | "areas" };
  canUnlock: Record<ReportLevel, boolean>;
  columns: Record<ReportLevel, NumberColumn[]>;
  /** Empty for the year view — months are unlocked one at a time. */
  deadlines: Partial<Record<ReportLevel, string>>;
  state: ReportSummary | null;
  districts: DistrictRow[];
  totals: Record<ReportLevel, Record<string, number>>;
  counts: {
    districts: SubmittedCount;
    areas: SubmittedCount;
    /** Year view: monthly reports submitted out of those due so far. */
    months?: { district: SubmittedCount; area: SubmittedCount; state: SubmittedCount | null };
  };
}

export interface ReportDetail {
  scopeLabel: string;
  districtName: string | null;
  form: PublishedForm | null;
  report: MonthlyReport;
}

/** Error thrown by apiCall, with the server's per-field errors when it sent them. */
export type ReportApiError = Error & { status?: number; data?: { errors?: { fieldId: number; entry?: number; message: string }[] } };

const period = (year: number, month: number) => `year=${year}&month=${month}`;
const areaParam = (area?: string | null) => (area ? `&area=${encodeURIComponent(area)}` : "");

export const monthlyReportService = {
  getForms: async () => (await apiCall("/monthly-reports/forms")).data as ReportFormDraft[],

  saveForm: async (level: ReportLevel, body: { fields: ReportField[]; deadlineDay: number; title: string; updatedAt: string }) =>
    (await apiCall(`/monthly-reports/forms/${level}`, { method: "PUT", body: JSON.stringify(body) })).data as ReportFormDraft,

  publishForm: async (level: ReportLevel) =>
    (await apiCall(`/monthly-reports/forms/${level}/publish`, { method: "POST" })).data as ReportFormDraft,

  getMine: async (year: number, month: number, area?: string | null) =>
    (await apiCall(`/monthly-reports/mine?${period(year, month)}${areaParam(area)}`)).data as MyReport,

  saveMine: async (year: number, month: number, answers: Answers, updatedAt?: string, area?: string | null) =>
    (await apiCall(`/monthly-reports/mine?${period(year, month)}${areaParam(area)}`, {
      method: "PUT",
      body: JSON.stringify({ answers, updatedAt }),
    })).data as MonthlyReport,

  getStatus: async (year: number, area?: string | null) =>
    (await apiCall(`/monthly-reports/status?year=${year}${areaParam(area)}`)).data as { month: number; submitted: boolean; submittedAt: string | null; marked?: boolean }[],

  /** One-click area mark (Murabi Admin or Area Admin). */
  mark: async (body: { area?: string | null; year: number; month: number; value: boolean }) =>
    (await apiCall("/monthly-reports/mark", { method: "POST", body: JSON.stringify({ ...body, area: body.area || undefined }) })).data as MonthlyReport,

  getConsolidated: async (year: number, month: number, district?: string, span: ConsolidatedSpan = "month") =>
    (await apiCall(`/monthly-reports/consolidated?${span === "year" ? `year=${year}&period=year` : period(year, month)}${district && district !== "all" ? `&district=${district}` : ""}`)).data as Consolidated,

  getReport: async (id: string) => (await apiCall(`/monthly-reports/${id}`)).data as ReportDetail,

  unlock: async (body: { level: ReportLevel; scopeId?: string; year: number; month: number }) =>
    (await apiCall("/monthly-reports/unlock", { method: "POST", body: JSON.stringify(body) })).data as { unlockedUntil: string },
};
