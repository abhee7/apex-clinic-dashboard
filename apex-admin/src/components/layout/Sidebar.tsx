import { NavLink } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ExternalLink, LogOut, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useOverlay } from "@/components/ui";
import { useAuth } from "@/auth";
import { useShellCounts } from "@/data/api/shell";
import { canOpen, ROLE_LABEL } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { AVAILABLE_PATHS } from "@/routes";
import { LogoLockup, LogoMark } from "./Logo";
import { NAV, NAV_GROUPS, type NavItem } from "./nav";

function NavRow({ item, collapsed, badge, onNavigate }: { item: NavItem; collapsed: boolean; badge?: number; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.to === "/"}
      onClick={onNavigate}
      title={collapsed ? item.label : undefined}
      aria-label={collapsed ? (badge ? `${item.label}, ${badge}` : item.label) : undefined}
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
                item.badgeKey === "pendingRequests" || item.badgeKey === "newLeads" ? "bg-brand-500/90 text-navy-950" : "bg-white/[0.09] text-white/70",
              )}
            >
              {badge > 99 ? "99+" : badge}
            </span>
          )}
          {!!badge && collapsed && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-brand-400" />}
        </>
      )}
    </NavLink>
  );
}

export function SidebarContent({ collapsed, onToggle, onNavigate }: { collapsed: boolean; onToggle?: () => void; onNavigate?: () => void }) {
  const { role, staff, signOut } = useAuth();
  const { data: counts } = useShellCounts();
  const items = NAV.filter((n) => AVAILABLE_PATHS.has(n.to) && canOpen(role, n.area));
  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-navy-900 text-white">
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

      <nav className="scroll-thin scroll-dark relative flex-1 space-y-4 overflow-y-auto px-3 pb-3 pt-1">
        {NAV_GROUPS.map((group) => {
          const groupItems = items.filter((i) => i.group === group);
          if (!groupItems.length) return null;
          return (
            <div key={group} className="space-y-0.5">
              {collapsed ? (
                <div className="mx-auto my-2 h-px w-6 bg-white/10" />
              ) : (
                <div className="px-2.5 pb-1.5 pt-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/45">{group}</div>
              )}
              {groupItems.map((i) => (
                <NavRow key={i.to} item={i} collapsed={collapsed} badge={i.badgeKey && counts ? counts[i.badgeKey] : undefined} onNavigate={onNavigate} />
              ))}
            </div>
          );
        })}
        <a
          href="../"
          target="_blank"
          rel="noopener noreferrer"
          title={collapsed ? "Public website" : undefined}
          className={cn(
            "flex h-9 items-center gap-3 rounded-[10px] px-2.5 text-[13.5px] font-medium text-white/55 transition-colors hover:bg-white/[0.045] hover:text-white/90",
            collapsed && "justify-center px-0",
          )}
        >
          <ExternalLink size={17} strokeWidth={1.85} className="shrink-0" />
          {!collapsed && <span className="flex-1">Public website</span>}
        </a>
      </nav>

      <div className="relative shrink-0 space-y-2 p-3">
        {!collapsed && staff && (
          <div className="rounded-xl bg-white/[0.045] px-3 py-2.5 ring-1 ring-white/[0.06]">
            <p className="truncate text-[12.5px] font-medium text-white/85">{staff.full_name}</p>
            <p className="truncate text-[11.5px] text-white/45">{ROLE_LABEL[staff.role]}</p>
          </div>
        )}
        <button
          onClick={() => void signOut()}
          title={collapsed ? "Sign out" : undefined}
          aria-label={collapsed ? "Sign out" : undefined}
          className={cn(
            "flex h-9 w-full items-center gap-3 rounded-[10px] px-2.5 text-[13.5px] font-medium text-white/55 transition-colors hover:bg-rose-500/10 hover:text-rose-200",
            collapsed && "justify-center px-0",
          )}
        >
          <LogOut size={17} strokeWidth={1.85} />
          {!collapsed && "Sign out"}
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
