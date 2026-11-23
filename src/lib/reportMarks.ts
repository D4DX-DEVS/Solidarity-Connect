import { markerKindLabel } from "@/lib/adminKinds";
import { formatDateTime } from "@/lib/reportForm";

/** "Marked by Rashid · Murabi Admin · 12 Nov 2026, 10:20" */
export function markedByLine(mark: { value: boolean; byKind: string | null; at: string }, name?: string | null): string {
  const who = [name, markerKindLabel(mark.byKind)].filter(Boolean).join(" · ");
  return `${mark.value ? "Marked" : "Mark removed"} by ${who || "someone"} · ${formatDateTime(mark.at)}`;
}
