import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, Boxes, CalendarClock, ChevronDown, ChevronRight, CreditCard, ExternalLink, Inbox, LogOut, Menu as MenuIcon, PhoneCall, Plus, Search, Settings, CheckCircle2 } from "lucide-react";
import { useAuth } from "@/auth";
import { Avatar, Button, Menu } from "@/components/ui";
import { useShellCounts, type ShellCounts } from "@/data/api/shell";
import { useDismiss } from "@/lib/hooks";
import { canOpen, ROLE_LABEL, type Area } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { AVAILABLE_PATHS } from "@/routes";
import { QUICK_CREATE, ROUTE_LABELS } from "./nav";

function Breadcrumbs() {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const id = params.get("id");
  const label = ROUTE_LABELS[pathname] ?? "Overview";
  return (
    <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-[13px] md:flex">
      <Link to="/" className="text-ink-400 transition-colors hover:text-ink-700">APEX</Link>
      <ChevronRight size={13} className="text-ink-300" />
      <Link to={pathname} className={cn("truncate transition-colors", id ? "text-ink-400 hover:text-ink-700" : "font-medium text-ink-900")}>{label}</Link>
      {id && (
        <>
          <ChevronRight size={13} className="text-ink-300" />
          <span className="truncate font-medium text-ink-900">Record</span>
        </>
      )}
    </nav>
  );
}

/** Things that need someone's attention now, counted from live data (never an invented feed). */
const ATTENTION: { key: keyof ShellCounts; area: Area; label: (n: number) => string; to: string; icon: typeof Inbox; tone: string }[] = [
  { key: "pendingRequests", area: "appointments", label: (n) => `${n} appointment request${n === 1 ? "" : "s"} to review`, to: "/appointments?view=requests", icon: CalendarClock, tone: "bg-brand-50 text-brand-700" },
  { key: "newLeads", area: "leads", label: (n) => `${n} new enquir${n === 1 ? "y" : "ies"} not yet contacted`, to: "/leads?status=new", icon: Inbox, tone: "bg-sky-50 text-sky-700" },
  { key: "followUpsDue", area: "leads", label: (n) => `${n} follow-up${n === 1 ? "" : "s"} due today or overdue`, to: "/leads?followup=due", icon: PhoneCall, tone: "bg-amber-50 text-amber-700" },
  { key: "outstandingInvoices", area: "billing", label: (n) => `${n} invoice${n === 1 ? "" : "s"} with a balance due`, to: "/billing?status=outstanding", icon: CreditCard, tone: "bg-champagne-50 text-champagne-700" },
  { key: "lowStock", area: "inventory", label: (n) => `${n} item${n === 1 ? "" : "s"} at or below reorder level`, to: "/inventory?filter=low", icon: Boxes, tone: "bg-rose-50 text-rose-700" },
];

