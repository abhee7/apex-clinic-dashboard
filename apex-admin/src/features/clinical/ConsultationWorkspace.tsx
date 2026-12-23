import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ClipboardCopy,
  FilePlus2,
  History,
  Lock,
  MessageSquarePlus,
  Pill,
  ShieldAlert,
  Stethoscope,
  Trash2,
} from "lucide-react";
import { Avatar, Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, Field, Input, Modal, Select, Skeleton, Textarea, useToast } from "@/components/ui";
import { useAuth } from "@/auth";
import { errorMessage } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { useStaffDirectory } from "@/data/api/patients";
import {
  forceSaveConsultationDraft,
  logConsultationAccess,
  useAuditedClinicalReader,
  saveConsultationDraft,
  toValues,
  useAddAddendum,
  useAddenda,
  useConsultation,
  useConsultationPrescriptions,
  useDeleteDraftConsultation,
  useFinaliseConsultation,
  usePreviousConsultations,
  type ConsultationDetail,
  type ConsultationValues,
  type PreviousConsultation,
} from "@/data/api/consultations";
import { APPOINTMENT_TYPE_LABEL, ageGender, clinicDate, clinicDateTime, clinicTime, clinicToday } from "@/features/patients/format";
import { CONCERN_AREA_LABEL, CONCERN_AREAS, CONSULTATION_STATUS_LABEL, CONSULTATION_STATUS_TONE, RX_STATUS_LABEL, RX_STATUS_TONE } from "./format";
import { useAutosave } from "./useAutosave";
import { SaveIndicator } from "./SaveIndicator";

const LIMITS: Record<keyof ConsultationValues, number> = {
  chief_complaint: 1000,
  duration_of_concern: 200,
  concern_area: 10,
  medical_history: 5000,
  allergies: 1000,
  examination: 5000,
  diagnosis: 2000,
  treatment_plan: 5000,
  follow_up_advice: 2000,
  follow_up_date: 10,
  clinical_notes: 10000,
};

export function ConsultationWorkspace({ consultationId }: { consultationId: string }) {
  const q = useConsultation(consultationId);
  const navigate = useNavigate();
  const auditedRead = useAuditedClinicalReader(); // owner/admin: open_consultation already logged the access

  useEffect(() => {
    if (q.data && !auditedRead) logConsultationAccess(consultationId, "open");
  }, [consultationId, q.data?.id, auditedRead]); // log once per opened record

  if (q.isLoading)
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-28 w-full rounded-2xl" />
        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <Skeleton className="h-[520px] rounded-2xl" />
          <Skeleton className="h-[320px] rounded-2xl" />
        </div>
      </div>
    );
  if (q.isError || !q.data)
    return (
      <Card>
        <EmptyState
          icon={Stethoscope}
          title={q.isError ? "Couldn't open this consultation" : "Consultation not found"}
          description={q.isError ? errorMessage(q.error) : "It may have been discarded, or you may not have access."}
          action={
            <Button variant="secondary" icon={ArrowLeft} onClick={() => navigate("/consultations")}>
              Back to consultations
            </Button>
          }
        />
      </Card>
    );
  return <Workspace key={q.data.id} c={q.data} reload={() => q.refetch()} />;
}

