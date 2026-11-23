import { useMemo } from "react";
import { NavLink } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ExternalLink, LogOut, PanelLeftClose, PanelLeftOpen, Sparkles } from "lucide-react";
import { useData } from "@/data/store";
import { useOverlay } from "@/components/ui";
import { useAuth } from "@/auth";
import { cn } from "@/lib/utils";
import { toISODate } from "@/lib/utils";
import { LogoLockup, LogoMark } from "./Logo";
import { NAV_INSIGHTS, NAV_MAIN, NAV_SYSTEM, type NavItem } from "./nav";

function useBadges() {
  const { db } = useData();
  return useMemo(() => {
    const today = toISODate(new Date());
    return {
      newLeads: db.leads.filter((l) => l.status === "New").length,
      todayAppointments: db.appointments.filter((a) => a.date === today && a.status !== "Cancelled" && a.status !== "No-show").length,
      pendingPayments: db.payments.filter((p) => p.status === "Pending" || p.status === "Partial").length,
    };
  }, [db.leads, db.appointments, db.payments]);
}

function NavRow({ item, collapsed, badge, onNavigate }: { item: NavItem; collapsed: boolean; badge?: number; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.to === "/"}
      onClick={onNavigate}
      title={collapsed ? item.label : undefined}
      aria-label={collapsed ? item.label : undefined}
      className={({ isActive }) =>
        cn(
          "group relative flex h-9 items-center gap-3 rounded-[10px] px-2.5 text-[13.5px] font-medium transition-colors duration-150",
          isActive ? "text-white" : "text-white/55 hover:bg-white/[0.045] hover:text-white/90",
          collapsed && "justify-center px-0",
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <motion.span
              layoutId="nav-active"
              className="absolute inset-0 rounded-[10px] bg-gradient-to-r from-white/[0.10] to-white/[0.05] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]"
              transition={{ type: "spring", stiffness: 520, damping: 40 }}
            />
          )}
          {isActive && !collapsed && <span className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-brand-400" />}
          <Icon size={17} strokeWidth={isActive ? 2.1 : 1.85} className={cn("relative shrink-0", isActive && "text-brand-300")} />
          {!collapsed && <span className="relative flex-1 truncate">{item.label}</span>}
          {!!badge && !collapsed && (
            <span
              className={cn(
                "relative min-w-[20px] rounded-full px-1.5 text-center text-[11px] font-semibold leading-[18px] tabular",
                item.badgeKey === "newLeads" ? "bg-brand-500/90 text-navy-950" : "bg-white/[0.09] text-white/70",
              )}
            >
              {badge}
            </span>
          )}
          {!!badge && collapsed && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-brand-400" />}
        </>
      )}
    </NavLink>
  );
}

function Section({ label, collapsed, children }: { label: string; collapsed: boolean; children: React.ReactNode }) {
  return (
    <div className="space-y-0.5">
      {collapsed ? (
        <div className="mx-auto my-2 h-px w-6 bg-white/10" />
      ) : (
        <div className="px-2.5 pb-1.5 pt-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/45">{label}</div>
      )}
      {children}
    </div>
  );
}

