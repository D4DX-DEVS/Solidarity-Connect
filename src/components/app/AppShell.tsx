import { type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NotificationBell } from "@/components/NotificationBell";
import { AreaSwitcher } from "@/components/app/AreaSwitcher";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";

interface PageShellProps {
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}

interface PageHeroProps {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  icon: ReactNode;
  actions?: ReactNode;
  details?: ReactNode;
  className?: string;
  /** Dashboards keep their title on mobile; every other page shows logo + menu only */
  showTitleOnMobile?: boolean;
  /** Detail pages: renders a Back button below the header; this path is used when there is no in-app history */
  backTo?: string;
}

interface BackButtonProps {
  fallback: string;
  className?: string;
}

interface SectionCardProps {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}

interface MetricCardProps {
  title: string;
  value: string;
  detail?: string;
  icon: LucideIcon;
  tone?: "primary" | "success" | "warning" | "danger" | "neutral";
  className?: string;
  onClick?: () => void;
}

const toneClasses: Record<NonNullable<MetricCardProps["tone"]>, string> = {
  primary: "text-primary bg-primary/10",
  success: "text-success bg-success/10",
  warning: "text-warning bg-warning/10",
  danger: "text-destructive bg-destructive/10",
  neutral: "text-info bg-info/10",
};

function PageShell({ children, className, contentClassName }: PageShellProps) {
  return (
    <div className={cn("app-page", className)}>
      <main className={cn("app-main", contentClassName)}>{children}</main>
    </div>
  );
}

function BackButton({ fallback, className }: BackButtonProps) {
  const navigate = useNavigate();
  // ponytail: history back keeps the list's filters/page; deep links (idx 0) go to the fallback
  const goBack = () => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate(fallback));
  return (
    <Button type="button" variant="outline" size="sm" onClick={goBack} className={cn("self-start", className)}>
      <ArrowLeft className="mr-1.5 h-4 w-4" />
      Back
    </Button>
  );
}

function PageHero({ title, subtitle, eyebrow, icon, actions, details, className, showTitleOnMobile = false, backTo }: PageHeroProps) {
  const { userRole } = useAuth();
  return (
    <>
    {/* ponytail: mobile shows the header only on dashboards; other pages rely on BottomNav */}
    <section className={cn("hero-card", !showTitleOnMobile && "max-lg:hidden", className)}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
          {/* ponytail: brand logo everywhere; per-page icon prop kept for API compat but unused */}
          <img src="/logo-icon.png" alt="Solidarity Connect logo" className="h-12 w-12 shrink-0 rounded-2xl border-2 border-primary bg-white object-contain p-0.5 lg:hidden" />
          {/* ponytail: eyebrow dropped for uniform h-20 header; prop kept for API compat */}
          <div className={cn("min-w-0 space-y-0.5", !showTitleOnMobile && "max-lg:hidden")}>
            <h1 className="hero-title truncate">{title}</h1>
            {subtitle ? <p className="hero-subtitle truncate">{subtitle}</p> : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {actions}
          {/* ponytail: bell only on dashboards — the mobile menu lives in the BottomNav "More" button */}
          {showTitleOnMobile && userRole !== "member" && <NotificationBell />}
        </div>
      </div>
    </section>
    {/* Murabi area switcher: outside the hero so phones (no header) see it too */}
    {!backTo ? <AreaSwitcher /> : null}
    {/* ponytail: back lives in page content, not the header — header is hidden on mobile */}
    {backTo ? <BackButton fallback={backTo} /> : null}
    {/* Details flow below the sticky header so it stays the same h-20 bar as every other page */}
    {details ? <div className="hero-details !mt-0 text-foreground">{details}</div> : null}
    </>
  );
}

/**
 * Page-level containers on phones: no frame, so the cards they hold sit straight in
 * the page gutter instead of a card inside a card. A normal card from `sm` up.
 */
export const FLAT_ON_PHONE = "max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none";

function SectionCard({ title, description, action, children, className, contentClassName }: SectionCardProps) {
  return (
    <Card className={cn("surface-card", FLAT_ON_PHONE, className)}>
      <CardHeader className="space-y-3 p-0 sm:p-6 sm:pb-0">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="text-base font-semibold tracking-tight sm:text-lg">{title}</CardTitle>
            {/* ponytail: descriptions hidden on mobile to save vertical space */}
            {description ? <CardDescription className="hidden text-sm sm:block">{description}</CardDescription> : null}
          </div>
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>
      </CardHeader>
      <CardContent className={cn("p-0 pt-3 sm:p-6 sm:pt-5", contentClassName)}>{children}</CardContent>
    </Card>
  );
}

function MetricCard({ title, value, detail, icon: Icon, tone = "neutral", className, onClick }: MetricCardProps) {
  return (
    <Card
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === "Enter" || e.key === " ") onClick(); } : undefined}
      className={cn(
        "metric-card",
        onClick && "cursor-pointer transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md",
        className,
      )}
    >
      <CardContent className="p-2.5 sm:p-4 md:p-5">
        <div className="flex items-start justify-between gap-1.5 sm:gap-3">
          <div className="min-w-0 space-y-0.5 sm:space-y-1">
            <p className="truncate text-[10px] font-medium leading-tight text-muted-foreground sm:text-[13px]">{title}</p>
            <p className="truncate text-lg font-bold leading-tight tracking-tight text-foreground sm:text-2xl md:text-[1.7rem]">{value}</p>
            {detail ? <p className="truncate text-[10px] text-muted-foreground sm:text-xs md:text-sm">{detail}</p> : null}
          </div>
          <div className={cn("metric-icon h-7 w-7 shrink-0 sm:h-10 sm:w-10", toneClasses[tone])}>
            <Icon className="h-3.5 w-3.5 sm:h-5 sm:w-5" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export { MetricCard, PageHero, PageShell, SectionCard };