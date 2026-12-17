import { MessageCircle } from "lucide-react";
import { Button, Modal, useToast } from "@/components/ui";
import { errorMessage } from "@/lib/supabase";
import { formatPhone } from "@/lib/utils";
import { useMarkSentManually, type SendMessageResult } from "./useSendMessage";

/**
 * Shown when a message couldn't go out automatically (WhatsApp API awaiting configuration, or a
 * send failure). Staff open WhatsApp with the text pre-filled, send it, then confirm here so the
 * message log stays truthful.
 */
export function ManualSendDialog({ result, onClose }: { result: SendMessageResult | null; onClose: () => void }) {
  const mark = useMarkSentManually();
  const toast = useToast();
  const m = result?.manual;
  return (
    <Modal
      open={!!m}
      onClose={onClose}
      size="md"
      title="Send this message on WhatsApp"
      description={
        result?.status === "awaiting_configuration"
          ? "Automatic WhatsApp sending is awaiting configuration, so this message was saved but not sent. Send it from the clinic's WhatsApp and confirm below."
          : `Automatic sending failed${result?.error ? ` (${result.error})` : ""}. You can send it from the clinic's WhatsApp instead.`
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Not now</Button>
          <Button
            variant="primary"
            loading={mark.isPending}
            onClick={() =>
              result &&
              mark.mutate(result.notificationId, {
                onSuccess: () => {
                  toast({ title: "Marked as sent", description: "Recorded in the message log." });
                  onClose();
                },
                onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
              })
            }
          >
            I've sent it
          </Button>
        </>
      }
    >
      {m && (
        <div className="space-y-3">
          <p className="text-[12.5px] text-ink-500">To {formatPhone(m.phone)}</p>
          <div className="whitespace-pre-wrap rounded-xl bg-sage-50 p-4 text-[13.5px] leading-relaxed text-ink-800 ring-1 ring-sage-200/70">{m.text}</div>
          <a
            href={m.waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-[#1f9d55] px-3.5 text-[13.5px] font-medium text-white hover:bg-[#178a49]"
          >
            <MessageCircle size={15} /> Open in WhatsApp
          </a>
        </div>
      )}
    </Modal>
  );
}