function AttentionMenu() {
  const { role } = useAuth();
  const { data: counts, isLoading } = useShellCounts();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss<HTMLDivElement>(open, close);
  const navigate = useNavigate();
  const rows = ATTENTION.filter((a) => canOpen(role, a.area) && AVAILABLE_PATHS.has(a.to.split("?")[0]) && (counts?.[a.key] ?? 0) > 0);
  const total = rows.reduce((s, r) => s + (counts?.[r.key] ?? 0), 0);

  return (
    <div ref={ref} className="relative">
      <Button variant="ghost" size="icon" aria-label={`Needs attention${total ? `, ${total} items` : ""}`} aria-expanded={open} onClick={() => setOpen((o) => !o)} icon={Bell} />
      {total > 0 && <span className="pointer-events-none absolute right-[9px] top-[8px] h-2 w-2 rounded-full bg-brand-500 ring-2 ring-canvas" />}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 top-[calc(100%+8px)] z-50 w-[340px] max-w-[calc(100vw-24px)] origin-top-right overflow-hidden rounded-2xl bg-white shadow-pop max-sm:fixed max-sm:inset-x-3 max-sm:top-16 max-sm:w-auto"
          >
            <div className="border-b border-line px-4 py-3">
              <p className="text-[13.5px] font-semibold text-ink-900">Needs attention</p>
              <p className="text-[12px] text-ink-500">Updated every minute from the clinic database</p>
            </div>
            <div className="p-1.5">
              {isLoading ? (
                <p className="px-4 py-8 text-center text-[13px] text-ink-500">Checking…</p>
              ) : rows.length === 0 ? (
                <div className="flex flex-col items-center px-4 py-8 text-center">
                  <CheckCircle2 size={20} className="text-brand-600" />
                  <p className="mt-2 text-[13px] font-medium text-ink-800">All caught up</p>
                  <p className="text-[12px] text-ink-500">Nothing is waiting for you right now.</p>
                </div>
              ) : (
                rows.map((r) => {
                  const Icon = r.icon;
                  return (
                    <button
                      key={r.key}
                      onClick={() => {
                        navigate(r.to);
                        setOpen(false);
                      }}
                      className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-muted/70"
                    >
                      <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg", r.tone)}>
                        <Icon size={15} />
                      </span>
                      <span className="flex-1 text-[13px] font-medium text-ink-900">{r.label(counts?.[r.key] ?? 0)}</span>
                      <ChevronRight size={14} className="text-ink-300" />
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Topbar({ onOpenMobile, onOpenSearch }: { onOpenMobile: () => void; onOpenSearch: () => void }) {
  const { staff, role, signOut } = useAuth();
  const navigate = useNavigate();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 4);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  const isMac = useMemo(() => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform), []);
  const quick = QUICK_CREATE.filter((q) => canOpen(role, q.area) && AVAILABLE_PATHS.has(q.to.split("?")[0]));
  const name = staff?.full_name ?? "";

  return (
    <header
      className={cn(
        "sticky top-0 z-40 flex h-16 items-center gap-3 border-b bg-canvas/80 px-4 backdrop-blur-xl transition-[border-color,box-shadow] sm:px-6 lg:px-8",
        scrolled ? "border-line shadow-[0_1px_0_rgb(15_23_42/0.02)]" : "border-transparent",
      )}
    >
      <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation" icon={MenuIcon} onClick={onOpenMobile} />
      <Breadcrumbs />

      <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
        <button
          onClick={onOpenSearch}
          className="group hidden h-9 w-[280px] items-center gap-2.5 rounded-[10px] bg-white px-3 text-[13px] text-ink-400 shadow-[0_1px_2px_rgb(15_23_42/0.04)] ring-1 ring-line-strong transition-all hover:text-ink-600 hover:ring-ink-300 md:flex xl:w-[340px]"
        >
          <Search size={15} />
          <span className="flex-1 text-left">Search patients, enquiries…</span>
          <kbd className="rounded-md bg-muted px-1.5 py-px text-[11px] font-medium text-ink-500 ring-1 ring-line">{isMac ? "⌘" : "Ctrl"} K</kbd>
        </button>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label="Search" icon={Search} onClick={onOpenSearch} />

        {quick.length > 0 && (
          <Menu
            width={232}
            trigger={(open, toggle) => (
              <Button variant="primary" size="md" icon={Plus} onClick={toggle} aria-expanded={open} aria-haspopup="menu" aria-label="New" className="max-sm:w-9 max-sm:px-0 max-sm:justify-center">
                <span className="max-sm:hidden">New</span>
              </Button>
            )}
            items={quick.map((q) => ({ label: q.label, icon: q.icon, onClick: () => navigate(q.to) }))}
          />
        )}

        <AttentionMenu />

        <div className="mx-1 hidden h-6 w-px bg-line-strong sm:block" />

        <Menu
          width={250}
          header={
            <div className="mb-1 flex items-center gap-3 border-b border-line px-2.5 pb-3 pt-2">
              <Avatar name={name || "?"} size="md" />
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold text-ink-900">{name}</p>
                <p className="truncate text-[12px] text-ink-500">{staff?.email}</p>
              </div>
            </div>
          }
          trigger={(open, toggle) => (
            <button onClick={toggle} aria-expanded={open} aria-label="Account menu" className="flex items-center gap-2.5 rounded-xl py-1 pl-1 pr-1.5 transition-colors hover:bg-ink-900/[0.04]">
              <Avatar name={name || "?"} size="sm" />
              <span className="hidden text-left leading-tight xl:block">
                <span className="block max-w-[160px] truncate text-[13px] font-semibold text-ink-900">{name}</span>
                <span className="block text-[11.5px] text-ink-500">{staff ? ROLE_LABEL[staff.role] : ""}</span>
              </span>
              <ChevronDown size={14} className={cn("hidden text-ink-400 transition-transform sm:block", open && "rotate-180")} />
            </button>
          )}
          items={[
            ...(AVAILABLE_PATHS.has("/settings") ? [{ label: "Settings", icon: Settings, onClick: () => navigate("/settings") }] : []),
            { label: "View public website", icon: ExternalLink, onClick: () => window.open("../", "_blank", "noopener,noreferrer") },
            { label: "Sign out", icon: LogOut, onClick: () => void signOut(), danger: true, divider: true },
          ]}
        />
      </div>
    </header>
  );
}
