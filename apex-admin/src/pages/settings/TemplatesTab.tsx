import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Info, MessageSquareText, Plus, X } from "lucide-react";
import { useMessageTemplates, useUpdateTemplate, type TemplateRow } from "@/data/api/settings";
import { errorMessage } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, Field, Input, Select, Skeleton, Switch, Textarea, useToast } from "@/components/ui";
import { SaveBar } from "./SaveBar";

/* Variables the database fills in for each message (see supabase/migrations: queue_notification,
   appointment_message_vars, leads_queue_notifications, and the callers' extra variables). */
const COMMON = ["patient_name", "patient_no", "clinic_name", "clinic_phone"];
const APPOINTMENT = [...COMMON, "appointment_date", "appointment_time", "appt_no", "doctor_name", "service_name", "reason", "clinic_address"];
const VARIABLES_FOR: Record<string, string[]> = {
  request_received: ["patient_name", "enquiry_ref", "preferred_date", "preferred_time", "clinic_name", "clinic_phone"],
  appointment_confirmed: APPOINTMENT,
  appointment_rescheduled: APPOINTMENT,
  appointment_reminder: APPOINTMENT,
  appointment_cancelled: APPOINTMENT,
  prescription_ready: [...COMMON, "rx_no"],
  payment_receipt: [...COMMON, "amount", "invoice_no"],
};
const ALL_VARS = [...new Set(Object.values(VARIABLES_FOR).flat())];

const LANGUAGES = [
  { value: "en", label: "English (en)" },
  { value: "en_US", label: "English US (en_US)" },
  { value: "en_GB", label: "English UK (en_GB)" },
  { value: "hi", label: "Hindi (hi)" },
  { value: "mr", label: "Marathi (mr)" },
  { value: "gu", label: "Gujarati (gu)" },
  { value: "ta", label: "Tamil (ta)" },
  { value: "te", label: "Telugu (te)" },
  { value: "kn", label: "Kannada (kn)" },
  { value: "bn", label: "Bengali (bn)" },
];

const VAR_RE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

function varsIn(body: string) {
  return [...new Set([...body.matchAll(VAR_RE)].map((m) => m[1]))];
}

interface Draft {
  name: string;
  body: string;
  wa_template_name: string;
  wa_variables: string[];
  language: string;
  is_active: boolean;
}
const toDraft = (t: TemplateRow): Draft => ({
  name: t.name,
  body: t.body,
  wa_template_name: t.wa_template_name ?? "",
  wa_variables: [...t.wa_variables],
  language: t.language,
  is_active: t.is_active,
});

