import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { ConfirmDialogHost } from "@/components/shared/ConfirmDialog";
import { PWAInstallBanner } from "@/components/PWAInstallBanner";
import { PWAUpdatePrompt } from "@/components/PWAUpdatePrompt";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, Outlet } from "react-router-dom";
import { AuthProvider } from "./contexts/AuthProvider";
import { useAuth } from "./contexts/AuthContext";
import { FEATURES } from "./lib/features";
import ProtectedRoute from "./components/ProtectedRoute";
import AppSidebar from "./components/app/AppSidebar";
import BottomNav from "./components/BottomNav";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import StateAdmin from "./pages/StateAdmin";
import DistrictAdmin from "./pages/DistrictAdmin";
import MasterData from "./pages/MasterData";
import TransferApprovals from "./pages/TransferApprovals";
import CreateMeetingAgenda from "./pages/CreateMeetingAgenda";
import MeetingDetail from "./pages/MeetingDetail";
import Members from "./pages/Members";
import MemberDirectory from "./pages/MemberDirectory";
import Archives from "./pages/Archives";
import MemberDetail from "./pages/MemberDetail";
import EditMemberDetails from "./pages/EditMemberDetails";
import AddMember from "./pages/AddMember";
import Meetings from "./pages/Meetings";
import Requests from "./pages/Requests";
import Notifications from "./pages/Notifications";
import EditNotification from "./pages/EditNotification";
import NotificationDetail from "./pages/NotificationDetail";
import BaithulDataView from "./pages/BaithulDataView";
import Reports from "./pages/Reports";

import AdminMeetingsView from "./pages/AdminMeetingsView";
import MemberDashboard from "./pages/MemberDashboard";
import MemberCardPage from "./pages/MemberCardPage";
import UserManagement from "./pages/UserManagement";
import RoleManagement from "./pages/RoleManagement";
import Leaders from "./pages/Leaders";
import OrgFiles from "./pages/OrgFiles";
import NotFound from "./pages/NotFound";
import { useAreaScope } from "./lib/areaScope";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        // Never retry on 4xx client errors (401, 403, 404, 429, etc.)
        const status = (error as { status?: number } | null)?.status ?? 0;
        if (status >= 400 && status < 500) return false;
        return failureCount < 3;
      },
      // ponytail: one global cache policy instead of per-hook staleTime.
      // Cached data paints instantly on revisit; refetch runs in background.
      // staleTime must stay 0 for that background refetch to happen: edits go
      // through direct API calls that never invalidate these caches, so a
      // non-zero value shows pre-edit Members/Leaders lists after saving.
      staleTime: 0,
      gcTime: 30 * 60 * 1000,
      refetchOnWindowFocus: false,
    },
  },
});

// Persistent layout: sidebar stays mounted across route changes (no remount flash)
// ponytail: BottomNav lives here so every protected page keeps the mobile footer
const AppLayout = () => {
  // A different account gets a freshly mounted page, so no page state or query
  // observer carries over from the previous account
  const { user } = useAuth();
  // Same for a Murabi switching area: the page remounts and refetches for that area.
  const area = useAreaScope();
  return (
    <>
      <AppSidebar />
      <Outlet key={`${user?.id}:${area ?? "all"}`} />
      <BottomNav />
    </>
  );
};

