import { useAuth } from "@/contexts/AuthContext";
import type { MurabiArea } from "@/contexts/AuthContext";
import { isMurabiAdmin } from "@/lib/adminKinds";
import { useAreaScope } from "@/lib/areaScope";

/** A Murabi's areas and the one picked in the area switcher (null = all their areas). */
export function useMurabiAreaScope(): { areas: MurabiArea[]; selected: string | null } {
  const { user } = useAuth();
  const selected = useAreaScope();
  const areas = isMurabiAdmin(user) ? user?.murabiAreas ?? [] : [];
  // A stored area no longer on their list (removed by an admin) counts as "all".
  const active = selected && areas.some((a) => a.group === selected) ? selected : null;
  return { areas, selected: active };
}
