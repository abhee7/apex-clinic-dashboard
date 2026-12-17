import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Mail, MessageCircle, PhoneCall, StickyNote } from "lucide-react";
import type { StaffRole } from "@/data/db";
import { useAddLeadActivity, useLeadActivities } from "@/data/api/leads";
import type { StaffDirRow } from "@/data/api/appointments";
import { Button, Segmented, Skeleton, Textarea, useToast } from "@/components/ui";
import { errorMessage } from "@/lib/supabase";
import { cn, formatDate, timeAgo } from "@/lib/utils";
import { ACTIVITY_META, prettyActivity, staffName } from "./leadUtils";

type ComposerKind = "note" | "call" | "whatsapp" | "email";

const COMPOSER: Record<ComposerKind, { placeholder: string; button: string; toast: string }> = {
  note: { placeholder: "Add an internal note…", button: "Add note", toast: "Note added" },
  call: { placeholder: "Summarise the call: outcome, next step…", button: "Log call", toast: "Call logged" },
  whatsapp: { placeholder: "What was discussed on WhatsApp?", button: "Log WhatsApp", toast: "WhatsApp conversation logged" },
  email: { placeholder: "Summarise the email sent or received…", button: "Log email", toast: "Email logged" },
};

const timeFmt = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

/** Contact history: front desk logs calls/WhatsApp/email/notes; the staff role may add notes only. */
export function LeadActivity({ leadId, role, staff }: { leadId: string; role: StaffRole | undefined; staff: StaffDirRow[] }) {
  const list = useLeadActivities(leadId);
  const add = useAddLeadActivity();
  const toast = useToast();
  const [text, setText] = useState("");
  const [kind, setKind] = useState<ComposerKind>("note");
  const front = role === "owner" || role === "admin" || role === "receptionist";
  const canCompose = front || role === "staff";

  const submit = () => {
    const body = text.trim();
    if (!body || add.isPending) return;
    add.mutate(
      { leadId, kind: front ? kind : "note", body },
      {
        onSuccess: () => {
          toast({ title: COMPOSER[front ? kind : "note"].toast });
          setText("");
        },
        onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
      },
    );
  };

  return (
    <div>
      {canCompose && (
        <div className="rounded-xl bg-canvas p-3 ring-1 ring-inset ring-line">
          <Textarea
            value={text}
            rows={2}
            maxLength={2000}
            aria-label="Activity note"
            placeholder={COMPOSER[front ? kind : "note"].placeholder}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                submit();
              }
            }}
            className="min-h-[64px]"
          />
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            {front ? (
              <Segmented<ComposerKind>
                size="sm"
                ariaLabel="Activity type"
                value={kind}
                onChange={setKind}
                options={[
                  { value: "note", label: "Note", icon: StickyNote },
                  { value: "call", label: "Call", icon: PhoneCall },
                  { value: "whatsapp", label: "WhatsApp", icon: MessageCircle },
                  { value: "email", label: "Email", icon: Mail },
                ]}
              />
            ) : (
              <span className="text-[12px] text-ink-500">Notes are visible to the whole team.</span>
            )}
            <Button variant="primary" size="sm" disabled={!text.trim()} loading={add.isPending} onClick={submit} title="Ctrl + Enter">
              {COMPOSER[front ? kind : "note"].button}
            </Button>
          </div>
        </div>
      )}

      {list.isLoading ? (
        <div className="mt-5 space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="flex gap-3">
              <Skeleton className="h-7 w-7 rounded-full" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3 w-3/4" />
                <Skeleton className="h-2.5 w-1/3" />
              </div>
            </div>
          ))}
        </div>
      ) : list.isError ? (
        <p className="px-1 pt-5 text-[13px] text-rose-600">{errorMessage(list.error)}</p>
      ) : !list.data?.length ? (
        <p className="px-1 pt-5 text-[13px] text-ink-400">No activity yet.{canCompose ? " Log the first call or note above." : ""}</p>
      ) : (
        <ol className="relative mt-5 space-y-4 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-px before:bg-line">
          <AnimatePresence initial={false}>
            {list.data.map((n) => {
              const meta = ACTIVITY_META[n.kind];
              const Icon = meta.icon;
              const who = staffName(staff, n.created_by);
              return (
                <motion.li
                  key={n.id}
                  layout
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                  className="relative flex gap-3"
                >
                  <span className={cn("relative z-[1] grid h-7 w-7 shrink-0 place-items-center rounded-full ring-1 ring-inset", meta.cls)}>
                    <Icon size={13.5} strokeWidth={2} />
                  </span>
                  <div className="min-w-0 flex-1 pt-[3px]">
                    <p className={cn("whitespace-pre-line break-words text-[13px] leading-relaxed", n.kind === "status_change" || n.kind === "system" ? "text-ink-500" : "text-ink-800")}>
                      {n.kind === "status_change" ? prettyActivity(n.body) : n.body}
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-ink-400">
                      <span className="font-medium text-ink-500">{meta.label}</span>
                      {who && (
                        <>
                          <span className="mx-1.5 text-ink-300">·</span>
                          {who}
                        </>
                      )}
                      <span className="mx-1.5 text-ink-300">·</span>
                      <span title={`${formatDate(n.created_at)}, ${timeFmt.format(new Date(n.created_at))}`}>{timeAgo(n.created_at)}</span>
                    </p>
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ol>
      )}
    </div>
  );
}