// Admins get the managed members list; the member login gets a read-only directory
const MembersPage = () => (useAuth().userRole === "member" ? <MemberDirectory /> : <Members />);

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <TooltipProvider>
        <Toaster />
        {/* Undo toasts: centred, above the floating bottom nav on phones; room for several so none hides its Undo */}
        <Sonner position="bottom-center" mobileOffset={{ bottom: 116 }} visibleToasts={6} />
        <ConfirmDialogHost />
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Navigate to="/login" replace />} />
            <Route path="/login" element={<Login />} />
            <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<ProtectedRoute requiredRoles={['group_admin']}><Dashboard /></ProtectedRoute>} />
            <Route path="/state-admin" element={<ProtectedRoute requiredRoles={['state_admin']}><StateAdmin /></ProtectedRoute>} />
            {/* Districts and Groups pages merged into Master Data — keep old links working */}
            <Route path="/state-admin/districts" element={<Navigate to="/state-admin/master-data" replace />} />
            <Route path="/state-admin/groups" element={<Navigate to="/state-admin/master-data?tab=areas" replace />} />
            <Route path="/state-admin/master-data" element={<ProtectedRoute requiredRoles={['state_admin', 'district_admin']}><MasterData /></ProtectedRoute>} />
            <Route path="/state-admin/transfer-approvals" element={<ProtectedRoute requiredRoles={['state_admin', 'district_admin']}><TransferApprovals /></ProtectedRoute>} />
            {/* ponytail: agenda list folded into the single meetings workspace */}
            <Route path="/state-admin/meeting-agenda" element={<Navigate to={FEATURES.meetings ? "/admin/meetings-view" : "/"} replace />} />
            <Route path="/state-admin/create-meeting" element={FEATURES.meetings ? <ProtectedRoute requiredRoles={['state_admin', 'district_admin']}><CreateMeetingAgenda /></ProtectedRoute> : <Navigate to="/" replace />} />
            <Route path="/state-admin/meeting/:id" element={FEATURES.meetings ? <ProtectedRoute requiredRoles={['state_admin', 'district_admin']}><MeetingDetail /></ProtectedRoute> : <Navigate to="/" replace />} />
            <Route path="/state-admin/edit-notification/:id" element={<ProtectedRoute requiredRoles={['state_admin']}><EditNotification /></ProtectedRoute>} />
            <Route path="/state-admin/notification/:id" element={<ProtectedRoute requiredRoles={['state_admin']}><NotificationDetail /></ProtectedRoute>} />
            {/* Baithul Maal is switched off app-wide (lib/features) — old links land on the dashboard */}
            <Route path="/state-admin/baithul-data" element={FEATURES.baithulMaal ? <ProtectedRoute requiredRoles={['state_admin', 'district_admin', 'group_admin']}><BaithulDataView /></ProtectedRoute> : <Navigate to="/" replace />} />
            <Route path="/reports" element={<ProtectedRoute requiredRoles={['state_admin', 'district_admin', 'group_admin']}><Reports /></ProtectedRoute>} />

            <Route path="/admin/meetings-view" element={FEATURES.meetings ? <ProtectedRoute requiredRoles={['state_admin', 'district_admin']}><AdminMeetingsView /></ProtectedRoute> : <Navigate to="/" replace />} />
            <Route path="/district-admin" element={<ProtectedRoute requiredRoles={['district_admin']}><DistrictAdmin /></ProtectedRoute>} />
            <Route path="/members" element={<ProtectedRoute><MembersPage /></ProtectedRoute>} />
            {/* Age-over members (by birth year and term) — state admin only */}
            <Route path="/archives" element={<ProtectedRoute requiredRoles={['state_admin']}><Archives /></ProtectedRoute>} />
            <Route path="/member/:id" element={<ProtectedRoute><MemberDetail /></ProtectedRoute>} />
            <Route path="/member/:id/card" element={<ProtectedRoute requiredRoles={['state_admin', 'district_admin', 'group_admin']}><MemberCardPage /></ProtectedRoute>} />
            {/* Adding/editing members is state-admin only; district and area admins view */}
            <Route path="/member/:id/edit" element={<ProtectedRoute requiredRoles={['state_admin']}><EditMemberDetails /></ProtectedRoute>} />
            <Route path="/add-member" element={<ProtectedRoute requiredRoles={['state_admin']}><AddMember /></ProtectedRoute>} />
            <Route path="/meetings" element={FEATURES.meetings ? <ProtectedRoute><Meetings /></ProtectedRoute> : <Navigate to="/" replace />} />
            <Route path="/requests" element={<ProtectedRoute><Requests /></ProtectedRoute>} />
            <Route path="/notifications" element={<ProtectedRoute><Notifications /></ProtectedRoute>} />
            <Route path="/member-dashboard" element={<ProtectedRoute requiredRoles={['member']}><MemberDashboard /></ProtectedRoute>} />
            {/* District admins: the Murabi Admins of their own district only */}
            <Route path="/state-admin/users" element={<ProtectedRoute requiredRoles={['state_admin', 'district_admin']}><UserManagement /></ProtectedRoute>} />
            <Route path="/role-management" element={<ProtectedRoute requiredRoles={['state_admin', 'district_admin', 'group_admin']}><RoleManagement /></ProtectedRoute>} />
            <Route path="/leaders" element={<ProtectedRoute><Leaders /></ProtectedRoute>} />
            {/* ponytail: announcements are a tab on the merged alerts page */}
            <Route path="/announcements" element={<Navigate to="/notifications" replace />} />
            {/* Targets, Consolidation and the member census were replaced by monthly Reports. */}
            {["/consolidation", "/my-targets", "/personal-targets", "/state-admin/group-reports"].map(path => (
              <Route key={path} path={path} element={<Navigate to="/reports" replace />} />
            ))}
            <Route path="/org-files" element={<ProtectedRoute><OrgFiles /></ProtectedRoute>} />
            </Route>
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
        <PWAInstallBanner />
        <PWAUpdatePrompt />
      </TooltipProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
