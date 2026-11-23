import { useState } from "react";
import { Archive, Building2, UserCog, Users } from "lucide-react";
import { useNavigate } from "react-router-dom";
import HeaderWithLogout from "@/components/HeaderWithLogout";
import { ActionQueue } from "@/components/dashboard/ActionQueue";
import { ChartCard } from "@/components/dashboard/ChartCard";
import { DistrictDrilldownSheet } from "@/components/dashboard/DistrictDrilldownSheet";
import { HierarchyScorecard } from "@/components/dashboard/HierarchyScorecard";
import {
  DashboardToolbar, KpiSparkCard, MembersByUnitCard, MembershipTrendCard, MemberStatusCard, QueueTrendLayout,
  RecentActivityCard,
} from "@/components/dashboard/DashboardWidgets";
import { meetingItems, reportItems, requestItem, transferItem, uncoveredAreasItem, uncoveredMurabiItem } from "@/components/dashboard/actionItems";
import { adminsDetail, formatNumber, percent } from "@/components/dashboard/chartTheme";
import { useAuth } from "@/contexts/AuthContext";
import {
  hasTrend, useDashboardOverview, useDashboardSummary, useMembershipTrend, useRecentActivity, type HierarchyRow,
} from "@/hooks/useDashboardOverview";

const SCORECARD_ID = "district-scorecard";

const StateAdmin = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const overviewQuery = useDashboardOverview(user?.id);
  const summaryQuery = useDashboardSummary(user?.id);
  const overview = overviewQuery.data;
  const summary = summaryQuery.data;
  const trendQuery = useMembershipTrend(user?.id, overview?.members.total);
  const showTrend = hasTrend(trendQuery.data) || trendQuery.isError;
  const recentQuery = useRecentActivity(user?.id, "district");
  const [drillDistrict, setDrillDistrict] = useState<HierarchyRow | null>(null);

  // A failed load must read as unknown, never as a real zero.
  const show = (value: string) => (overviewQuery.isPending ? "…" : overviewQuery.isError ? "—" : value);
  const note = (text: string) => (overviewQuery.isPending ? "Loading…" : overviewQuery.isError ? "Couldn't load" : text);
  const overviewState = { overview, loading: overviewQuery.isPending, error: overviewQuery.isError, onRetry: () => overviewQuery.refetch() };

  const members = overview?.members;
  const deltas = overview?.deltas;
  // Everyone on the roll, archived included, whether or not the API counts them in total
  const archivedCount = members?.archived ?? 0;
  const rollCount = (members?.total ?? 0) + (members?.includesArchived ? 0 : archivedCount);
  const scrollToScorecard = () => document.getElementById(SCORECARD_ID)?.scrollIntoView({ behavior: "smooth", block: "start" });

  const actions = [
    ...transferItem(summary, "state"),
    ...requestItem(summary),
    ...reportItems(overview, scrollToScorecard),
    ...uncoveredAreasItem(overview, "/state-admin/users"),
    ...uncoveredMurabiItem(overview, "/state-admin/master-data?tab=areas&areas_murabi=none"),
    ...meetingItems(summary, "/admin/meetings-view"),
  ];

  return (
    <div className="app-page">
      <HeaderWithLogout
        title={`Welcome back, ${user?.name?.trim().split(" ")[0] || "Admin"}`}
        subtitle="Here's the latest overview of your state activity"
        showTitleOnMobile
      />

      <main className="app-main space-y-3 pb-28 pt-3 sm:space-y-4 sm:pt-4">
        <DashboardToolbar report={overview?.report} loading={overviewQuery.isPending} />

        {/* Phones and tablets: two by two; desktop: four across */}
        <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" aria-label="Key figures">
          <KpiSparkCard
            title="Total Members"
            value={show(formatNumber(rollCount))}
            detail={note(`Includes ${formatNumber(archivedCount)} in archives`)}
            icon={Users}
            tone="primary"
            spark={(trendQuery.data ?? []).map((p) => p.total)}
            delta={deltas?.members}
            deltaWindowDays={deltas?.windowDays}
            loading={overviewQuery.isPending}
            onClick={() => navigate("/members")}
          />
          <KpiSparkCard
            title="Areas"
            value={show(formatNumber(overview?.areas.total ?? 0))}
            detail={note(`Across ${overview?.children.rows.length ?? 0} districts`)}
            icon={Building2}
            tone="neutral"
            delta={deltas?.areas}
            deltaWindowDays={deltas?.windowDays}
            loading={overviewQuery.isPending}
            onClick={() => navigate("/state-admin/master-data?tab=areas")}
          />
          <KpiSparkCard
            title="Admins"
            value={show(formatNumber(overview?.admins.total ?? 0))}
            detail={note(adminsDetail(overview, "state"))}
            icon={UserCog}
            tone="warning"
            delta={deltas?.admins}
            deltaWindowDays={deltas?.windowDays}
            loading={overviewQuery.isPending}
            onClick={() => navigate("/state-admin/users")}
          />
          {/* Age-over members: part of Total Members above; this card counts them on their own */}
          <KpiSparkCard
            title="Archives"
            value={show(formatNumber(members?.archived ?? 0))}
            detail={note("Age over by birth year")}
            icon={Archive}
            tone="muted"
            loading={overviewQuery.isPending}
            onClick={() => navigate("/archives")}
          />
        </section>

        {/* Admin cover and monthly report gaps live in the queue only (no separate coverage card) */}
        <QueueTrendLayout
          queue={(
            <ActionQueue
              items={actions}
              loading={summaryQuery.isPending || overviewQuery.isPending}
              error={summaryQuery.isError || overviewQuery.isError}
              onRetry={() => { summaryQuery.refetch(); overviewQuery.refetch(); }}
            />
          )}
          trend={showTrend ? (
            <MembershipTrendCard
              points={trendQuery.data ?? []}
              error={trendQuery.isError}
              onRetry={() => trendQuery.refetch()}
            />
          ) : null}
        >
          <MembersByUnitCard {...overviewState} unit="District" stackAtLg={!showTrend} />
          <MemberStatusCard {...overviewState} stackAtLg={!showTrend} />
        </QueueTrendLayout>

        {/* Full width: the six-column table clips inside a two-thirds column */}
        <section id={SCORECARD_ID} className="scroll-mt-20">
          <ChartCard
            title="District Performance"
            description="Members, active rate and monthly report by district — tap a district for its areas"
            error={overviewQuery.isError}
            onRetry={() => overviewQuery.refetch()}
            contentClassName="p-0 pt-0 sm:p-0 sm:pt-0"
            flatOnPhone
          >
            <HierarchyScorecard
              rows={overview?.children.rows ?? []}
              level="district"
              loading={overviewQuery.isPending}
              onSelect={setDrillDistrict}
              report={overview?.report}
            />
          </ChartCard>
        </section>

        <RecentActivityCard
          items={recentQuery.data ?? []}
          loading={recentQuery.isPending}
          error={recentQuery.isError}
          onRetry={() => recentQuery.refetch()}
          onViewAll={() => navigate("/members")}
        />
      </main>

      <DistrictDrilldownSheet accountId={user?.id} district={drillDistrict} onClose={() => setDrillDistrict(null)} report={overview?.report} />
    </div>
  );
};

export default StateAdmin;
