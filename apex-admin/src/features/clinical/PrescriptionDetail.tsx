import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Ban,
  Lock,
  MessageCircle,
  Plus,
  Printer,
  Search,
  Star,
  Stethoscope,
  Trash2,
  X,
} from "lucide-react";
import { Avatar, Badge, Button, Card, Checkbox, ConfirmDialog, EmptyState, Field, Input, Modal, Select, Skeleton, Textarea, useToast } from "@/components/ui";
import { useAuth } from "@/auth";
import { errorMessage } from "@/lib/supabase";
import { useStaffDirectory } from "@/data/api/patients";
import { openPrescription } from "@/data/api/security";
import {
  blankItem,
  itemToDraft,
  logPrescriptionAccess,
  savePrescriptionHeader,
  savePrescriptionItems,
  snapshotOf,
  useAddFavourite,
  useClinicLetterhead,
  useDeleteDraftPrescription,
  useDeleteFavourite,
  useFavourites,
  useFinalisePrescription,
  usePrescription,
  useReplacedRx,
  useReplacement,
  useVoidPrescription,
  type HeaderDraft,
  type ItemDraft,
  type PrescriptionDetail as Rx,
} from "@/data/api/prescriptions";
import { useSendMessage, type SendMessageResult } from "@/features/notifications/useSendMessage";
import { ManualSendDialog } from "@/features/notifications/ManualSendDialog";
import { ageGender, clinicDateTime, clinicToday } from "@/features/patients/format";
import { ROUTE_LABEL, ROUTES, RX_STATUS_LABEL, RX_STATUS_TONE } from "./format";
import { useAutosave } from "./useAutosave";
import { SaveIndicator } from "./SaveIndicator";
import { RxDocument, RxPrintPortal } from "./PrescriptionPrint";

export function PrescriptionDetail({ id, autoPrint, onAutoPrintHandled }: { id: string; autoPrint?: boolean; onAutoPrintHandled?: () => void }) {
  const q = usePrescription(id);
  const navigate = useNavigate();
  const { role } = useAuth();
  const auditedRead = role === "owner" || role === "admin"; // open_prescription already logged the access
  useEffect(() => {
    if (q.data && !auditedRead) logPrescriptionAccess(id, "open");
  }, [id, q.data?.id, auditedRead]);

  if (q.isLoading)
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-[420px] w-full rounded-2xl" />
      </div>
    );
  if (q.isError || !q.data)
    return (
      <Card>
        <EmptyState
          icon={Stethoscope}
          title={q.isError ? "Couldn't open this prescription" : "Prescription not found"}
          description={q.isError ? errorMessage(q.error) : "It may have been discarded, or you may not have access to drafts."}
          action={
            <Button variant="secondary" icon={ArrowLeft} onClick={() => navigate("/prescriptions")}>
              Back to prescriptions
            </Button>
          }
        />
      </Card>
    );
  return <View key={`${q.data.id}:${q.data.status}`} rx={q.data} reload={() => q.refetch()} autoPrint={autoPrint} onAutoPrintHandled={onAutoPrintHandled} />;
}

