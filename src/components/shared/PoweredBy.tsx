import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";

export const D4DX_URL = "https://d4dx.co";
export const SOLIDARITY_SITE_URL = "https://solidarityym.org/";

interface PoweredByProps {
  /** "light" for pale backgrounds, "dark" for the dark brand panel. */
  tone?: "light" | "dark";
  /** Icon-only chip (collapsed sidebar rail). */
  compact?: boolean;
  className?: string;
}

/** "Powered by D4DX Innovation LLP" credit, opens d4dx.co in a new tab. */
/** Slim one-line credit for page footers (mobile login). */
export function PoweredByLine({ className }: { className?: string }) {
  return (
    <a
      href={D4DX_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Powered by D4DX Innovation LLP (opens d4dx.co)"
      className={cn(
        "group inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] text-stone-400 transition-colors hover:text-stone-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2b4fd1]/40",
        className,
      )}
    >
      <span>Powered by</span>
      <img src="/d4dx-icon.png" alt="" className="h-3.5 w-3.5 object-contain" />
      <span className="font-semibold text-stone-500 group-hover:text-[#2b4fd1]">D4DX Innovation LLP</span>
    </a>
  );
}

function PoweredBy({ tone = "light", compact = false, className }: PoweredByProps) {
  const dark = tone === "dark";
  return (
    <a
      href={D4DX_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Powered by D4DX Innovation LLP (opens d4dx.co)"
      title="Powered by D4DX Innovation LLP"
      className={cn(
        "group flex items-center rounded-xl border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2b4fd1]/40",
        compact ? "mx-auto h-10 w-10 justify-center" : "w-full gap-2.5 px-2.5 py-2",
        dark
          ? "border-white/[0.08] bg-white/[0.04] hover:border-white/20 hover:bg-white/[0.08]"
          : "border-stone-200/80 bg-white/70 hover:border-[#2b4fd1]/30 hover:bg-white hover:shadow-sm",
        className,
      )}
    >
      <img
        src="/d4dx-icon.png"
        alt=""
        className={cn("shrink-0 object-contain", compact ? "h-5 w-5" : "h-7 w-7 rounded-lg bg-white p-1 ring-1 ring-stone-200/70")}
      />
      {!compact && (
        <>
          <span className="min-w-0 flex-1 leading-tight">
            <span className={cn("block text-[10px] font-medium uppercase tracking-[0.16em]", dark ? "text-stone-500" : "text-stone-400")}>
              Powered by
            </span>
            <span className={cn("block truncate text-[12.5px] font-semibold", dark ? "text-stone-200" : "text-stone-700")}>
              D4DX Innovation LLP
            </span>
          </span>
          <ArrowUpRight
            className={cn(
              "h-4 w-4 shrink-0 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5",
              dark ? "text-stone-500 group-hover:text-white" : "text-stone-400 group-hover:text-[#2b4fd1]",
            )}
          />
        </>
      )}
    </a>
  );
}

export default PoweredBy;
