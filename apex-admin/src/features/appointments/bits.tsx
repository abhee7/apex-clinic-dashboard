import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Send } from "lucide-react";
import type { AppointmentStatus } from "@/data/db";
import { Badge, Button, Field, Modal, Textarea, useToast } from "@/components/ui";
import { errorMessage } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { useSendMessage, type SendMessageInput, type SendMessageResult } from "@/features/notifications/useSendMessage";
import { ManualSendDialog } from "@/features/notifications/ManualSendDialog";
import { APPOINTMENT_STATUS_LABEL, APPOINTMENT_STATUS_TONE } from "./schedule";

export function AppointmentStatusBadge({ status, size }: { status: AppointmentStatus; size?: "sm" | "md" }) {
  return (
    <Badge tone={APPOINTMENT_STATUS_TONE[status]} dot size={size}>
      {APPOINTMENT_STATUS_LABEL[status]}
    </Badge>
  );
}

/* ------------------------------------------------------------ notify */

/**
 * Patient messages go through useSendMessage. When WhatsApp isn't configured (or sending fails)
 * the ManualSendDialog shows the rendered text with a wa.me link. Render `element` once.
 */
export function useNotifyPatient() {
  const send = useSendMessage();
  const toast = useToast();
  const [result, setResult] = useState<SendMessageResult | null>(null);
  const run = useCallback(
    (input: SendMessageInput, done?: () => void) =>
      send.mutate(input, {
        onSuccess: (r) => {
          if (r.manual) setResult(r);
          else toast({ title: "Message sent on WhatsApp" });
          done?.();
        },
        onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
      }),
    [send, toast],
  );
  return { send: run, pending: send.isPending, element: <ManualSendDialog result={result} onClose={() => setResult(null)} /> };
}

export interface NotifyOffer {
  title: string;
  description: ReactNode;
  input: SendMessageInput;
  sendLabel?: string;
}

/** "Let the patient know?" prompt shown after confirm / propose / reject. */
export function NotifyOfferDialog({ offer, onClose }: { offer: NotifyOffer | null; onClose: () => void }) {
  const notify = useNotifyPatient();
  return (
    <>
      <Modal
        open={!!offer}
        onClose={onClose}
        size="sm"
        title={offer?.title ?? ""}
        description={offer?.description}
        icon={
          <span className="grid h-9 w-9 place-items-center rounded-full bg-sage-50 text-sage-700 ring-1 ring-sage-600/15">
            <Send size={16} />
          </span>
        }
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Not now
            </Button>
            <Button variant="primary" icon={Send} loading={notify.pending} onClick={() => offer && notify.send(offer.input, onClose)}>
              {offer?.sendLabel ?? "Send WhatsApp message"}
            </Button>
          </>
        }
      >
        {null}
      </Modal>
      {notify.element}
    </>
  );
}

/* ------------------------------------------------------------ reason */

/** Asks for a reason (cancel, reject, lost …) with optional quick picks. */
export function ReasonDialog({
  open,
  onClose,
  onSubmit,
  title,
  description,
  label = "Reason",
  confirmLabel = "Confirm",
  required = true,
  danger,
  pending,
  suggestions = [],
  maxLength = 300,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => void;
  title: ReactNode;
  description?: ReactNode;
  label?: string;
  confirmLabel?: string;
  required?: boolean;
  danger?: boolean;
  pending?: boolean;
  suggestions?: string[];
  maxLength?: number;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (open) {
      setText("");
      setError(undefined);
    }
  }, [open]);
  const submit = () => {
    const t = text.trim();
    if (required && !t) return setError("Please add a short reason.");
    onSubmit(t);
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} data-autofocus={danger ? true : undefined}>
            Back
          </Button>
          <Button variant={danger ? "danger" : "primary"} loading={pending} onClick={submit}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {suggestions.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setText(s);
                  setError(undefined);
                }}
                className={cn(
                  "rounded-full px-2.5 py-1 text-[12px] font-medium ring-1 ring-inset transition-colors",
                  text === s ? "bg-brand-50 text-brand-800 ring-brand-500/40" : "bg-white text-ink-600 ring-line-strong hover:text-ink-900",
                )}
              >
                {s}
              </button>
            ))}
          </div>
        )}
        <Field label={label} required={required} optional={!required} error={error}>
          {(id) => (
            <Textarea
              id={id}
              rows={3}
              maxLength={maxLength}
              value={text}
              invalid={!!error}
              onChange={(e) => {
                setText(e.target.value);
                setError(undefined);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
          )}
        </Field>
      </div>
    </Modal>
  );
}
