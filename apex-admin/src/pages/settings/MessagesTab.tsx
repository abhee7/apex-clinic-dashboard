import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, ChevronRight, CircleDashed, Copy, ExternalLink, MessageCircle, RefreshCw, Send, XCircle } from "lucide-react";
import { useNotification, useNotificationAttention, useNotificationsLog, NOTIFICATIONS_PAGE_SIZE, type NotificationFilters, type NotificationLogRow } from "@/data/api/notifications";
import { useMessageTemplates, type ClinicSettingsRow } from "@/data/api/settings";
import { useRealtimeInvalidate } from "@/data/api/common";
import type { NotificationStatus, WhatsappStatus } from "@/data/db";
import { useMarkSentManually, useRetrySend } from "@/features/notifications/useSendMessage";
import { errorMessage, functionsUrl } from "@/lib/supabase";
import { useDebounced, useDeepLink } from "@/lib/hooks";
import { cn, formatPhone, isRecord, timeAgo } from "@/lib/utils";
import { Badge, Button, Card, CardBody, CardHeader, DetailList, EmptyState, Field, Input, Pagination, SearchInput, Select, SkeletonTable, SlideOver, Table, Td, Th, Tr, useToast } from "@/components/ui";
import { formatDateTimeIST, type Tone } from "@/pages/staff/staffUtils";

export const STATUS_LABEL: Record<NotificationStatus, string> = {
  queued: "Queued",
  sending: "Sending",
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
  failed: "Failed",
  awaiting_configuration: "Awaiting configuration",
  sent_manually: "Sent manually",
};
const STATUS_TONE: Record<NotificationStatus, Tone> = {
  queued: "sky",
  sending: "sky",
  sent: "teal",
  delivered: "sage",
  read: "sage",
  failed: "rose",
  awaiting_configuration: "amber",
  sent_manually: "violet",
};
const STATUSES = Object.keys(STATUS_LABEL) as NotificationStatus[];

