import { useMutation, useQueryClient } from "@tanstack/react-query";
import { db, errorMessage } from "@/lib/supabase";
import type { Json, NotificationStatus, WhatsappSendResponse } from "@/data/db";
import { EDGE_FUNCTIONS } from "@/data/db";

/*
 * One path for every patient message (appointment confirmations, reminders, prescriptions, receipts).
 *
 * 1. rpc('queue_notification') renders the clinic's template server-side and logs it.
 * 2. If WhatsApp Cloud API is configured, the `whatsapp-send` Edge Function sends it.
 * 3. If not (status `awaiting_configuration`), nothing pretends to be sent: the caller gets the
 *    rendered text + a wa.me link so staff can send it from the clinic phone, then confirm with
 *    `markSentManually`, which records `sent_manually` in the log.
 */

export interface SendMessageInput {
  templateKey: string;
  patientId?: string | null;
  leadId?: string | null;
  appointmentId?: string | null;
  variables?: Record<string, string | number | null>;
  toPhone?: string | null;
}

export interface SendMessageResult {
  notificationId: string;
  status: NotificationStatus;
  /** Present when the message must be sent manually (API not configured or send failed). */
  manual?: { text: string; phone: string; waUrl: string };
  error?: string | null;
}

function waUrl(phoneE164: string, text: string) {
  const digits = phoneE164.replace(/\D/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function useSendMessage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: SendMessageInput): Promise<SendMessageResult> => {
      const s = db();
      const { data: id, error } = await s.rpc("queue_notification", {
        p_template_key: input.templateKey,
        p_patient_id: input.patientId ?? null,
        p_lead_id: input.leadId ?? null,
        p_appointment_id: input.appointmentId ?? null,
        p_variables: (input.variables ?? {}) as Json,
        p_to_phone: input.toPhone ?? null,
      });
      if (error) throw error;
      if (!id) throw new Error("This message template is switched off in Settings.");

      const { data: row, error: rowErr } = await s.from("notifications").select("id, status, rendered_body, to_phone").eq("id", id).single();
      if (rowErr) throw rowErr;

      let status: NotificationStatus = row.status;
      let sendError: string | null = null;
      if (status === "queued") {
        const { data, error: fnErr } = await s.functions.invoke<WhatsappSendResponse>(EDGE_FUNCTIONS.whatsappSend, { body: { notification_id: id } });
        if (fnErr) {
          status = "failed";
          sendError = errorMessage(fnErr, "WhatsApp send failed.");
        } else if (data) {
          status = data.status;
          sendError = data.error ?? null;
        }
      }
      const needsManual = status === "awaiting_configuration" || status === "failed";
      return {
        notificationId: id,
        status,
        error: sendError,
        manual: needsManual ? { text: row.rendered_body, phone: row.to_phone, waUrl: waUrl(row.to_phone, row.rendered_body) } : undefined,
      };
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

/**
 * Send (or retry) an existing notification row in place: queued, failed or awaiting_configuration.
 * The Edge Function increments `attempts`; if WhatsApp still isn't available the result carries
 * the manual wa.me fallback, exactly like useSendMessage.
 */
export function useRetrySend() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (notificationId: string): Promise<SendMessageResult> => {
      const s = db();
      const { data, error: fnErr } = await s.functions.invoke<WhatsappSendResponse>(EDGE_FUNCTIONS.whatsappSend, { body: { notification_id: notificationId } });
      const { data: row, error: rowErr } = await s.from("notifications").select("id, status, rendered_body, to_phone").eq("id", notificationId).single();
      if (rowErr) throw rowErr;
      const status: NotificationStatus = fnErr ? "failed" : (data?.status ?? row.status);
      const sendError = fnErr ? errorMessage(fnErr, "WhatsApp send failed.") : (data?.error ?? null);
      const needsManual = status === "awaiting_configuration" || status === "failed" || status === "queued";
      return {
        notificationId,
        status,
        error: sendError,
        manual: needsManual ? { text: row.rendered_body, phone: row.to_phone, waUrl: waUrl(row.to_phone, row.rendered_body) } : undefined,
      };
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

/** Record that staff sent the message themselves (after opening wa.me). */
export function useMarkSentManually() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (notificationId: string) => {
      const { error } = await db().from("notifications").update({ status: "sent_manually" }).eq("id", notificationId);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}