function View({ rx, reload, autoPrint, onAutoPrintHandled }: { rx: Rx; reload: () => Promise<unknown>; autoPrint?: boolean; onAutoPrintHandled?: () => void }) {
  const { role, staff } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const directory = useStaffDirectory();
  const clinic = useClinicLetterhead();
  const doctor = directory.data?.byId.get(rx.dermatologist_id);
  const isMine = role === "dermatologist" && staff?.id === rx.dermatologist_id;
  const editable = rx.status === "draft" && isMine;
  const [preview, setPreview] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [manual, setManual] = useState<SendMessageResult | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const send = useSendMessage();
  const replacement = useReplacement(rx.id, rx.status === "void");
  const replaced = useReplacedRx(rx.replaces_id);

  useEffect(() => {
    if (autoPrint && rx.status !== "draft") setPreview(true);
    if (autoPrint) onAutoPrintHandled?.();
  }, [autoPrint]);

  const canSend = rx.status === "final" && (role === "dermatologist" || role === "owner" || role === "admin");
  const sendToPatient = () =>
    send.mutate(
      { templateKey: "prescription_ready", patientId: rx.patient_id, variables: { rx_no: rx.rx_no } },
      {
        onSuccess: (r) => {
          if (r.manual) setManual(r);
          else toast({ title: "Message sent", description: `Prescription ${rx.rx_no} · ${rx.patient.full_name}` });
        },
        onError: (e) => toast({ tone: "error", title: "Couldn't send the message", description: errorMessage(e) }),
      },
    );

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => navigate("/prescriptions")}>
          Prescriptions
        </Button>
        {rx.consultation && (role === "dermatologist" || role === "owner" || role === "admin") && (
          <Button variant="ghost" size="sm" icon={Stethoscope} onClick={() => navigate(`/consultations?id=${rx.consultation!.id}`)}>
            Consultation
          </Button>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {rx.status !== "draft" && (
            <Button variant="secondary" size="sm" icon={Printer} onClick={() => setPreview(true)}>
              Print
            </Button>
          )}
          {canSend && (
            <Button variant="secondary" size="sm" icon={MessageCircle} loading={send.isPending} onClick={sendToPatient}>
              Send to patient
            </Button>
          )}
          {rx.status === "final" && isMine && (
            <Button variant="secondary" size="sm" icon={Ban} className="hover:text-rose-600" onClick={() => setVoidOpen(true)}>
              Void & reissue
            </Button>
          )}
        </div>
      </div>

      <Card className="mb-4 p-5">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={rx.patient.full_name} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link to={`/patients?id=${rx.patient.id}&tab=prescriptions`} className="truncate font-display text-[21px] font-[500] tracking-[-0.02em] text-ink-950 hover:text-brand-700">
                {rx.patient.full_name}
              </Link>
              <Badge tone={RX_STATUS_TONE[rx.status]} dot size="sm">
                {RX_STATUS_LABEL[rx.status]}
              </Badge>
              {rx.rx_no && <span className="font-mono text-[13px] font-semibold text-ink-700">{rx.rx_no}</span>}
            </div>
            <p className="mt-0.5 text-[12.5px] text-ink-500">
              <span className="font-mono text-ink-600">{rx.patient.patient_no}</span> · {ageGender(rx.patient)} · {doctor?.full_name ?? "Dermatologist"}
              {rx.finalised_at ? ` · finalised ${clinicDateTime(rx.finalised_at)}` : ` · started ${clinicDateTime(rx.created_at)}`}
            </p>
          </div>
        </div>
      </Card>

      {rx.replaces_id && (
        <p className="mb-4 rounded-xl bg-sky-50 px-4 py-2.5 text-[12.5px] text-sky-800 ring-1 ring-inset ring-sky-200">
          Reissue of{" "}
          <Link className="font-semibold underline underline-offset-2" to={`/prescriptions?id=${rx.replaces_id}`}>
            {replaced.data?.rx_no ?? "a voided prescription"}
          </Link>
          {replaced.data?.voided_reason ? ` (voided: ${replaced.data.voided_reason})` : ""}.
        </p>
      )}
      {rx.status === "void" && (
        <p className="mb-4 rounded-xl bg-muted px-4 py-2.5 text-[12.5px] text-ink-700 ring-1 ring-inset ring-line">
          Voided {clinicDateTime(rx.voided_at)}
          {rx.voided_reason ? `: ${rx.voided_reason}` : ""}. It must not be dispensed.
          {replacement.data && (
            <>
              {" "}
              Replaced by{" "}
              <Link className="font-semibold text-brand-700 underline underline-offset-2" to={`/prescriptions?id=${replacement.data.id}`}>
                {replacement.data.rx_no ?? "a new draft"}
              </Link>
              .
            </>
          )}
        </p>
      )}

      {editable ? (
        <Editor
          key={editorKey}
          rx={rx}
          reload={reload}
          onReset={async () => {
            await reload();
            setEditorKey((k) => k + 1);
          }}
        />
      ) : (
        <Card className="overflow-x-auto p-6 sm:p-8">
          {rx.status === "draft" && <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900 ring-1 ring-inset ring-amber-200">Draft by another dermatologist (read-only).</p>}
          <RxDocument rx={rx} clinic={clinic.data} doctor={doctor} />
        </Card>
      )}

      <Modal
        open={preview}
        onClose={() => setPreview(false)}
        size="xl"
        title={`Print ${rx.rx_no ?? "prescription"}`}
        description={rx.status === "void" ? "This prescription is void; the printout is marked VOID." : "Preview on the clinic letterhead. Use your browser's print dialog to print or save as PDF."}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPreview(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              icon={Printer}
              onClick={() => {
                // owner/admin can't call log_access on prescriptions: their audited read path logs the print
                if (role === "owner" || role === "admin") void openPrescription(rx.id, "print").catch(() => undefined);
                else logPrescriptionAccess(rx.id, "print");
                window.print();
              }}
            >
              Print
            </Button>
          </>
        }
      >
        <div className="rounded-xl p-4 ring-1 ring-line sm:p-6">
          <RxDocument rx={rx} clinic={clinic.data} doctor={doctor} />
        </div>
      </Modal>
      {preview && <RxPrintPortal rx={rx} clinic={clinic.data} doctor={doctor} />}

      <VoidDialog
        open={voidOpen}
        onClose={() => setVoidOpen(false)}
        rx={rx}
        onDone={(newId) => {
          setVoidOpen(false);
          if (newId) navigate(`/prescriptions?id=${newId}`, { replace: true });
          else void reload();
        }}
      />
      <ManualSendDialog result={manual} onClose={() => setManual(null)} />
    </div>
  );
}

/* ------------------------------------------------------------------ editor */

interface EditorValue {
  header: HeaderDraft;
  items: ItemDraft[];
}

function Editor({ rx, reload, onReset }: { rx: Rx; reload: () => Promise<unknown>; onReset: () => Promise<void> }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [header, setHeader] = useState<HeaderDraft>({
    diagnosis: rx.diagnosis ?? "",
    general_instructions: rx.general_instructions ?? "",
    follow_up_advice: rx.follow_up_advice ?? "",
    follow_up_date: rx.follow_up_date ?? "",
  });
  const [items, setItems] = useState<ItemDraft[]>(() => (rx.items.length ? rx.items.map(itemToDraft) : [blankItem()]));
  const stamp = useRef(rx.updated_at);
  const snapshot = useRef(snapshotOf(rx.items));
  const savedHeader = useRef(JSON.stringify(header));
  const forceNext = useRef(false);
  const [favOpen, setFavOpen] = useState(false);
  const [confirmFinal, setConfirmFinal] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const finalise = useFinalisePrescription();
  const discard = useDeleteDraftPrescription();
  const addFav = useAddFavourite();

  const save = useCallback(
    async (v: EditorValue) => {
      const h = JSON.stringify(v.header);
      if (h !== savedHeader.current || forceNext.current) {
        const next = await savePrescriptionHeader(rx.id, v.header, stamp.current, forceNext.current);
        forceNext.current = false;
        if (!next) return "conflict" as const;
        stamp.current = next;
        savedHeader.current = h;
      }
      await savePrescriptionItems(rx.id, v.items, snapshot.current);
      return "ok" as const;
    },
    [rx.id],
  );
  const autosave = useAutosave(save);
  const latest = useRef<EditorValue>({ header, items });

  const commit = (next: EditorValue) => {
    latest.current = next;
    autosave.queue(next);
  };
  const setH = (k: keyof HeaderDraft, v: string) => {
    const h = { ...latest.current.header, [k]: v };
    setHeader(h);
    commit({ header: h, items: latest.current.items });
  };
  const setI = (next: ItemDraft[]) => {
    setItems(next);
    commit({ header: latest.current.header, items: next });
  };
  const updateItem = (id: string, patch: Partial<ItemDraft>) => setI(latest.current.items.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const move = (idx: number, dir: -1 | 1) => {
    const arr = [...latest.current.items];
    const j = idx + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[idx], arr[j]] = [arr[j], arr[idx]];
    setI(arr);
  };

  const named = items.filter((i) => i.medication_name.trim());
  const doFinalise = async () => {
    if (!named.length) {
      toast({ tone: "error", title: "Add at least one medicine before finalising" });
      return;
    }
    try {
      await autosave.flush();
      await finalise.mutateAsync(rx.id);
      toast({ title: "Prescription finalised", description: "An Rx number was assigned. You can print it or send it to the patient." });
      await reload();
    } catch (e) {
      toast({ tone: "error", title: "Couldn't finalise", description: errorMessage(e) });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SaveIndicator state={autosave.state} savedAt={autosave.savedAt} error={autosave.error} onRetry={autosave.retry} />
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" icon={Trash2} className="hover:bg-rose-50 hover:text-rose-600" onClick={() => setConfirmDiscard(true)}>
            Discard draft
          </Button>
          <Button variant="primary" size="sm" icon={Lock} loading={finalise.isPending} onClick={() => setConfirmFinal(true)}>
            Finalise
          </Button>
        </div>
      </div>

      {autosave.state === "conflict" && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 px-4 py-3 text-[12.5px] text-amber-900 ring-1 ring-inset ring-amber-200">
          <AlertTriangle size={15} />
          <span className="min-w-0 flex-1">This prescription was changed in another window. Autosave is paused.</span>
          <Button
            size="xs"
            variant="secondary"
            onClick={() => {
              autosave.resolve(false);
              void onReset();
            }}
          >
            Load latest
          </Button>
          <Button
            size="xs"
            variant="primary"
            onClick={() => {
              forceNext.current = true;
              autosave.resolve(true);
            }}
          >
            Keep my version
          </Button>
        </div>
      )}

      <Card className="p-5">
        <Field label="Diagnosis" hint="Prefilled from the consultation; edit if needed.">
          {(id) => <Textarea id={id} rows={2} maxLength={2000} value={header.diagnosis} onChange={(e) => setH("diagnosis", e.target.value)} />}
        </Field>
      </Card>

      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-ink-900">Medicines</h3>
          <div className="flex gap-2">
            <Button size="xs" variant="secondary" icon={Star} onClick={() => setFavOpen(true)}>
              Add from favourites
            </Button>
            <Button size="xs" variant="subtle" icon={Plus} onClick={() => setI([...latest.current.items, blankItem()])}>
              Add medicine
            </Button>
          </div>
        </div>
        {!items.length && <p className="rounded-xl bg-muted/60 px-4 py-3 text-[12.5px] text-ink-500">No medicines yet. Add one, or pick from your favourites.</p>}
        <ol className="space-y-3">
          {items.map((it, idx) => (
            <li key={it.id} className="rounded-xl p-3.5 ring-1 ring-inset ring-line">
              <div className="flex items-start gap-2">
                <span className="mt-2 w-5 shrink-0 text-[12px] font-semibold text-ink-400 tabular">{idx + 1}.</span>
                <div className="grid min-w-0 flex-1 gap-2.5 sm:grid-cols-6">
                  <div className="sm:col-span-4">
                    <Input
                      aria-label="Medicine name"
                      placeholder="Medicine name (required)"
                      maxLength={200}
                      value={it.medication_name}
                      invalid={!it.medication_name.trim() && items.length > 1}
                      onChange={(e) => updateItem(it.id, { medication_name: e.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input aria-label="Strength" placeholder="Strength, e.g. 0.05%" maxLength={100} value={it.strength} onChange={(e) => updateItem(it.id, { strength: e.target.value })} />
                  </div>
                  <div className="sm:col-span-2">
                    <Input aria-label="Dosage" placeholder="Dose, e.g. pea-sized" maxLength={200} value={it.dosage} onChange={(e) => updateItem(it.id, { dosage: e.target.value })} />
                  </div>
                  <div className="sm:col-span-2">
                    <Input aria-label="Frequency" placeholder="Frequency, e.g. at night" maxLength={200} value={it.frequency} onChange={(e) => updateItem(it.id, { frequency: e.target.value })} />
                  </div>
                  <div>
                    <Input aria-label="Duration" placeholder="Duration" maxLength={100} value={it.duration} onChange={(e) => updateItem(it.id, { duration: e.target.value })} />
                  </div>
                  <div>
                    <Select aria-label="Route" value={it.route} onChange={(e) => updateItem(it.id, { route: e.target.value as ItemDraft["route"] })}>
                      {ROUTES.map((r) => (
                        <option key={r} value={r}>
                          {ROUTE_LABEL[r]}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="sm:col-span-6">
                    <Input aria-label="Instructions" placeholder="Instructions, e.g. apply on dry skin, avoid eyes" maxLength={1000} value={it.instructions} onChange={(e) => updateItem(it.id, { instructions: e.target.value })} />
                  </div>
                </div>
                <div className="flex shrink-0 flex-col gap-0.5">
                  <Button size="icon-sm" variant="ghost" icon={ArrowUp} aria-label="Move up" disabled={idx === 0} onClick={() => move(idx, -1)} />
                  <Button size="icon-sm" variant="ghost" icon={ArrowDown} aria-label="Move down" disabled={idx === items.length - 1} onClick={() => move(idx, 1)} />
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    icon={Star}
                    aria-label="Save as favourite"
                    title="Save as favourite"
                    disabled={!it.medication_name.trim() || addFav.isPending}
                    onClick={() =>
                      addFav.mutate(it, {
                        onSuccess: () => toast({ title: "Saved to favourites", description: it.medication_name }),
                        onError: (e) => toast({ tone: "error", title: "Couldn't save favourite", description: errorMessage(e) }),
                      })
                    }
                  />
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    icon={X}
                    aria-label="Remove medicine"
                    className="hover:bg-rose-50 hover:text-rose-600"
                    onClick={() => setI(latest.current.items.filter((x) => x.id !== it.id))}
                  />
                </div>
              </div>
            </li>
          ))}
        </ol>
      </Card>

      <Card className="space-y-4 p-5">
        <Field label="General instructions" optional>
          {(id) => <Textarea id={id} rows={3} maxLength={5000} value={header.general_instructions} onChange={(e) => setH("general_instructions", e.target.value)} placeholder="e.g. Use sunscreen SPF 50 daily" />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
          <Field label="Follow-up advice" optional>
            {(id) => <Textarea id={id} rows={2} maxLength={2000} value={header.follow_up_advice} onChange={(e) => setH("follow_up_advice", e.target.value)} />}
          </Field>
          <Field label="Follow-up date" optional>
            {(id) => <Input id={id} type="date" min={clinicToday()} value={header.follow_up_date} onChange={(e) => setH("follow_up_date", e.target.value)} />}
          </Field>
        </div>
      </Card>

      <FavouritesModal
        open={favOpen}
        onClose={() => setFavOpen(false)}
        onPick={(f) => {
          const cur = latest.current.items;
          const base = cur.length === 1 && !cur[0].medication_name.trim() ? [] : cur;
          setI([...base, itemToDraft({ ...f, id: undefined })]);
          toast({ title: "Added", description: f.medication_name });
        }}
      />
      <ConfirmDialog
        open={confirmFinal}
        onClose={() => setConfirmFinal(false)}
        title="Finalise this prescription?"
        description={`${named.length} medicine${named.length === 1 ? "" : "s"} will be locked and an Rx number assigned. A finalised prescription can't be edited; to correct it you'll void it and issue a new version.`}
        confirmLabel="Finalise & lock"
        onConfirm={() => void doFinalise()}
      />
      <ConfirmDialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        danger
        title="Discard this draft prescription?"
        description="The draft and its medicines will be deleted. This can't be undone."
        confirmLabel="Discard draft"
        onConfirm={() =>
          discard.mutate(rx.id, {
            onSuccess: () => {
              toast({ title: "Draft discarded" });
              navigate(rx.consultation ? `/consultations?id=${rx.consultation.id}` : "/prescriptions", { replace: true });
            },
            onError: (e) => toast({ tone: "error", title: "Couldn't discard the draft", description: errorMessage(e) }),
          })
        }
      />
    </div>
  );
}

/* -------------------------------------------------------------- favourites */

function FavouritesModal({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (f: ItemDraft & { medication_name: string }) => void }) {
  const q = useFavourites(open);
  const del = useDeleteFavourite();
  const toast = useToast();
  const [term, setTerm] = useState("");
  const list = useMemo(() => (q.data ?? []).filter((f) => f.medication_name.toLowerCase().includes(term.trim().toLowerCase())), [q.data, term]);
  return (
    <Modal open={open} onClose={onClose} size="md" title="My favourite medicines" description="Pick a saved medicine to add it to this prescription. Save new favourites with the star on any line." footer={<Button onClick={onClose}>Done</Button>}>
      <Input icon={Search} placeholder="Search favourites" value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Search favourites" />
      <div className="mt-3">
        {q.isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : q.isError ? (
          <p className="text-[12.5px] text-rose-600">{errorMessage(q.error)}</p>
        ) : !list.length ? (
          <p className="rounded-xl bg-muted/60 px-4 py-3 text-[12.5px] text-ink-500">{q.data?.length ? "No favourites match." : "No favourites yet. Use the star on a medicine line to save it here."}</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl ring-1 ring-line">
            {list.map((f) => (
              <li key={f.id} className="flex items-center gap-2 bg-white px-3 py-2.5">
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onPick(itemToDraft(f))}>
                  <p className="truncate text-[13px] font-medium text-ink-900">
                    {f.medication_name} {f.strength && <span className="font-normal text-ink-500">{f.strength}</span>}
                  </p>
                  <p className="truncate text-[12px] text-ink-500">{[f.dosage, f.frequency, f.duration, ROUTE_LABEL[f.route], f.instructions].filter(Boolean).join(" · ")}</p>
                </button>
                <Button size="xs" variant="subtle" icon={Plus} onClick={() => onPick(itemToDraft(f))}>
                  Add
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  icon={Trash2}
                  aria-label={`Remove ${f.medication_name} from favourites`}
                  className="hover:bg-rose-50 hover:text-rose-600"
                  onClick={() => del.mutate(f.id, { onError: (e) => toast({ tone: "error", title: errorMessage(e) }) })}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------- void */

function VoidDialog({ open, onClose, rx, onDone }: { open: boolean; onClose: () => void; rx: Rx; onDone: (newId: string | null) => void }) {
  const [reason, setReason] = useState("");
  const [reissue, setReissue] = useState(true);
  const voidRx = useVoidPrescription();
  const toast = useToast();
  useEffect(() => {
    if (open) {
      setReason("");
      setReissue(true);
    }
  }, [open]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title={`Void ${rx.rx_no}?`}
      description="A voided prescription stays on record, marked void, and must not be dispensed. This can't be undone."
      icon={
        <span className="grid h-9 w-9 place-items-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-rose-100">
          <Ban size={16} />
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={voidRx.isPending}
            disabled={reason.trim().length < 3}
            onClick={() =>
              voidRx.mutate(
                { id: rx.id, reason, reissue },
                {
                  onSuccess: (newId) => {
                    toast({ title: `${rx.rx_no} voided`, description: newId ? "A new draft with the same medicines is open for editing." : undefined });
                    onDone(newId);
                  },
                  onError: (e) => toast({ tone: "error", title: "Couldn't void the prescription", description: errorMessage(e) }),
                },
              )
            }
          >
            {reissue ? "Void & create new version" : "Void prescription"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Reason" required hint="Recorded in the prescription and the audit log.">
          {(id) => <Textarea id={id} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Dose correction for tretinoin" />}
        </Field>
        <Checkbox checked={reissue} onChange={setReissue} label="Create a corrected draft (copies the medicines and links it to this one)" />
      </div>
    </Modal>
  );
}