function Workspace({ c, reload }: { c: ConsultationDetail; reload: () => Promise<unknown> }) {
  const { role, staff } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const directory = useStaffDirectory();
  const editable = c.status === "draft" && role === "dermatologist" && staff?.id === c.dermatologist_id;
  const isOwnerDerm = role === "dermatologist" && staff?.id === c.dermatologist_id;
  const [values, setValues] = useState<ConsultationValues>(() => toValues(c));
  const stamp = useRef(c.updated_at);
  const forceNext = useRef(false);
  const finalise = useFinaliseConsultation();
  const discard = useDeleteDraftConsultation();
  const [confirmFinal, setConfirmFinal] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [justFinalised, setJustFinalised] = useState(false);
  const previous = usePreviousConsultations(c.patient_id, c.id);
  const rxs = useConsultationPrescriptions(c.id, c.patient_id);

  const save = useCallback(
    async (v: ConsultationValues) => {
      const next = forceNext.current ? await forceSaveConsultationDraft(c.id, v) : await saveConsultationDraft(c.id, v, stamp.current);
      forceNext.current = false;
      if (!next) return "conflict" as const;
      stamp.current = next;
      return "ok" as const;
    },
    [c.id],
  );
  const autosave = useAutosave(save);

  const setField = <K extends keyof ConsultationValues>(k: K, v: ConsultationValues[K]) => {
    setValues((prev) => {
      const next = { ...prev, [k]: v };
      autosave.queue(next);
      return next;
    });
  };

  const loadLatest = async () => {
    const r = (await reload()) as { data?: ConsultationDetail | null };
    autosave.resolve(false);
    if (r.data) {
      stamp.current = r.data.updated_at;
      setValues(toValues(r.data));
    }
  };
  const keepMine = () => {
    forceNext.current = true;
    autosave.resolve(true);
  };

  const doFinalise = async () => {
    if (!values.chief_complaint.trim()) {
      toast({ tone: "error", title: "Add the chief complaint before finalising" });
      return;
    }
    try {
      await autosave.flush();
      await finalise.mutateAsync(c.id);
      setJustFinalised(true);
      toast({ title: "Consultation finalised", description: "The record is now locked. Corrections can be added as addenda." });
      await reload();
    } catch (e) {
      toast({ tone: "error", title: "Couldn't finalise", description: errorMessage(e) });
    }
  };

  const lastAllergies = (previous.data ?? []).find((p) => p.allergies?.trim());
  const lastHistory = (previous.data ?? []).find((p) => p.medical_history?.trim());
  const author = directory.data?.byId.get(c.dermatologist_id);
  const finaliser = c.finalised_by ? directory.data?.byId.get(c.finalised_by) : undefined;
  const allergies = editable ? values.allergies : (c.allergies ?? "");

  return (
    <div>
      {/* Top bar */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => navigate("/consultations")}>
          Consultations
        </Button>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {editable && <SaveIndicator state={autosave.state} savedAt={autosave.savedAt} error={autosave.error} onRetry={autosave.retry} />}
          {c.appointment && (
            <Button variant="secondary" size="sm" icon={CalendarClock} onClick={() => navigate(`/appointments?id=${c.appointment!.id}`)}>
              Back to appointment
            </Button>
          )}
          {isOwnerDerm && (
            <Button variant="secondary" size="sm" icon={Pill} onClick={() => navigate(`/prescriptions?new=1&consultationId=${c.id}`)}>
              Write prescription
            </Button>
          )}
          {editable && (
            <Button variant="ghost" size="icon-sm" icon={Trash2} aria-label="Discard draft" title="Discard draft" className="hover:bg-rose-50 hover:text-rose-600" onClick={() => setConfirmDiscard(true)} />
          )}
          {editable && (
            <Button variant="primary" size="sm" icon={Lock} loading={finalise.isPending} onClick={() => setConfirmFinal(true)}>
              Finalise
            </Button>
          )}
        </div>
      </div>

      {/* Patient header */}
      <Card className="mb-4 p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
          <div className="flex min-w-0 items-center gap-4">
            <Avatar name={c.patient.full_name} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Link to={`/patients?id=${c.patient.id}`} className="truncate font-display text-[21px] font-[500] tracking-[-0.02em] text-ink-950 hover:text-brand-700">
                  {c.patient.full_name}
                </Link>
                <Badge tone={CONSULTATION_STATUS_TONE[c.status]} dot size="sm">
                  {CONSULTATION_STATUS_LABEL[c.status]}
                </Badge>
              </div>
              <p className="mt-0.5 text-[12.5px] text-ink-500">
                <span className="font-mono text-ink-600">{c.patient.patient_no}</span> · {ageGender(c.patient)}
                {c.appointment && (
                  <>
                    {" "}
                    · {APPOINTMENT_TYPE_LABEL[c.appointment.type]} · {clinicDate(c.appointment.starts_at)}, {clinicTime(c.appointment.starts_at)}
                  </>
                )}
              </p>
              <p className="mt-0.5 text-[12px] text-ink-400">
                {author?.full_name ?? "Dermatologist"} · started {clinicDateTime(c.consulted_at)}
              </p>
            </div>
          </div>
          <div
            className={cn(
              "rounded-xl px-4 py-3 ring-1 ring-inset lg:ml-auto lg:max-w-[420px]",
              allergies.trim() ? "bg-rose-50 text-rose-800 ring-rose-200" : "bg-muted/70 text-ink-600 ring-line",
            )}
          >
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em]">
              <ShieldAlert size={13} /> Allergies
            </p>
            <p className="mt-1 whitespace-pre-wrap text-[13px] font-medium">
              {allergies.trim() ? allergies : lastAllergies ? `Not recorded in this visit · previously: ${lastAllergies.allergies}` : "None recorded"}
            </p>
          </div>
        </div>
      </Card>

      {autosave.state === "conflict" && (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 px-4 py-3 text-[12.5px] text-amber-900 ring-1 ring-inset ring-amber-200">
          <AlertTriangle size={15} />
          <span className="min-w-0 flex-1">This consultation was changed in another window or tab. Choose which version to keep; autosave is paused.</span>
          <Button size="xs" variant="secondary" onClick={() => void loadLatest()}>
            Load latest
          </Button>
          <Button size="xs" variant="primary" onClick={keepMine}>
            Keep my version
          </Button>
        </div>
      )}

      {justFinalised && c.status === "final" && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-sage-50 px-4 py-3 text-[12.5px] text-sage-700 ring-1 ring-inset ring-sage-200">
          <CheckCircle2 size={15} />
          <span className="min-w-0 flex-1">Finalised. Mark the appointment completed from the appointment, or write the prescription now.</span>
          {c.appointment && (
            <Button size="xs" variant="secondary" icon={CalendarClock} onClick={() => navigate(`/appointments?id=${c.appointment!.id}`)}>
              Back to appointment
            </Button>
          )}
          <Button size="xs" variant="primary" icon={Pill} onClick={() => navigate(`/prescriptions?new=1&consultationId=${c.id}`)}>
            Write prescription
          </Button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          {!editable && (
            <div className="flex items-center gap-2 rounded-xl bg-muted/70 px-4 py-2.5 text-[12.5px] text-ink-600 ring-1 ring-inset ring-line">
              <Lock size={13} />
              {c.status === "final"
                ? `Finalised by ${finaliser?.full_name ?? author?.full_name ?? "the dermatologist"} on ${clinicDateTime(c.finalised_at)}. This record is locked.`
                : "Read-only: this draft belongs to another dermatologist."}
            </div>
          )}

          <Section title="Presenting concern">
            <div className="grid gap-4 sm:grid-cols-[1fr_200px_160px]">
              <TextField label="Chief complaint" required k="chief_complaint" values={values} set={setField} editable={editable} rows={2} placeholder="In the patient's words" />
              <TextField label="Duration of concern" k="duration_of_concern" values={values} set={setField} editable={editable} single placeholder="e.g. 6 months" />
              <Field label="Concern area">
                {(id) =>
                  editable ? (
                    <Select id={id} value={values.concern_area} onChange={(e) => setField("concern_area", e.target.value as ConsultationValues["concern_area"])}>
                      <option value="">Not set</option>
                      {CONCERN_AREAS.map((a) => (
                        <option key={a} value={a}>
                          {CONCERN_AREA_LABEL[a]}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <ReadValue>{values.concern_area ? CONCERN_AREA_LABEL[values.concern_area] : ""}</ReadValue>
                  )
                }
              </Field>
            </div>
          </Section>

          <Section title="History">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <TextField label="Relevant medical history" k="medical_history" values={values} set={setField} editable={editable} rows={4} />
                {editable && !values.medical_history.trim() && lastHistory && (
                  <CarryForward label="medical history" prev={lastHistory} text={lastHistory.medical_history!} onCopy={() => setField("medical_history", lastHistory.medical_history!)} />
                )}
              </div>
              <div>
                <TextField label="Allergies" k="allergies" values={values} set={setField} editable={editable} rows={4} placeholder="Drug, food or contact allergies; write “No known allergies” if none" />
                {editable && !values.allergies.trim() && lastAllergies && (
                  <CarryForward label="allergies" prev={lastAllergies} text={lastAllergies.allergies!} onCopy={() => setField("allergies", lastAllergies.allergies!)} />
                )}
              </div>
            </div>
          </Section>

          <Section title="Examination & diagnosis">
            <div className="space-y-4">
              <TextField label="Clinical examination" k="examination" values={values} set={setField} editable={editable} rows={4} />
              <TextField label="Diagnosis" k="diagnosis" values={values} set={setField} editable={editable} rows={2} />
            </div>
          </Section>

          <Section title="Plan & follow-up">
            <div className="space-y-4">
              <TextField label="Treatment plan" k="treatment_plan" values={values} set={setField} editable={editable} rows={4} />
              <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
                <TextField label="Follow-up advice" k="follow_up_advice" values={values} set={setField} editable={editable} rows={2} />
                <Field label="Follow-up date">
                  {(id) =>
                    editable ? (
                      <Input id={id} type="date" min={clinicToday()} value={values.follow_up_date} onChange={(e) => setField("follow_up_date", e.target.value)} />
                    ) : (
                      <ReadValue>{values.follow_up_date ? clinicDate(values.follow_up_date) : ""}</ReadValue>
                    )
                  }
                </Field>
              </div>
            </div>
          </Section>

          <Section title="Clinical notes">
            <TextField label="Notes" k="clinical_notes" values={values} set={setField} editable={editable} rows={5} placeholder="Free-text notes for the clinical record" />
          </Section>

          {c.status === "final" && <Addenda consultationId={c.id} canAdd={role === "dermatologist"} />}
        </div>

        <aside className="space-y-4">
          <Card>
            <CardHeader title="Prescriptions" icon={Pill} subtitle="From this consultation" />
            <div className="px-5 pb-5">
              {rxs.isLoading ? (
                <Skeleton className="h-10 w-full" />
              ) : !rxs.data?.length ? (
                <p className="text-[12.5px] text-ink-500">No prescription written yet.</p>
              ) : (
                <ul className="space-y-1.5">
                  {rxs.data.map((r) => (
                    <li key={r.id}>
                      <Link to={`/prescriptions?id=${r.id}`} className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[12.5px] ring-1 ring-inset ring-line hover:bg-canvas">
                        <span className="font-mono text-ink-800">{r.rx_no ?? "Draft"}</span>
                        <Badge tone={RX_STATUS_TONE[r.status]} size="sm">
                          {RX_STATUS_LABEL[r.status]}
                        </Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {isOwnerDerm && (
                <Button className="mt-3 w-full justify-center" size="sm" variant="subtle" icon={FilePlus2} onClick={() => navigate(`/prescriptions?new=1&consultationId=${c.id}`)}>
                  Write prescription
                </Button>
              )}
            </div>
          </Card>
          <PreviousList items={previous.data} loading={previous.isLoading} />
        </aside>
      </div>

      <ConfirmDialog
        open={confirmFinal}
        onClose={() => setConfirmFinal(false)}
        title="Finalise this consultation?"
        description="Finalising locks the record and stamps you as the author with today's time. It can't be edited afterwards; any correction is added as a dated addendum."
        confirmLabel="Finalise & lock"
        onConfirm={() => void doFinalise()}
      />
      <ConfirmDialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        danger
        title="Discard this draft?"
        description="The draft consultation and everything typed in it will be deleted. You can start a new one from the appointment."
        confirmLabel="Discard draft"
        onConfirm={() =>
          discard.mutate(c.id, {
            onSuccess: () => {
              toast({ title: "Draft discarded" });
              navigate("/consultations", { replace: true });
            },
            onError: (e) => toast({ tone: "error", title: "Couldn't discard the draft", description: errorMessage(e) }),
          })
        }
      />
    </div>
  );
}

/* ----------------------------------------------------------------- pieces */

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="p-5">
      <h3 className="mb-3 text-[13px] font-semibold tracking-[-0.01em] text-ink-900">{title}</h3>
      {children}
    </Card>
  );
}

function ReadValue({ children }: { children: ReactNode }) {
  const empty = children === "" || children == null;
  return <p className={cn("whitespace-pre-wrap text-[13.5px] leading-relaxed", empty ? "text-ink-400" : "text-ink-900")}>{empty ? "—" : children}</p>;
}

type TextKey = Exclude<keyof ConsultationValues, "concern_area" | "follow_up_date">;

function TextField({
  label,
  k,
  values,
  set,
  editable,
  rows = 3,
  single,
  required,
  placeholder,
}: {
  label: string;
  k: TextKey;
  values: ConsultationValues;
  set: <K extends keyof ConsultationValues>(k: K, v: ConsultationValues[K]) => void;
  editable: boolean;
  rows?: number;
  single?: boolean;
  required?: boolean;
  placeholder?: string;
}) {
  const v = values[k];
  const max = LIMITS[k];
  return (
    <Field label={label} required={required && editable} hint={editable && v.length > max * 0.8 ? `${v.length}/${max}` : undefined}>
      {(id) =>
        !editable ? (
          <ReadValue>{v}</ReadValue>
        ) : single ? (
          <Input id={id} value={v} maxLength={max} placeholder={placeholder} onChange={(e) => set(k, e.target.value)} />
        ) : (
          <Textarea id={id} value={v} rows={rows} maxLength={max} placeholder={placeholder} onChange={(e) => set(k, e.target.value)} />
        )
      }
    </Field>
  );
}

function CarryForward({ label, prev, text, onCopy }: { label: string; prev: PreviousConsultation; text: string; onCopy: () => void }) {
  return (
    <div className="mt-2 rounded-lg bg-canvas px-3 py-2 text-[12px] text-ink-600 ring-1 ring-inset ring-line">
      <p className="line-clamp-2">
        <span className="font-medium text-ink-700">Recorded on {clinicDate(prev.consulted_at)}:</span> {text}
      </p>
      <button type="button" onClick={onCopy} className="mt-1 inline-flex items-center gap-1 font-medium text-brand-700 hover:text-brand-800">
        <ClipboardCopy size={12} /> Copy previous {label} after confirming with the patient
      </button>
    </div>
  );
}

function PreviousList({ items, loading }: { items: PreviousConsultation[] | undefined; loading: boolean }) {
  const directory = useStaffDirectory();
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <Card>
      <CardHeader title="Previous consultations" icon={History} subtitle={items ? `${items.length} on record` : undefined} />
      <div className="px-3 pb-4">
        {loading ? (
          <div className="space-y-2 px-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : !items?.length ? (
          <p className="px-2 text-[12.5px] text-ink-500">This is the patient's first consultation.</p>
        ) : (
          <ul className="space-y-1">
            {items.map((p) => {
              const open = openId === p.id;
              return (
                <li key={p.id} className="rounded-xl ring-1 ring-inset ring-line">
                  <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : p.id)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left">
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-semibold text-ink-900">{clinicDate(p.consulted_at)}</p>
                      <p className="truncate text-[12px] text-ink-500">{p.diagnosis || p.chief_complaint || "No diagnosis recorded"}</p>
                    </div>
                    {p.status === "draft" && (
                      <Badge tone="amber" size="sm">
                        Draft
                      </Badge>
                    )}
                    <ChevronDown size={14} className={cn("shrink-0 text-ink-400 transition-transform", open && "rotate-180")} />
                  </button>
                  {open && (
                    <div className="space-y-2 border-t border-line px-3 py-2.5 text-[12px]">
                      {(
                        [
                          ["Complaint", p.chief_complaint],
                          ["Duration", p.duration_of_concern],
                          ["Area", p.concern_area ? CONCERN_AREA_LABEL[p.concern_area] : null],
                          ["History", p.medical_history],
                          ["Allergies", p.allergies],
                          ["Examination", p.examination],
                          ["Diagnosis", p.diagnosis],
                          ["Plan", p.treatment_plan],
                          ["Follow-up", [p.follow_up_advice, p.follow_up_date ? clinicDate(p.follow_up_date) : null].filter(Boolean).join(" · ") || null],
                        ] as const
                      )
                        .filter(([, v]) => v)
                        .map(([k, v]) => (
                          <div key={k}>
                            <p className="font-medium text-ink-500">{k}</p>
                            <p className="whitespace-pre-wrap text-ink-800">{v}</p>
                          </div>
                        ))}
                      <p className="flex items-center justify-between pt-1 text-ink-400">
                        <span>{directory.data?.byId.get(p.dermatologist_id)?.full_name ?? ""}</span>
                        <Link to={`/consultations?id=${p.id}`} className="font-medium text-brand-700 hover:text-brand-800">
                          Open
                        </Link>
                      </p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}

function Addenda({ consultationId, canAdd }: { consultationId: string; canAdd: boolean }) {
  const q = useAddenda(consultationId);
  const add = useAddAddendum();
  const directory = useStaffDirectory();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-ink-900">Addenda</h3>
        {canAdd && (
          <Button size="xs" variant="subtle" icon={MessageSquarePlus} onClick={() => setOpen(true)}>
            Add addendum
          </Button>
        )}
      </div>
      {q.isLoading ? (
        <Skeleton className="h-12 w-full" />
      ) : !q.data?.length ? (
        <p className="text-[12.5px] text-ink-500">No addenda. Corrections or later observations are added here and are never edited.</p>
      ) : (
        <ol className="space-y-3">
          {q.data.map((a) => (
            <li key={a.id} className="rounded-xl bg-canvas px-4 py-3 ring-1 ring-inset ring-line">
              <p className="text-[11.5px] font-medium text-ink-500">
                {clinicDateTime(a.created_at)} · {a.created_by ? (directory.data?.byId.get(a.created_by)?.full_name ?? "Dermatologist") : "System"}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-ink-800">{a.body}</p>
            </li>
          ))}
        </ol>
      )}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Add an addendum"
        description="Addenda are dated, signed with your name and can't be edited or deleted."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={add.isPending}
              disabled={!body.trim()}
              onClick={() =>
                add.mutate(
                  { consultationId, body },
                  {
                    onSuccess: () => {
                      toast({ title: "Addendum added" });
                      setBody("");
                      setOpen(false);
                    },
                    onError: (e) => toast({ tone: "error", title: "Couldn't add the addendum", description: errorMessage(e) }),
                  },
                )
              }
            >
              Add addendum
            </Button>
          </>
        }
      >
        <Textarea aria-label="Addendum" rows={5} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="e.g. Lab results received: …" />
      </Modal>
    </Card>
  );
}