export function TemplatesTab() {
  const list = useMessageTemplates();
  const [selected, setSelected] = useState<string | null>(null);
  const templates = list.data ?? [];
  const current = templates.find((t) => t.key === selected) ?? templates[0] ?? null;

  if (list.isLoading)
    return (
      <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Skeleton className="h-[320px] rounded-2xl" />
        <Skeleton className="h-[480px] rounded-2xl" />
      </div>
    );
  if (list.isError) return <Card><EmptyState icon={MessageSquareText} title="Couldn't load templates" description={errorMessage(list.error)} /></Card>;
  if (!templates.length)
    return (
      <Card>
        <EmptyState
          icon={MessageSquareText}
          title="No message templates"
          description="Run supabase/seed-config.sql once to load the standard patient messages (confirmation, reminder, receipt…), then edit the wording here."
        />
      </Card>
    );

  return (
    <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)] xl:gap-6">
      <Card className="self-start p-2">
        <p className="px-3 pb-1 pt-2 text-[11.5px] font-medium uppercase tracking-[0.04em] text-ink-400">Patient messages</p>
        <ul>
          {templates.map((t) => (
            <li key={t.key}>
              <button
                type="button"
                onClick={() => setSelected(t.key)}
                aria-current={current?.key === t.key}
                className={cn(
                  "flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left transition",
                  current?.key === t.key ? "bg-brand-50/70 text-ink-900" : "text-ink-700 hover:bg-canvas",
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{t.name}</span>
                  <span className="block truncate font-mono text-[11px] text-ink-400">{t.key}</span>
                </span>
                {!t.is_active ? (
                  <Badge size="sm">Off</Badge>
                ) : t.wa_template_name ? (
                  <Badge tone="sage" size="sm">
                    Approved name
                  </Badge>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      </Card>
      {current && <TemplateEditor key={current.key + current.updated_at} t={current} />}
    </div>
  );
}

function TemplateEditor({ t }: { t: TemplateRow }) {
  const toast = useToast();
  const update = useUpdateTemplate();
  const [d, setD] = useState<Draft>(() => toDraft(t));
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setD(toDraft(t)), [t]);

  const available = VARIABLES_FOR[t.key] ?? ALL_VARS;
  const used = useMemo(() => varsIn(d.body), [d.body]);
  const unknown = used.filter((v) => !available.includes(v));
  const notInOrder = d.wa_template_name ? used.filter((v) => !d.wa_variables.includes(v)) : [];
  const dirty = JSON.stringify(d) !== JSON.stringify(toDraft(t));

  const errors = {
    name: !d.name.trim() ? "Enter a name" : d.name.length > 120 ? "Keep it under 120 characters" : undefined,
    body: !d.body.trim() ? "The message can't be empty" : d.body.length > 1024 ? "WhatsApp templates allow up to 1024 characters" : undefined,
    wa: d.wa_template_name && !/^[a-z0-9_]{1,512}$/.test(d.wa_template_name) ? "Lowercase letters, digits and underscores only, exactly as in WhatsApp Manager" : undefined,
  };
  const invalid = Object.values(errors).some(Boolean);

  const insertVar = (v: string) => {
    const el = bodyRef.current;
    const token = `{{${v}}}`;
    if (!el) return setD((x) => ({ ...x, body: x.body + token }));
    const start = el.selectionStart ?? d.body.length;
    const end = el.selectionEnd ?? start;
    const body = d.body.slice(0, start) + token + d.body.slice(end);
    setD((x) => ({ ...x, body }));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const move = (i: number, dir: -1 | 1) =>
    setD((x) => {
      const arr = [...x.wa_variables];
      const j = i + dir;
      if (j < 0 || j >= arr.length) return x;
      [arr[i], arr[j]] = [arr[j], arr[i]];
      return { ...x, wa_variables: arr };
    });

  const save = () => {
    if (invalid) return;
    update.mutate(
      {
        key: t.key,
        patch: {
          name: d.name.trim(),
          body: d.body,
          wa_template_name: d.wa_template_name.trim() || null,
          wa_variables: d.wa_variables,
          language: d.language,
          is_active: d.is_active,
        },
      },
      {
        onSuccess: () => toast({ title: "Template saved", description: "Used for every new message of this type." }),
        onError: (e) => toast({ tone: "error", title: "Couldn't save the template", description: errorMessage(e) }),
      },
    );
  };

  return (
    <div className="min-w-0">
      <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader title={t.name} subtitle={<span className="font-mono">{t.key}</span>} icon={MessageSquareText} />
          <CardBody className="space-y-5">
            <Switch
              checked={d.is_active}
              onChange={(v) => setD((x) => ({ ...x, is_active: v }))}
              label="Send this message"
              description={d.is_active ? "Queued automatically when the event happens, or when staff send it." : "Off: nothing is queued for this event and staff can't send it."}
            />
            <Field label="Name" required error={errors.name}>
              {(id) => <Input id={id} value={d.name} onChange={(e) => setD((x) => ({ ...x, name: e.target.value }))} invalid={!!errors.name} />}
            </Field>
            <Field
              label="Message"
              required
              error={errors.body}
              hint={
                <span className="tabular">
                  {d.body.length}/1024 characters. Placeholders in double braces are filled in for each patient.
                </span>
              }
            >
              {(id) => (
                <Textarea
                  id={id}
                  ref={bodyRef}
                  rows={6}
                  value={d.body}
                  onChange={(e) => setD((x) => ({ ...x, body: e.target.value }))}
                  invalid={!!errors.body}
                  className="font-[450]"
                />
              )}
            </Field>
            <div>
              <p className="text-[12.5px] font-medium text-ink-700">Insert a placeholder</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {available.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => insertVar(v)}
                    className={cn(
                      "rounded-full px-2.5 py-1 font-mono text-[11.5px] ring-1 ring-inset transition",
                      used.includes(v) ? "bg-brand-50 text-brand-800 ring-brand-200" : "bg-white text-ink-600 ring-line-strong hover:bg-canvas",
                    )}
                  >
                    {`{{${v}}}`}
                  </button>
                ))}
              </div>
              {unknown.length > 0 && (
                <p className="mt-2 text-[12px] text-amber-700">
                  {unknown.map((v) => `{{${v}}}`).join(", ")} {unknown.length === 1 ? "isn't" : "aren't"} provided for this message and will be left blank.
                </p>
              )}
            </div>

            <div className="border-t border-line pt-5">
              <p className="text-[13.5px] font-semibold text-ink-900">WhatsApp Cloud API</p>
              <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-500">
                Automatic sending uses a template approved by Meta in WhatsApp Manager. Enter its exact name, its language, and the order of its {"{{1}}, {{2}}…"}{" "}
                parameters. Until then, messages can still be sent by hand from the Messages tab.
              </p>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <Field label="Approved template name" optional error={errors.wa}>
                  {(id) => (
                    <Input
                      id={id}
                      value={d.wa_template_name}
                      placeholder="e.g. appointment_confirmed_v1"
                      className="font-mono"
                      onChange={(e) => setD((x) => ({ ...x, wa_template_name: e.target.value.trim() }))}
                      invalid={!!errors.wa}
                    />
                  )}
                </Field>
                <Field label="Template language">
                  {(id) => (
                    <Select id={id} value={d.language} onChange={(e) => setD((x) => ({ ...x, language: e.target.value }))}>
                      {[...LANGUAGES, ...(LANGUAGES.some((l) => l.value === d.language) ? [] : [{ value: d.language, label: d.language }])].map((l) => (
                        <option key={l.value} value={l.value}>
                          {l.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              </div>
              <div className="mt-4">
                <p className="text-[12.5px] font-medium text-ink-700">Parameter order</p>
                {d.wa_variables.length === 0 ? (
                  <p className="mt-1 text-[12.5px] text-ink-400">No parameters.</p>
                ) : (
                  <ol className="mt-2 space-y-1.5">
                    {d.wa_variables.map((v, i) => (
                      <li key={`${v}-${i}`} className="flex items-center gap-2 rounded-lg bg-canvas/70 px-2.5 py-1.5 ring-1 ring-inset ring-line">
                        <span className="w-9 font-mono text-[11.5px] text-ink-400">{`{{${i + 1}}}`}</span>
                        <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-ink-800">{v}</span>
                        <Button variant="ghost" size="icon-sm" icon={ArrowUp} aria-label={`Move ${v} up`} disabled={i === 0} onClick={() => move(i, -1)} />
                        <Button variant="ghost" size="icon-sm" icon={ArrowDown} aria-label={`Move ${v} down`} disabled={i === d.wa_variables.length - 1} onClick={() => move(i, 1)} />
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          icon={X}
                          aria-label={`Remove ${v}`}
                          onClick={() => setD((x) => ({ ...x, wa_variables: x.wa_variables.filter((_, j) => j !== i) }))}
                        />
                      </li>
                    ))}
                  </ol>
                )}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {available
                    .filter((v) => !d.wa_variables.includes(v))
                    .map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setD((x) => ({ ...x, wa_variables: [...x.wa_variables, v] }))}
                        className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 font-mono text-[11px] text-ink-500 ring-1 ring-inset ring-line-strong hover:bg-canvas"
                      >
                        <Plus size={11} /> {v}
                      </button>
                    ))}
                </div>
                {notInOrder.length > 0 && (
                  <p className="mt-2 text-[12px] text-amber-700">
                    The message uses {notInOrder.map((v) => `{{${v}}}`).join(", ")}, which {notInOrder.length === 1 ? "isn't" : "aren't"} in the parameter order. Add{" "}
                    {notInOrder.length === 1 ? "it" : "them"} if the approved template needs {notInOrder.length === 1 ? "it" : "them"}.
                  </p>
                )}
              </div>
            </div>
          </CardBody>
        </Card>

        <aside className="space-y-4 2xl:sticky 2xl:top-24 2xl:self-start">
          <Card className="overflow-hidden">
            <div className="border-b border-line px-4 py-3">
              <p className="text-[12.5px] font-semibold text-ink-900">Preview</p>
              <p className="text-[11.5px] text-ink-500">Highlighted placeholders are replaced with each patient's details.</p>
            </div>
            <div className="bg-[#efeae2] p-4">
              <div className="ml-auto max-w-[95%] whitespace-pre-wrap rounded-xl rounded-tr-sm bg-[#d9fdd3] px-3 py-2 text-[13px] leading-relaxed text-ink-900 shadow-sm">
                <Highlighted body={d.body} available={available} />
              </div>
            </div>
          </Card>
          <div className="flex items-start gap-2.5 rounded-2xl bg-brand-50/50 px-4 py-3 text-[12px] leading-relaxed text-ink-600 ring-1 ring-inset ring-brand-100">
            <Info size={14} className="mt-0.5 shrink-0 text-brand-700" />
            <p>
              When an approved template name is set, WhatsApp sends <em>Meta's approved wording</em> with the parameters above, so keep this text identical to the
              approved template. Without it, this text is what staff send by hand.
            </p>
          </div>
        </aside>
      </div>
      <SaveBar show={dirty} saving={update.isPending} onSave={save} onDiscard={() => setD(toDraft(t))} message={invalid ? "Fix the highlighted fields" : "Unsaved template changes"} />
    </div>
  );
}

function Highlighted({ body, available }: { body: string; available: string[] }) {
  if (!body.trim()) return <span className="text-ink-400">Your message appears here.</span>;
  const parts: { text: string; v?: string }[] = [];
  let last = 0;
  for (const m of body.matchAll(VAR_RE)) {
    const i = m.index ?? 0;
    if (i > last) parts.push({ text: body.slice(last, i) });
    parts.push({ text: m[0], v: m[1] });
    last = i + m[0].length;
  }
  if (last < body.length) parts.push({ text: body.slice(last) });
  return (
    <>
      {parts.map((p, i) =>
        p.v ? (
          <span
            key={i}
            className={cn(
              "rounded px-1 font-mono text-[11.5px] ring-1 ring-inset",
              available.includes(p.v) ? "bg-brand-100/80 text-brand-800 ring-brand-300/60" : "bg-amber-100 text-amber-800 ring-amber-300 line-through",
            )}
            title={available.includes(p.v) ? undefined : "Not provided for this message: will be left blank"}
          >
            {p.text}
          </span>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </>
  );
}
