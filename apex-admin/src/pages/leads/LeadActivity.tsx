import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Mail, MessageCircle, PhoneCall, StickyNote } from "lucide-react";
import type { Lead, NoteKind } from "@/types";
import { useData } from "@/data/store";
import { Button, Segmented, Textarea, useToast } from "@/components/ui";
import { cn, formatDate, timeAgo } from "@/lib/utils";
import { NOTE_META } from "./leadUtils";

type ComposerKind = Extract<NoteKind, "note" | "call" | "whatsapp" | "email">;

const COMPOSER: Record<ComposerKind, { placeholder: string; button: string; toast: string }> = {
  note: { placeholder: "Add an internal note…", button: "Add note", toast: "Note added" },
  call: { placeholder: "Summarise the call: outcome, next step…", button: "Log call", toast: "Call logged" },
  whatsapp: { placeholder: "What was discussed on WhatsApp?", button: "Log WhatsApp", toast: "WhatsApp conversation logged" },
  email: { placeholder: "Summarise the email sent or received…", button: "Log email", toast: "Email logged" },
};

const timeFmt = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });

export function LeadActivity({ lead }: { lead: Lead }) {
  const { addLeadNote } = useData();
  const toast = useToast();
  const [text, setText] = useState("");
  const [kind, setKind] = useState<ComposerKind>("note");

  const submit = () => {
    const t = text.trim();
    if (!t) return;
    addLeadNote(lead.id, t, kind);
    toast({ title: COMPOSER[kind].toast, description: lead.name });
    setText("");
  };

  return (
    <div>
      <div className="rounded-xl bg-canvas p-3 ring-1 ring-inset ring-line">
        <Textarea
          value={text}
          rows={2}
          maxLength={600}
          aria-label="Activity note"
          placeholder={COMPOSER[kind].placeholder}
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
          <Button variant="primary" size="sm" disabled={!text.trim()} onClick={submit} title="Ctrl + Enter">
            {COMPOSER[kind].button}
          </Button>
        </div>
      </div>

      {lead.notes.length === 0 ? (
        <p className="px-1 pt-5 text-[13px] text-ink-400">No activity yet. Log the first call or note above.</p>
      ) : (
        <ol className="relative mt-5 space-y-4 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-px before:bg-line">
          <AnimatePresence initial={false}>
            {lead.notes.map((n) => {
              const meta = NOTE_META[n.kind];
              const Icon = meta.icon;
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
                    <p
                      className={cn(
                        "whitespace-pre-line break-words text-[13px] leading-relaxed",
                        n.kind === "status" || n.kind === "system" ? "text-ink-500" : "text-ink-800",
                      )}
                    >
                      {n.text}
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-ink-400">
                      <span className="font-medium text-ink-500">{meta.label}</span>
                      <span className="mx-1.5 text-ink-300">·</span>
                      <span title={`${formatDate(n.at)}, ${timeFmt.format(new Date(n.at))}`}>{timeAgo(n.at)}</span>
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