export function SidebarContent({ collapsed, onToggle, onNavigate }: { collapsed: boolean; onToggle?: () => void; onNavigate?: () => void }) {
  const badges = useBadges();
  const { db } = useData();
  const { logout } = useAuth();
  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-navy-900 text-white">
      {/* ambient glow */}
      <div className="pointer-events-none absolute -left-24 -top-24 h-64 w-64 rounded-full bg-brand-500/[0.13] blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -right-24 h-72 w-72 rounded-full bg-champagne-400/[0.07] blur-3xl" />

      <div className={cn("relative flex h-16 shrink-0 items-center px-4", collapsed ? "justify-center px-0" : "justify-between")}>
        {collapsed ? <LogoMark size={32} /> : <LogoLockup />}
        {onToggle && !collapsed && (
          <button onClick={onToggle} aria-label="Collapse sidebar" className="hidden rounded-lg p-1.5 text-white/40 transition-colors hover:bg-white/[0.06] hover:text-white lg:block">
            <PanelLeftClose size={16} />
          </button>
        )}
      </div>

      {/* Clinic card */}
      {!collapsed && (
        <div className="relative mx-3 mb-3 rounded-xl bg-white/[0.045] p-3 ring-1 ring-white/[0.06]">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-400 opacity-50" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-brand-400" />
            </span>
            <span className="text-[12px] font-medium text-white/85">Bibwewadi, Pune</span>
          </div>
          <p className="mt-1 truncate text-[11.5px] text-white/40">{db.settings.hours}</p>
        </div>
      )}

      <nav className="scroll-thin scroll-dark relative flex-1 space-y-4 overflow-y-auto px-3 pb-3">
        <Section label="Workspace" collapsed={collapsed}>
          {NAV_MAIN.map((i) => (
            <NavRow key={i.to} item={i} collapsed={collapsed} badge={i.badgeKey ? badges[i.badgeKey] : undefined} onNavigate={onNavigate} />
          ))}
        </Section>
        <Section label="Insights" collapsed={collapsed}>
          {NAV_INSIGHTS.map((i) => (
            <NavRow key={i.to} item={i} collapsed={collapsed} onNavigate={onNavigate} />
          ))}
        </Section>
        <Section label="Clinic" collapsed={collapsed}>
          {NAV_SYSTEM.map((i) => (
            <NavRow key={i.to} item={i} collapsed={collapsed} onNavigate={onNavigate} />
          ))}
          <a
            href="../"
            target="_blank"
            rel="noopener"
            title={collapsed ? "Public website" : undefined}
            className={cn(
              "flex h-9 items-center gap-3 rounded-[10px] px-2.5 text-[13.5px] font-medium text-white/55 transition-colors hover:bg-white/[0.045] hover:text-white/90",
              collapsed && "justify-center px-0",
            )}
          >
            <ExternalLink size={17} strokeWidth={1.85} className="shrink-0" />
            {!collapsed && <span className="flex-1">Public website</span>}
          </a>
        </Section>
      </nav>

      <div className="relative shrink-0 space-y-2 p-3">
        {!collapsed && (
          <div className="rounded-xl bg-gradient-to-br from-champagne-300/[0.14] to-brand-400/[0.06] p-3 ring-1 ring-champagne-200/[0.12]">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-champagne-200">
              <Sparkles size={13} /> Demo workspace
            </div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-white/45">Data lives in this browser only. Website enquiries sync in automatically.</p>
          </div>
        )}
        <button
          onClick={logout}
          title={collapsed ? "Log out" : undefined}
          className={cn(
            "flex h-9 w-full items-center gap-3 rounded-[10px] px-2.5 text-[13.5px] font-medium text-white/55 transition-colors hover:bg-rose-500/10 hover:text-rose-200",
            collapsed && "justify-center px-0",
          )}
        >
          <LogOut size={17} strokeWidth={1.85} />
          {!collapsed && "Log out"}
        </button>
        {onToggle && collapsed && (
          <button onClick={onToggle} aria-label="Expand sidebar" className="mx-auto hidden h-9 w-9 place-items-center rounded-[10px] text-white/40 hover:bg-white/[0.06] hover:text-white lg:grid">
            <PanelLeftOpen size={16} />
          </button>
        )}
      </div>
    </div>
  );
}

/** Desktop sidebar (lg+) */
export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  return (
    <motion.aside
      initial={false}
      animate={{ width: collapsed ? 72 : 256 }}
      transition={{ type: "spring", stiffness: 380, damping: 40 }}
      className="sticky top-0 hidden h-dvh shrink-0 lg:block"
    >
      <SidebarContent collapsed={collapsed} onToggle={onToggle} />
    </motion.aside>
  );
}

/** Mobile drawer (< lg) */
export function MobileSidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const panelRef = useOverlay(open, onClose);
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[60] lg:hidden">
          <motion.div className="absolute inset-0 bg-navy-950/50 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            tabIndex={-1}
            className="absolute inset-y-0 left-0 w-[280px] max-w-[85vw] shadow-pop outline-none"
            initial={{ x: "-100%" }}
            animate={{ x: 0 }}
            exit={{ x: "-100%" }}
            transition={{ type: "spring", stiffness: 400, damping: 40 }}
          >
            <SidebarContent collapsed={false} onNavigate={onClose} />
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
