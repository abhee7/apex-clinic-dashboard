import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  CreditCard,
  ExternalLink,
  Inbox,
  LogOut,
  Menu as MenuIcon,
  Plus,
  RotateCcw,
  Search,
  Settings,
  UserPlus,
  UserRound,
  CalendarDays,
  CheckCheck,
} from "lucide-react";
import { useData } from "@/data/store";
import { useAuth } from "@/auth";
import { Avatar, Button, ConfirmDialog, Menu, useToast } from "@/components/ui";
import { useDismiss, usePersistentState } from "@/lib/hooks";
import { cn, timeAgo } from "@/lib/utils";
import type { ActivityKind } from "@/types";
import { ROUTE_LABELS } from "./nav";

const KIND_ICON: Record<ActivityKind, typeof Inbox> = {
  lead: Inbox,
  appointment: CalendarDays,
  patient: UserRound,
  payment: CreditCard,
  system: Settings,
};
const KIND_TONE: Record<ActivityKind, string> = {
  lead: "bg-sky-50 text-sky-700",
  appointment: "bg-brand-50 text-brand-700",
  patient: "bg-sage-50 text-sage-700",
  payment: "bg-champagne-50 text-champagne-700",
  system: "bg-muted text-ink-500",
};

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
          <span className="truncate font-medium text-ink-900">{id}</span>
        </>
      )}
    </nav>
  );
}

