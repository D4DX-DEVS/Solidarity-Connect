import { FEATURES } from "@/lib/features";
import { useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { LayoutDashboard, Users, Calendar, Star, Grip } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { getHomeRouteByRole } from "@/lib/roleRoutes";
import LogoutConfirmDialog from "@/components/LogoutConfirmDialog";
import MobileMoreSheet from "@/components/MobileMoreSheet";

const BottomNav = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { userRole, logout } = useAuth();
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const dashboardPath = getHomeRouteByRole(userRole);
  const isMeetingsAdmin = userRole === "state_admin" || userRole === "district_admin";

  // Filter nav items based on role
  const baseNavItems = [
    { icon: LayoutDashboard, label: "Dashboard", path: dashboardPath },
    // Members see the read-only directory at the same path
    { icon: Users, label: "Members", path: "/members" },
    // ponytail: admins get the single meetings workspace; others the read-only list.
    ...(FEATURES.meetings ? [{ icon: Calendar, label: "Meetings", path: isMeetingsAdmin ? "/admin/meetings-view" : "/meetings", hideForRoles: ["member"] }] : []),
    { icon: Star, label: "Leaders", path: "/leaders" },
  ];

  const navItems = baseNavItems.filter(
    item => !item.hideForRoles?.includes(userRole || "")
  );
  // ponytail: "More" is the single mobile menu — nav extras, account switch, logout.
  // The header hamburger is gone; Alerts moved to the dashboard header bell.
  const slots = navItems.length + 1;

  // ponytail: member dashboard ships its own tab bar — don't stack two
  if (location.pathname.startsWith("/member-dashboard")) return null;

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-3 pb-safe sm:bottom-5 sm:px-4 lg:hidden">
      <nav className="glass pointer-events-auto w-full max-w-md rounded-2xl px-2 py-2 shadow-lg shadow-foreground/5">
        <div className={`grid h-[4.6rem] items-center gap-1 ${slots <= 4 ? 'grid-cols-4' : slots === 5 ? 'grid-cols-5' : 'grid-cols-6'}`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.path ||
              (item.label === "Meetings" && (location.pathname.includes("/meeting") || location.pathname === "/admin/meetings-view"));

            return (
              <button
                key={item.path}
                onClick={() => navigate(item.path)}
                className={`flex h-full flex-col items-center justify-center rounded-xl px-2 transition-all duration-300 ease-spring ${isActive ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  }`}
              >
                <Icon className={`h-[22px] w-[22px] transition-all duration-300 ${isActive ? "scale-105" : ""}`} />
                <span className="mt-1 text-[10px] font-semibold tracking-wide">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            // blur first: the drawer aria-hides the page, which must not hold focus
            onClick={(e) => { e.currentTarget.blur(); setMoreOpen(true); }}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            className={`flex h-full flex-col items-center justify-center rounded-xl px-2 transition-all duration-300 ease-spring ${moreOpen ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}
          >
            <Grip className={`h-[22px] w-[22px] transition-transform duration-300 ${moreOpen ? "rotate-45 scale-110" : ""}`} />
            <span className="mt-1 text-[10px] font-semibold tracking-wide">More</span>
          </button>
        </div>
      </nav>
      <MobileMoreSheet open={moreOpen} onOpenChange={setMoreOpen} onLogout={() => setShowLogoutConfirm(true)} />
      <LogoutConfirmDialog open={showLogoutConfirm} onOpenChange={setShowLogoutConfirm} onConfirm={handleLogout} />
    </div>
  );
};

export default BottomNav;
