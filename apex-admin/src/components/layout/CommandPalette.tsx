import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, CalendarPlus, CornerDownLeft, CreditCard, Inbox, Search, UserPlus, UserRound, CalendarDays, type LucideIcon } from "lucide-react";
import { useData } from "@/data/store";
import { searchAll } from "@/data/selectors";
import { Avatar, useOverlay } from "@/components/ui";
import { cn, formatDateShort, formatTime12, formatPhone } from "@/lib/utils";
import { NAV_INSIGHTS, NAV_MAIN, NAV_SYSTEM } from "./nav";

interface Row {
  key: string;
  group: string;
  title: string;
  sub?: string;
  icon?: LucideIcon;
  avatar?: string;
  go: () => void;
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { db } = useData();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const panelRef = useOverlay(open, onClose);

  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
    }
  }, [open]);

  const rows = useMemo<Row[]>(() => {
    const go = (path: string) => () => {
      navigate(path);
      onClose();
    };
    const query = q.trim();
    if (!query) {
      return [
        { key: "a1", group: "Quick actions", title: "Add new lead", icon: UserPlus, go: go("/leads?new=1") },
        { key: "a2", group: "Quick actions", title: "Schedule appointment", icon: CalendarPlus, go: go("/appointments?new=1") },
        { key: "a3", group: "Quick actions", title: "Add patient", icon: UserRound, go: go("/patients?new=1") },
        { key: "a4", group: "Quick actions", title: "Record payment", icon: CreditCard, go: go("/payments?new=1") },
        ...[...NAV_MAIN, ...NAV_INSIGHTS, ...NAV_SYSTEM].map((n) => ({ key: n.to, group: "Go to", title: n.label, icon: n.icon, go: go(n.to) })),
      ];
    }
    const r = searchAll(db, query);
    const nav = [...NAV_MAIN, ...NAV_INSIGHTS, ...NAV_SYSTEM]
      .filter((n) => n.label.toLowerCase().includes(query.toLowerCase()))
      .map((n) => ({ key: n.to, group: "Pages", title: n.label, icon: n.icon, go: go(n.to) }));
    return [
      ...r.patients.map((p) => ({ key: p.id, group: "Patients", title: p.name, sub: `${p.id} · ${formatPhone(p.phone)} · ${p.concern}`, avatar: p.name, go: go(`/patients?id=${p.id}`) })),
      ...r.leads.map((l) => ({ key: l.id, group: "Leads", title: l.name, sub: `${l.id} · ${l.status} · ${l.concern}`, avatar: l.name, go: go(`/leads?id=${l.id}`) })),
      ...r.appointments.map((a) => ({
        key: a.id,
        group: "Appointments",
        title: `${a.patientName} · ${a.type}`,
        sub: `${formatDateShort(a.date)}, ${formatTime12(a.time)} · ${a.treatment}`,
        icon: CalendarDays,
        go: go(`/appointments?id=${a.id}&date=${a.date}`),
      })),
      ...nav,
    ];
  }, [q, db, navigate, onClose]);

  useEffect(() => setSel(0), [q]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(rows.length - 1, s + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(0, s - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      rows[sel]?.go();
    }
  };

  let lastGroup = "";
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[80] flex items-start justify-center p-4 pt-[12vh]">
          <motion.div className="absolute inset-0 bg-navy-950/30 backdrop-blur-[3px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Search"
            initial={{ opacity: 0, y: -8, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.985 }}
            transition={{ type: "spring", stiffness: 500, damping: 38 }}
            className="relative w-full max-w-[620px] overflow-hidden rounded-[18px] bg-white shadow-pop"
          >
            <div className="flex items-center gap-3 border-b border-line px-4">
              <Search size={17} className="text-ink-400" />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={onKey}
                placeholder="Search patients, leads, appointments…"
                className="h-14 flex-1 bg-transparent text-[15px] text-ink-900 placeholder:text-ink-400 focus:outline-none"
              />
              <kbd className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-ink-500 ring-1 ring-line">Esc</kbd>
            </div>
            <div className="scroll-thin max-h-[56vh] overflow-y-auto p-2">
              {rows.length === 0 && (
                <div className="px-4 py-12 text-center">
                  <p className="text-[13.5px] font-medium text-ink-800">No matches for “{q}”</p>
                  <p className="mt-1 text-[12.5px] text-ink-500">Try a name, phone number or ID like LD-1001.</p>
                </div>
              )}
              {rows.map((r, i) => {
                const header = r.group !== lastGroup ? r.group : null;
                lastGroup = r.group;
                const Icon = r.icon;
                return (
                  <div key={r.key + i}>
                    {header && <div className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-400">{header}</div>}
                    <button
                      onMouseEnter={() => setSel(i)}
                      onClick={r.go}
                      className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors", sel === i ? "bg-muted" : "hover:bg-muted/60")}
                    >
                      {r.avatar ? (
                        <Avatar name={r.avatar} size="sm" />
                      ) : (
                        <span className="grid h-8 w-8 place-items-center rounded-lg bg-white text-ink-500 ring-1 ring-line">{Icon ? <Icon size={15} /> : <Inbox size={15} />}</span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium text-ink-900">{r.title}</span>
                        {r.sub && <span className="block truncate text-[12px] text-ink-500">{r.sub}</span>}
                      </span>
                      {sel === i ? <CornerDownLeft size={14} className="text-ink-400" /> : <ArrowRight size={14} className="text-transparent" />}
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-4 border-t border-line bg-canvas/70 px-4 py-2.5 text-[11.5px] text-ink-400">
              <span><kbd className="font-sans">↑↓</kbd> navigate</span>
              <span><kbd className="font-sans">↵</kbd> open</span>
              <span className="ml-auto">Searches this browser's demo data</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