function waLink(phoneE164: string, text: string) {
  return `https://wa.me/${phoneE164.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

function recipientName(n: NotificationLogRow) {
  return n.patient?.full_name ?? n.lead?.full_name ?? null;
}

export function MessagesTab({ settings, canConfigure }: { settings: ClinicSettingsRow | null; canConfigure: boolean }) {
  const { id, set, clear } = useDeepLink();
  const templates = useMessageTemplates();
  const attention = useNotificationAttention();
  const [status, setStatus] = useState<NotificationFilters["status"]>("all");
  const [template, setTemplate] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [phone, setPhone] = useState("");
  const [page, setPage] = useState(1);
  const debouncedPhone = useDebounced(phone, 300);
  useEffect(() => setPage(1), [status, template, from, to, debouncedPhone]);
  const list = useNotificationsLog({ status, template, from, to, phone: debouncedPhone, page });
  useRealtimeInvalidate("notifications", [["notifications"]]);

  const templateName = (key: string | null) => (key ? templates.data?.find((t) => t.key === key)?.name ?? key : "Custom message");
  const rows = list.data?.rows ?? [];
  const filtered = status !== "all" || template !== "all" || !!from || !!to || !!debouncedPhone;
  const waStatus: WhatsappStatus = settings?.whatsapp_status ?? "not_configured";
  const needs = (attention.data?.awaiting ?? 0) + (attention.data?.failed ?? 0);

  return (
    <div className="space-y-5">
      <WhatsAppCard status={waStatus} canConfigure={canConfigure} />

      {needs > 0 && (
        <button
          type="button"
          onClick={() => setStatus("attention")}
          className="flex w-full items-center gap-3 rounded-2xl bg-amber-50 px-5 py-3.5 text-left ring-1 ring-inset ring-amber-200 transition hover:bg-amber-100/70"
        >
          <AlertTriangle size={16} className="shrink-0 text-amber-700" />
          <span className="min-w-0 flex-1 text-[13px] text-amber-900">
            <span className="font-semibold">{needs} message{needs === 1 ? "" : "s"} not sent yet.</span>{" "}
            {attention.data?.awaiting ? `${attention.data.awaiting} awaiting configuration` : ""}
            {attention.data?.awaiting && attention.data?.failed ? ", " : ""}
            {attention.data?.failed ? `${attention.data.failed} failed` : ""}. Open one to send it from the clinic's WhatsApp.
          </span>
          <ChevronRight size={15} className="text-amber-700" />
        </button>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line px-5 py-4">
          <div>
            <h3 className="text-[14.5px] font-semibold tracking-[-0.01em] text-ink-900">Message log</h3>
            <p className="mt-0.5 text-[12.5px] text-ink-500">Every WhatsApp message the clinic queued, with its delivery status.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_190px_200px_150px_150px]">
            <SearchInput value={phone} onChange={setPhone} placeholder="Search by mobile number" />
            <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as NotificationFilters["status"])}>
              <option value="all">All statuses</option>
              <option value="attention">Needs attention</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
            <Select aria-label="Message type" value={template} onChange={(e) => setTemplate(e.target.value)}>
              <option value="all">All message types</option>
              {(templates.data ?? []).map((t) => (
                <option key={t.key} value={t.key}>
                  {t.name}
                </option>
              ))}
            </Select>
            <Input type="date" aria-label="From date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            <Input type="date" aria-label="To date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>

        {list.isLoading ? (
          <SkeletonTable rows={6} cols={5} />
        ) : list.isError ? (
          <EmptyState icon={MessageCircle} title="Couldn't load messages" description={errorMessage(list.error)} />
        ) : rows.length === 0 ? (
          filtered ? (
            <EmptyState
              icon={MessageCircle}
              title="No messages match"
              description="Try a different status, type or date range."
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setStatus("all");
                    setTemplate("all");
                    setFrom("");
                    setTo("");
                    setPhone("");
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={MessageCircle}
              title="No messages yet"
              description="Messages appear here when appointments are confirmed, rescheduled or cancelled, when website requests arrive, or when staff send one."
            />
          )
        ) : (
          <>
            <div className="hidden md:block">
              <Table>
                <thead>
                  <tr>
                    <Th>Queued</Th>
                    <Th>To</Th>
                    <Th>Message</Th>
                    <Th>Status</Th>
                    <Th>Sent</Th>
                    <Th aria-label="Open" />
                  </tr>
                </thead>
                <tbody className={cn(list.isFetching && "opacity-70")}>
                  {rows.map((n) => (
                    <Tr key={n.id} onClick={() => set("id", n.id)} selected={n.id === id}>
                      <Td className="whitespace-nowrap text-ink-500" title={formatDateTimeIST(n.created_at)}>
                        {timeAgo(n.created_at)}
                      </Td>
                      <Td>
                        <p className="font-medium text-ink-900">{recipientName(n) ?? "—"}</p>
                        <p className="text-[12px] text-ink-500 tabular">{formatPhone(n.to_phone)}</p>
                      </Td>
                      <Td>
                        <p className="text-ink-800">{templateName(n.template_key)}</p>
                        <p className="max-w-[340px] truncate text-[12px] text-ink-500">{n.rendered_body}</p>
                      </Td>
                      <Td>
                        <Badge tone={STATUS_TONE[n.status]} size="sm" dot>
                          {STATUS_LABEL[n.status]}
                        </Badge>
                      </Td>
                      <Td className="whitespace-nowrap text-ink-500">{n.sent_at ? timeAgo(n.sent_at) : "—"}</Td>
                      <Td className="w-8 text-ink-300">
                        <ChevronRight size={15} />
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </div>
            <ul className="divide-y divide-line md:hidden">
              {rows.map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => set("id", n.id)} className="flex w-full items-start gap-3 px-5 py-3.5 text-left hover:bg-canvas">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-[13.5px] font-medium text-ink-900">{recipientName(n) ?? formatPhone(n.to_phone)}</p>
                        <span className="shrink-0 text-[11.5px] text-ink-400">{timeAgo(n.created_at)}</span>
                      </div>
                      <p className="truncate text-[12px] text-ink-500">{templateName(n.template_key)}</p>
                      <Badge tone={STATUS_TONE[n.status]} size="sm" dot className="mt-1.5">
                        {STATUS_LABEL[n.status]}
                      </Badge>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
            <Pagination page={page} total={list.data?.total ?? 0} onChange={setPage} pageSize={NOTIFICATIONS_PAGE_SIZE} noun="messages" />
          </>
        )}
      </Card>

      <MessageDetail id={id} waStatus={waStatus} templateName={templateName} onClose={() => clear("id")} />
    </div>
  );
}

/* ------------------------------------------------------------------ connection card */

function WhatsAppCard({ status, canConfigure }: { status: WhatsappStatus; canConfigure: boolean }) {
  const meta = {
    not_configured: {
      icon: CircleDashed,
      tone: "amber" as Tone,
      label: "Awaiting configuration",
      text: "Automatic WhatsApp sending isn't set up yet. Messages are still created and logged here as “Awaiting configuration”; staff send them from the clinic's own WhatsApp with one click and confirm, so the log stays truthful. Nothing is reported as sent unless it was.",
    },
    configured: {
      icon: CheckCircle2,
      tone: "sage" as Tone,
      label: "Connected",
      text: "Messages staff send are delivered through the WhatsApp Cloud API using your approved templates, and delivery and read receipts update this log. Messages created automatically (confirmations, reminders, website requests) are only sent on their own if the optional background dispatcher (pg_cron + pg_net, setup guide §9) is enabled in Supabase; otherwise they wait here as “Queued” until someone presses Send now.",
    },
    error: {
      icon: XCircle,
      tone: "rose" as Tone,
      label: "Connection error",
      text: "The last attempt to reach WhatsApp failed (for example an expired token or an unapproved template). New messages may fail; send failed ones by hand below and check the Edge Function logs in Supabase.",
    },
  }[status];
  const Icon = meta.icon;
  const iconTone = status === "configured" ? "text-sage-600" : status === "error" ? "text-rose-600" : "text-amber-600";
  const webhook = functionsUrl("whatsapp-webhook");
  const toast = useToast();

  return (
    <Card>
      <CardHeader
        title="WhatsApp connection"
        subtitle="Status of automatic sending. No tokens or secrets are stored in or shown by this app."
        icon={MessageCircle}
        action={
          <Badge tone={meta.tone} dot>
            {meta.label}
          </Badge>
        }
      />
      <CardBody>
        <p className="flex items-start gap-2.5 text-[13px] leading-relaxed text-ink-600">
          <Icon size={16} className={cn("mt-0.5 shrink-0", iconTone)} />
          {meta.text}
        </p>
        {status !== "configured" && canConfigure && (
          <details className="group mt-4 rounded-xl bg-canvas/60 px-4 py-3 ring-1 ring-inset ring-line">
            <summary className="cursor-pointer text-[13px] font-medium text-ink-800">How to connect WhatsApp (for the person who manages Supabase)</summary>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-[12.5px] leading-relaxed text-ink-600">
              <li>In Meta Business Manager, add a WhatsApp Business phone number for the clinic (WhatsApp Cloud API).</li>
              <li>
                In WhatsApp Manager, create and get approval for each message template, then enter each approved name, language and parameter order under
                Settings → Message templates.
              </li>
              <li>
                In Supabase → Project Settings → Edge Functions → Secrets, set <code className="font-mono text-[11.5px]">WHATSAPP_TOKEN</code>,{" "}
                <code className="font-mono text-[11.5px]">WHATSAPP_PHONE_NUMBER_ID</code>, <code className="font-mono text-[11.5px]">WHATSAPP_WEBHOOK_VERIFY_TOKEN</code> and{" "}
                <code className="font-mono text-[11.5px]">WHATSAPP_APP_SECRET</code>. Never paste these into this app.
              </li>
              <li>
                Deploy the <code className="font-mono text-[11.5px]">whatsapp-send</code> and <code className="font-mono text-[11.5px]">whatsapp-webhook</code> Edge Functions, and set the
                webhook URL in the Meta app to:
                <span className="mt-1 flex items-center gap-2">
                  <code className="min-w-0 truncate rounded bg-white px-2 py-1 font-mono text-[11.5px] text-ink-700 ring-1 ring-line">{webhook}</code>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    icon={Copy}
                    aria-label="Copy webhook URL"
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(webhook)
                        .then(() => toast({ title: "Webhook URL copied" }))
                        .catch(() => toast({ tone: "error", title: "Couldn't copy. Select the text instead." }))
                    }
                  />
                </span>
              </li>
              <li>
                Send a test message, then set <code className="font-mono text-[11.5px]">clinic_settings.whatsapp_status</code> to{" "}
                <code className="font-mono text-[11.5px]">configured</code> in Supabase (Table editor). Messages created from then on are sent automatically; the status is
                deliberately not editable here so the app never claims a connection that doesn't exist.
              </li>
              <li>
                Optional: enable the background dispatcher (pg_cron + pg_net, setup guide §9) so automatically created messages are sent without anyone opening this log.
              </li>
            </ol>
          </details>
        )}
      </CardBody>
    </Card>
  );
}

/* ------------------------------------------------------------------ detail */

function MessageDetail({
  id,
  waStatus,
  templateName,
  onClose,
}: {
  id: string | null;
  waStatus: WhatsappStatus;
  templateName: (k: string | null) => string;
  onClose: () => void;
}) {
  const q = useNotification(id);
  const n = q.data;
  const toast = useToast();
  const mark = useMarkSentManually();
  const retry = useRetrySend();
  const [opened, setOpened] = useState(false);
  useEffect(() => setOpened(false), [id]);

  const unsent = !!n && ["queued", "awaiting_configuration", "failed"].includes(n.status);
  const canManual = unsent;
  // whatsapp-send retries the same row in place (no duplicate log entries); only useful once connected.
  const canSend = unsent && waStatus === "configured";
  const vars = n && isRecord(n.variables) ? Object.entries(n.variables) : [];

  const markSent = () =>
    n &&
    mark.mutate(n.id, {
      onSuccess: () => toast({ title: "Marked as sent manually", description: "Recorded in the message log." }),
      onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
    });

  return (
    <SlideOver
      open={!!id}
      onClose={onClose}
      width={560}
      label="Message details"
      header={
        n ? (
          <div>
            <p className="text-[15px] font-semibold tracking-[-0.01em] text-ink-900">{templateName(n.template_key)}</p>
            <div className="mt-1 flex items-center gap-2">
              <Badge tone={STATUS_TONE[n.status]} size="sm" dot>
                {STATUS_LABEL[n.status]}
              </Badge>
              <span className="text-[12px] text-ink-500">{formatDateTimeIST(n.created_at)}</span>
            </div>
          </div>
        ) : (
          <p className="text-[15px] font-semibold text-ink-900">Message</p>
        )
      }
      footer={
        n && (canManual || canSend) ? (
          <>
            {canSend && (
              <Button
                variant="primary"
                icon={n.status === "failed" ? RefreshCw : Send}
                loading={retry.isPending}
                onClick={() =>
                  retry.mutate(n.id, {
                    onSuccess: (r) =>
                      ["sent", "delivered", "read", "sending"].includes(r.status)
                        ? toast({ title: "Message sent to WhatsApp" })
                        : toast({
                            tone: "error",
                            title: "WhatsApp didn't accept the message",
                            description: `${r.error ?? "It is still unsent."} You can send it by hand with “Open in WhatsApp”.`,
                          }),
                    onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
                  })
                }
              >
                {n.status === "failed" ? "Retry sending" : "Send now"}
              </Button>
            )}
            {canManual && (
              <>
                <a
                  href={waLink(n.to_phone, n.rendered_body)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOpened(true)}
                  className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-[#1f9d55] px-3.5 text-[13.5px] font-medium text-white hover:bg-[#178a49]"
                >
                  <MessageCircle size={15} /> Open in WhatsApp
                </a>
                <Button variant={opened ? "primary" : "secondary"} loading={mark.isPending} onClick={markSent}>
                  I've sent it
                </Button>
              </>
            )}
          </>
        ) : undefined
      }
    >
      {q.isLoading ? (
        <div className="p-6">
          <SkeletonTable rows={3} cols={2} />
        </div>
      ) : q.isError ? (
        <EmptyState icon={MessageCircle} title="Couldn't load this message" description={errorMessage(q.error)} />
      ) : !n ? (
        <EmptyState icon={MessageCircle} title="Message not found" description="It may have been removed by the enquiry retention clean-up." />
      ) : (
        <div className="space-y-6 px-6 py-5">
          {n.status === "awaiting_configuration" && (
            <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-amber-900 ring-1 ring-inset ring-amber-200">
              Saved but <strong>not sent</strong>: automatic WhatsApp isn't configured. Open it in WhatsApp, send it from the clinic phone, then confirm with “I've sent it”.
            </p>
          )}
          {n.status === "failed" && (
            <p className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-rose-800 ring-1 ring-inset ring-rose-200">
              <strong>Sending failed.</strong> {n.error ?? "WhatsApp didn't accept the message."}
            </p>
          )}
          {n.status === "queued" && waStatus !== "configured" && (
            <p className="rounded-xl bg-sky-50 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-sky-900 ring-1 ring-inset ring-sky-200">
              Queued while WhatsApp was connected, but the connection is not active now. Send it by hand if it is urgent.
            </p>
          )}
          <div>
            <p className="mb-2 text-[12px] font-medium uppercase tracking-[0.04em] text-ink-500">Message</p>
            <div className="whitespace-pre-wrap rounded-xl bg-sage-50 p-4 text-[13.5px] leading-relaxed text-ink-800 ring-1 ring-sage-200/70">{n.rendered_body}</div>
          </div>
          <DetailList
            items={[
              { label: "To", value: <span className="tabular">{formatPhone(n.to_phone)}</span> },
              {
                label: n.patient ? "Patient" : n.lead ? "Enquiry" : "Recipient",
                value: n.patient ? (
                  <Link to={`/patients?id=${n.patient_id}`} className="inline-flex items-center gap-1 hover:underline">
                    {n.patient.full_name} <span className="text-ink-400">{n.patient.patient_no}</span>
                  </Link>
                ) : n.lead ? (
                  <Link to={`/leads?id=${n.lead_id}`} className="inline-flex items-center gap-1 hover:underline">
                    {n.lead.full_name} <span className="text-ink-400">{n.lead.lead_no}</span>
                  </Link>
                ) : null,
              },
              {
                label: "Appointment",
                value: n.appointment_id ? (
                  <Link to={`/appointments?id=${n.appointment_id}`} className="inline-flex items-center gap-1 hover:underline">
                    Open appointment <ExternalLink size={12} />
                  </Link>
                ) : null,
              },
              { label: "Queued", value: formatDateTimeIST(n.created_at) },
              { label: "Sent", value: n.sent_at ? formatDateTimeIST(n.sent_at) : null },
              { label: "Status updated", value: formatDateTimeIST(n.status_updated_at) },
              { label: "Automatic send attempts", value: <span className="tabular">{n.attempts ?? 0}</span> },
              { label: "Last attempt", value: n.last_attempt_at ? formatDateTimeIST(n.last_attempt_at) : null },
              { label: "WhatsApp message id", value: n.provider_message_id ? <span className="font-mono text-[12px]">{n.provider_message_id}</span> : null },
            ]}
          />
          {n.error && n.status !== "failed" && (
            <Field label="Last error">
              <p className="rounded-lg bg-canvas px-3 py-2 text-[12.5px] text-ink-700 ring-1 ring-inset ring-line">{n.error}</p>
            </Field>
          )}
          {vars.length > 0 && (
            <div>
              <p className="mb-2 text-[12px] font-medium uppercase tracking-[0.04em] text-ink-500">Filled-in details</p>
              <dl className="divide-y divide-line rounded-xl ring-1 ring-line">
                {vars.map(([k, v]) => (
                  <div key={k} className="flex gap-3 px-3.5 py-2 text-[12.5px]">
                    <dt className="w-[140px] shrink-0 font-mono text-ink-400">{k}</dt>
                    <dd className="min-w-0 flex-1 break-words text-ink-800">{v == null || v === "" ? <span className="text-ink-300">—</span> : String(v)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </div>
      )}
    </SlideOver>
  );
}
