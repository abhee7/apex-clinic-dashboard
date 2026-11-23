import { cn } from "@/lib/utils";

/** APEX mark: echoes the public site's "A" monogram, in brand teal + champagne. */
export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={cn("shrink-0", className)} aria-hidden>
      <defs>
        <linearGradient id="apx-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1a2b5c" />
          <stop offset="1" stopColor="#0b1533" />
        </linearGradient>
        <linearGradient id="apx-a" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5fe0cc" />
          <stop offset="1" stopColor="#14b8a6" />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="39" height="39" rx="11" fill="url(#apx-bg)" stroke="rgba(255,255,255,0.12)" />
      <path d="M11 31 20 9l9 22" fill="none" stroke="url(#apx-a)" strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14.2 24.2q5.8-4.2 11.6 0-5.8 3.5-11.6 0Z" fill="#d6be8a" />
    </svg>
  );
}

export function LogoLockup({ collapsed, dark = true }: { collapsed?: boolean; dark?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <LogoMark size={32} />
      {!collapsed && (
        <div className="min-w-0 leading-none">
          <div className={cn("font-display text-[17px] font-[560] tracking-[0.06em]", dark ? "text-white" : "text-ink-950")}>APEX</div>
          <div className={cn("mt-1 truncate text-[10.5px] font-medium uppercase tracking-[0.14em]", dark ? "text-white/45" : "text-ink-400")}>
            Speciality Clinic
          </div>
        </div>
      )}
    </div>
  );
}