function Notifications() {
  const { db } = useData();
  const [open, setOpen] = useState(false);
  const [seenAt, setSeenAt] = usePersistentState<string>("apex.crm.notifSeenAt", "");
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss<HTMLDivElement>(open, close);
  const navigate = useNavigate();
  const items = db.activities.slice(0, 12);
  const unread = items.filter((a) => !seenAt || a.at > seenAt).length;

  const target = (kind: ActivityKind, refId?: string) => {
    if (!refId) return null;
    if (kind === "lead") return `/leads?id=${refId}`;
    if (kind === "patient") return `/patients?id=${refId}`;
    if (kind === "appointment") return `/appointments?id=${refId}`;
    if (kind === "payment") return `/payments?id=${refId}`;
    return null;
  };

  return (
    <div ref={ref} className="relative">
      <Button variant="ghost" size="icon" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`} onClick={() => setOpen((o) => !o)} icon={Bell} />
      {unread > 0 && (
        <span className="pointer-events-none absolute right-[9px] top-[8px] h-2 w-2 rounded-full bg-brand-500 ring-2 ring-canvas animate-pulse-ring" />
      )}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 top-[calc(100%+8px)] z-50 w-[360px] max-w-[calc(100vw-24px)] origin-top-right overflow-hidden rounded-2xl bg-white shadow-pop max-sm:fixed max-sm:inset-x-3 max-sm:top-16 max-sm:w-auto"
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div>
                <p className="text-[13.5px] font-semibold text-ink-900">Notifications</p>
                <p className="text-[12px] text-ink-500">{unread ? `${unread} new since you last checked` : "You're all caught up"}</p>
              </div>
              <Button variant="ghost" size="xs" icon={CheckCheck} onClick={() => setSeenAt(new Date().toISOString())} disabled={!unread}>
                Mark read
              </Button>
            </div>
            <div className="scroll-thin max-h-[420px] overflow-y-auto p-1.5">
              {items.length === 0 && <p className="px-4 py-10 text-center text-[13px] text-ink-500">No activity yet.</p>}
              {items.map((a) => {
                const Icon = KIND_ICON[a.kind];
                const to = target(a.kind, a.refId);
                const isNew = !seenAt || a.at > seenAt;
                return (
                  <button
                    key={a.id}
                    onClick={() => {
                      if (to) navigate(to);
                      setOpen(false);
                    }}
                    className="flex w-full items-start gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-muted/70"
                  >
                    <span className={cn("mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg", KIND_TONE[a.kind])}>
                      <Icon size={15} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium leading-snug text-ink-900">{a.title}</span>
                      {a.detail && <span className="mt-0.5 block truncate text-[12px] text-ink-500">{a.detail}</span>}
                      <span className="mt-1 block text-[11.5px] text-ink-400">{timeAgo(a.at)}</span>
                    </span>
                    {isNew && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-brand-500" />}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Topbar({ onOpenMobile, onOpenSearch }: { onOpenMobile: () => void; onOpenSearch: () => void }) {
  const { db, resetDemoData } = useData();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [confirmReset, setConfirmReset] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 4);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  const isMac = useMemo(() => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform), []);
  const s = db.settings;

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
          <span className="flex-1 text-left">Search patients, leads…</span>
          <kbd className="rounded-md bg-muted px-1.5 py-px text-[11px] font-medium text-ink-500 ring-1 ring-line">{isMac ? "⌘" : "Ctrl"} K</kbd>
        </button>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label="Search" icon={Search} onClick={onOpenSearch} />

        <Menu
          width={232}
          trigger={(open, toggle) => (
            <Button variant="primary" size="md" icon={Plus} onClick={toggle} aria-expanded={open} aria-haspopup="menu" aria-label="New" className="max-sm:w-9 max-sm:px-0 max-sm:justify-center">
              <span className="max-sm:hidden">New</span>
            </Button>
          )}
          items={[
            { label: "New lead", icon: UserPlus, onClick: () => navigate("/leads?new=1") },
            { label: "Schedule appointment", icon: CalendarPlus, onClick: () => navigate("/appointments?new=1") },
            { label: "Add patient", icon: UserRound, onClick: () => navigate("/patients?new=1") },
            { label: "Record payment", icon: CreditCard, onClick: () => navigate("/payments?new=1") },
          ]}
        />

        <Notifications />

        <div className="mx-1 hidden h-6 w-px bg-line-strong sm:block" />

        <Menu
          width={250}
          header={
            <div className="mb-1 flex items-center gap-3 border-b border-line px-2.5 pb-3 pt-2">
              <Avatar name={s.adminName} size="md" />
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold text-ink-900">{s.adminName}</p>
                <p className="truncate text-[12px] text-ink-500">{s.adminEmail}</p>
              </div>
            </div>
          }
          trigger={(open, toggle) => (
            <button onClick={toggle} aria-expanded={open} aria-label="Account menu" className="flex items-center gap-2.5 rounded-xl py-1 pl-1 pr-1.5 transition-colors hover:bg-ink-900/[0.04]">
              <Avatar name={s.adminName} size="sm" />
              <span className="hidden text-left leading-tight xl:block">
                <span className="block text-[13px] font-semibold text-ink-900">{s.adminName.replace(/\s\S+$/, "")}</span>
                <span className="block text-[11.5px] text-ink-500">{s.adminRole}</span>
              </span>
              <ChevronDown size={14} className={cn("hidden text-ink-400 transition-transform sm:block", open && "rotate-180")} />
            </button>
          )}
          items={[
            { label: "Clinic settings", icon: Settings, onClick: () => navigate("/settings") },
            { label: "View public website", icon: ExternalLink, onClick: () => window.open("../", "_blank", "noopener") },
            { label: "Reset demo data", icon: RotateCcw, onClick: () => setConfirmReset(true), divider: true },
            { label: "Log out", icon: LogOut, onClick: logout, danger: true, divider: true },
          ]}
        />
      </div>

      <ConfirmDialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        danger
        title="Reset demo data?"
        description="This replaces every lead, patient, appointment and payment in this browser with a fresh set of sample data. It can't be undone."
        confirmLabel="Reset data"
        onConfirm={() => {
          resetDemoData();
          toast({ title: "Demo data reset", description: "A fresh set of sample records is loaded." });
          navigate("/");
        }}
      />
    </header>
  );
}
