import { useLocation, useNavigate } from "react-router-dom";
import { ChevronRight, Loader2, LogOut, Repeat, type LucideIcon } from "lucide-react";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { useAuth } from "@/contexts/AuthContext";
import { getRoleDisplay, getRoleLabel } from "@/lib/adminKinds";
import { getMoreNavItems } from "@/lib/navSections";
import { useAccountSwitch } from "@/hooks/useAccountSwitch";
import { PoweredByLine } from "@/components/shared/PoweredBy";
import { cn } from "@/lib/utils";

export interface MoreSheetItem {
  key: string;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  active?: boolean;
  badge?: number;
}

interface MobileMoreSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLogout: () => void;
  /** Override the route-based page tiles (member dashboard uses in-page views). */
  items?: MoreSheetItem[];
  /** Extra line under the name, e.g. area · district. */
  subtitle?: string;
}

/** Mobile "More" bottom sheet: profile, tile grid of extra pages, account switch, logout. */
function MobileMoreSheet({ open, onOpenChange, onLogout, items: customItems, subtitle }: MobileMoreSheetProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, userRole } = useAuth();
  const { others, switchingId, handleSwitch } = useAccountSwitch();
  const items: MoreSheetItem[] =
    customItems ??
    getMoreNavItems(userRole).map((item) => ({
      key: item.path,
      label: item.label,
      icon: item.icon,
      onSelect: () => navigate(item.path),
      active: location.pathname === item.path,
    }));
  const roleLabel = userRole ? getRoleLabel(userRole, user?.adminKind) : "";
  const name = user?.name || roleLabel;

  // ponytail: no empty slots — 1 tile = a full-width row, 2/4 = halves, else thirds;
  // flex-grow lets a short last row (e.g. 7 = 3+3+1) stretch across instead of leaving gaps.
  const single = items.length === 1;
  const tileBasis = items.length === 2 || items.length === 4 ? "basis-[calc(50%-0.25rem)]" : "basis-[calc((100%-1rem)/3)]";

  const pick = (item: MoreSheetItem) => {
    onOpenChange(false);
    item.onSelect();
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[88dvh] rounded-t-[1.75rem] border-border/60 lg:hidden">
        <div className="overflow-y-auto px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-4">
          {/* Profile */}
          <div className="flex items-center gap-3 rounded-2xl bg-gradient-to-br from-primary/10 via-primary/5 to-transparent p-3.5">
            {user?.avatar ? (
              <img src={user.avatar} alt="" className="h-12 w-12 shrink-0 rounded-full object-cover shadow-sm shadow-primary/30" />
            ) : (
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary text-lg font-bold text-primary-foreground shadow-sm shadow-primary/30">
                {(name || "U").trim().charAt(0).toUpperCase()}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <DrawerTitle className="truncate text-base font-bold leading-tight">{name}</DrawerTitle>
              <DrawerDescription className="mt-1 flex min-w-0 items-center gap-1.5 text-xs">
                <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 font-semibold text-primary">{roleLabel}</span>
                {user?.phone && <span className="truncate">{user.phone}</span>}
              </DrawerDescription>
              {subtitle && <p className="mt-1 truncate text-xs text-muted-foreground">{subtitle}</p>}
            </div>
          </div>

          {/* Pages */}
          {items.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {items.map((item) => {
                const active = Boolean(item.active);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => pick(item)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex grow rounded-2xl border transition-all active:scale-[0.97]",
                      single
                        ? "min-h-14 basis-full items-center gap-3 px-3.5 py-2.5 text-left"
                        : cn(tileBasis, "min-h-[5.25rem] flex-col items-center justify-center gap-2 px-1.5 py-3 text-center"),
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                      active
                        ? "border-primary/30 bg-primary/10 text-primary"
                        : "border-border/60 bg-card text-foreground hover:border-primary/20 hover:bg-primary/5",
                    )}
                  >
                    <span
                      className={cn(
                        "relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
                        active ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary",
                      )}
                    >
                      <item.icon className="h-[18px] w-[18px]" />
                      {item.badge ? (
                        <span className="absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground ring-2 ring-card">
                          {item.badge > 99 ? "99+" : item.badge}
                        </span>
                      ) : null}
                    </span>
                    <span className={cn("line-clamp-2 font-semibold leading-tight", single ? "flex-1 text-sm" : "text-[11.5px]")}>{item.label}</span>
                    {single && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" />}
                  </button>
                );
              })}
            </div>
          )}

          {/* Switch account */}
          {others.length > 0 && (
            <div className="mt-5">
              <p className="mb-2 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <Repeat className="h-3.5 w-3.5" />
                Switch account
              </p>
              <div className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/60 bg-card">
                {others.map((account) => {
                  const { icon: Icon } = getRoleDisplay(account.role, account.adminKind);
                  const busy = switchingId === account.id;
                  return (
                    <button
                      key={account.id}
                      type="button"
                      disabled={Boolean(switchingId)}
                      onClick={async () => {
                        await handleSwitch(account);
                        onOpenChange(false);
                      }}
                      className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-primary/5 focus-visible:bg-primary/5 focus-visible:outline-none disabled:opacity-60"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-foreground/80">
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{account.label}</span>
                        {account.scope && (
                          <span className="block truncate text-xs text-muted-foreground">{account.scope}</span>
                        )}
                      </span>
                      {busy ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Logout + credit */}
          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onLogout();
            }}
            className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-destructive/20 bg-destructive/5 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/30"
          >
            <LogOut className="h-4 w-4" />
            Logout
          </button>

          <div className="mt-3 flex justify-center">
            <PoweredByLine />
          </div>
        </div>
      </DrawerContent>
    </Drawer>
  );
}

export default MobileMoreSheet;
