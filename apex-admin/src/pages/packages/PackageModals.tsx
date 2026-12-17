import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Ban, CalendarClock, CalendarPlus, ClipboardCheck, FileText, Package, Trash2, UserRound } from "lucide-react";
import { Badge, Button, DetailList, EmptyState, Field, Input, Modal, Select, SlideOver, Skeleton, Switch, Textarea, useToast } from "@/components/ui";
import { usePatientBrief, useServicesCatalogue, type PatientBrief } from "@/data/api/billing";
import {
  useDeleteSession,
  usePackageCatalogue,
  usePatientDraftInvoices,
  usePatientPackage,
  useRecordSession,
  useSavePackage,
  useSellPackage,
  useSessionAppointments,
  useUpdatePatientPackage,
  type PackageRow,
  type PatientPackageFull,
} from "@/data/api/packages";
import { useAuth } from "@/auth";
import { can } from "@/lib/permissions";
import { formatDate, formatNumber } from "@/lib/utils";
import { PatientPicker } from "@/features/billing/PatientPicker";
import { GST_RATES, PACKAGE_STATUS_LABEL, PACKAGE_STATUS_TONE, addDays, daysBetweenISO, dbError, formatDateTime, istToday, money, round2 } from "@/features/billing/format";

/* ------------------------------------------------------------------ sell */

export function SellPackageModal({ open, patientId, onClose }: { open: boolean; patientId: string | null; onClose: () => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const pre = usePatientBrief(open ? patientId : null);
  const catalogue = usePackageCatalogue();
  const sell = useSellPackage();
  const [patient, setPatient] = useState<PatientBrief | null>(null);
  const [packageId, setPackageId] = useState("");
  const [invoiceId, setInvoiceId] = useState("");
  const [touched, setTouched] = useState(false);
  const drafts = usePatientDraftInvoices(open ? patient?.id : null);

  useEffect(() => {
    if (!open) return;
    setPackageId("");
    setInvoiceId("");
    setTouched(false);
    setPatient(null);
  }, [open]);
  useEffect(() => {
    if (open && pre.data) setPatient(pre.data);
  }, [open, pre.data]);

  const pkg = catalogue.data?.find((p) => p.id === packageId) ?? null;
  const gross = pkg ? round2(Number(pkg.price) + round2((Number(pkg.price) * Number(pkg.gst_rate)) / 100)) : 0;

  const submit = () => {
    setTouched(true);
    if (!patient || !pkg) return;
    sell.mutate(
      { patientId: patient.id, packageId: pkg.id, invoiceId: invoiceId || null },
      {
        onSuccess: (r) => {
          toast({ title: `${pkg.name} assigned to ${patient.full_name}`, description: "Issue the invoice and record the payment to complete the sale." });
          onClose();
          navigate(`/billing?id=${r.invoice_id}`);
        },
        onError: (e) => toast({ tone: "error", title: dbError(e) }),
      },
    );
  };

  return (
    <Modal
      open={open}
      onClose={() => !sell.isPending && onClose()}
      title="Sell a package"
      description="The package is assigned to the patient with its sessions, and a package line is added to a draft invoice."
      icon={
        <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-100">
          <Package size={16} />
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={sell.isPending}>
            Cancel
          </Button>
          <Button variant="primary" icon={FileText} loading={sell.isPending} onClick={submit}>
            Sell and open invoice
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Patient" required error={touched && !patient ? "Choose the patient" : undefined}>
          {pre.isLoading && patientId ? <Skeleton className="h-12 w-full" /> : <PatientPicker value={patient} onChange={setPatient} invalid={touched && !patient} />}
        </Field>
        <Field label="Package" required error={touched && !pkg ? "Choose a package" : undefined}>
          {(id) => (
            <Select id={id} value={packageId} onChange={(e) => setPackageId(e.target.value)}>
              <option value="">{catalogue.isLoading ? "Loading…" : catalogue.data?.length ? "Choose a package…" : "No active packages: an admin can add them in Catalogue"}</option>
              {(catalogue.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.sessions_count} sessions · {money(p.price)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {pkg && (
          <dl className="grid grid-cols-2 gap-3 rounded-xl bg-canvas p-3.5 text-[12.5px] ring-1 ring-line sm:grid-cols-4">
            <Mini label="Sessions" value={formatNumber(pkg.sessions_count)} />
            <Mini label="Valid until" value={pkg.validity_days ? formatDate(addDays(istToday(), pkg.validity_days)) : "No expiry"} />
            <Mini label="Price" value={money(pkg.price)} />
            <Mini label={`With GST ${Number(pkg.gst_rate)}%`} value={money(gross)} />
          </dl>
        )}
        {(drafts.data?.length ?? 0) > 0 && (
          <Field label="Add to invoice" hint="Add the package to one of this patient's draft invoices, or start a new one.">
            {(id) => (
              <Select id={id} value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)}>
                <option value="">New draft invoice</option>
                {drafts.data!.map((d) => (
                  <option key={d.id} value={d.id}>
                    Draft from {formatDateTime(d.created_at)} · {money(d.total)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
      </div>
    </Modal>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] text-ink-400">{label}</dt>
      <dd className="mt-0.5 font-medium text-ink-900 tabular">{value}</dd>
    </div>
  );
}

/* ------------------------------------------------------------- catalogue */

export function PackageFormModal({ open, pkg, onClose }: { open: boolean; pkg: PackageRow | null; onClose: () => void }) {
  const toast = useToast();
  const save = useSavePackage();
  const services = useServicesCatalogue();
  const [v, setV] = useState({ name: "", service_id: "", sessions_count: "6", price: "", validity_days: "", gst_rate: "18", description: "", is_active: true });
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!open) return;
    setTouched(false);
    setV(
      pkg
        ? {
            name: pkg.name,
            service_id: pkg.service_id ?? "",
            sessions_count: String(pkg.sessions_count),
            price: String(pkg.price),
            validity_days: pkg.validity_days ? String(pkg.validity_days) : "",
            gst_rate: String(pkg.gst_rate),
            description: pkg.description ?? "",
            is_active: pkg.is_active,
          }
        : { name: "", service_id: "", sessions_count: "6", price: "", validity_days: "", gst_rate: "18", description: "", is_active: true },
    );
  }, [open, pkg]);

  const sessions = Number(v.sessions_count);
  const price = Number(v.price);
  const validity = v.validity_days ? Number(v.validity_days) : null;
  const errs = {
    name: !v.name.trim() ? "Name is required" : undefined,
    sessions: !Number.isInteger(sessions) || sessions < 1 || sessions > 100 ? "1 to 100 sessions" : undefined,
    price: v.price === "" || !(price >= 0) ? "Enter the package price" : undefined,
    validity: validity !== null && (!Number.isInteger(validity) || validity < 1 || validity > 3650) ? "1 to 3650 days, or leave empty" : undefined,
  };
  const submit = () => {
    setTouched(true);
    if (Object.values(errs).some(Boolean)) return;
    save.mutate(
      {
        id: pkg?.id ?? null,
        values: {
          name: v.name.trim(),
          service_id: v.service_id || null,
          sessions_count: sessions,
          price: round2(price),
          validity_days: validity,
          gst_rate: Number(v.gst_rate),
          description: v.description.trim() || null,
          is_active: v.is_active,
        },
      },
      {
        onSuccess: () => {
          toast({ title: pkg ? "Package updated" : "Package added", description: v.name.trim() });
          onClose();
        },
        onError: (e) => toast({ tone: "error", title: dbError(e) }),
      },
    );
  };
  const set = (k: keyof typeof v, val: string | boolean) => setV((s) => ({ ...s, [k]: val }));
  return (
    <Modal
      open={open}
      onClose={() => !save.isPending && onClose()}
      title={pkg ? "Edit package" : "New package"}
      description="Changes apply to future sales; packages already sold keep their sessions and expiry."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            {pkg ? "Save changes" : "Add package"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required error={touched ? errs.name : undefined} className="sm:col-span-2">
          {(id) => <Input id={id} maxLength={120} value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Laser Hair Reduction, 6 sessions" />}
        </Field>
        <Field label="Service" optional>
          {(id) => (
            <Select id={id} value={v.service_id} onChange={(e) => set("service_id", e.target.value)}>
              <option value="">Not linked</option>
              {(services.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Sessions" required error={touched ? errs.sessions : undefined}>
          {(id) => <Input id={id} type="number" min={1} max={100} step={1} value={v.sessions_count} onChange={(e) => set("sessions_count", e.target.value)} />}
        </Field>
        <Field label="Price (₹, before GST)" required error={touched ? errs.price : undefined}>
          {(id) => <Input id={id} type="number" min={0} step="0.01" value={v.price} onChange={(e) => set("price", e.target.value)} />}
        </Field>
        <Field label="GST rate">
          {(id) => (
            <Select id={id} value={v.gst_rate} onChange={(e) => set("gst_rate", e.target.value)}>
              {GST_RATES.map((r) => (
                <option key={r} value={r}>
                  {r}%
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Valid for (days)" optional error={touched ? errs.validity : undefined} hint="Leave empty for no expiry.">
          {(id) => <Input id={id} type="number" min={1} max={3650} step={1} value={v.validity_days} onChange={(e) => set("validity_days", e.target.value)} />}
        </Field>
        <div className="flex items-end pb-1">
          <Switch checked={v.is_active} onChange={(b) => set("is_active", b)} label="Available for sale" />
        </div>
        <Field label="Description" optional className="sm:col-span-2">
          {(id) => <Textarea id={id} rows={2} maxLength={1000} value={v.description} onChange={(e) => set("description", e.target.value)} />}
        </Field>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------------- detail */

export function SessionsProgress({ used, total, className }: { used: number; total: number; className?: string }) {
  const pct = total ? Math.min(100, (used / total) * 100) : 0;
  return (
    <div className={className}>
      <div className="flex items-baseline justify-between text-[12px]">
        <span className="font-medium text-ink-800 tabular">
          {used} / {total} used
        </span>
        <span className="text-ink-400 tabular">{Math.max(0, total - used)} left</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={used} aria-valuemin={0} aria-valuemax={total}>
        <div className="h-full rounded-full bg-brand-500 transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function PatientPackageDetail({ id, onClose }: { id: string | null; onClose: () => void }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { role } = useAuth();
  const isAdmin = can(role, "package.manageCatalogue");
  const canSell = can(role, "package.sell");
  const q = usePatientPackage(id);
  const pp = q.data ?? null;
  const delSession = useDeleteSession();
  const [recording, setRecording] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const today = istToday();
  const daysLeft = pp?.expires_on ? daysBetweenISO(today, pp.expires_on) : null;

  return (
    <>
      <SlideOver
        open={!!id}
        onClose={onClose}
        width={600}
        label="Package"
        header={
          pp ? (
            <div className="min-w-0">
              <p className="text-[11.5px] font-medium text-ink-400">Treatment package</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <h2 className="truncate text-[16px] font-semibold text-ink-900">{pp.package?.name}</h2>
                <Badge tone={PACKAGE_STATUS_TONE[pp.status]} dot>
                  {PACKAGE_STATUS_LABEL[pp.status]}
                </Badge>
              </div>
              <p className="mt-0.5 truncate text-[12.5px] text-ink-500">{pp.patient?.full_name}</p>
            </div>
          ) : (
            <Skeleton className="h-10 w-48" />
          )
        }
        footer={
          pp && (
            <>
              {isAdmin && pp.status !== "cancelled" && (
                <Button variant="ghost" icon={Ban} className="text-rose-600 hover:bg-rose-50" onClick={() => setCancelling(true)}>
                  Cancel package
                </Button>
              )}
              <div className="ml-auto flex flex-wrap gap-2">
                {isAdmin && pp.status !== "cancelled" && (
                  <Button variant="secondary" icon={CalendarPlus} onClick={() => setAdjusting(true)}>
                    Extend / adjust
                  </Button>
                )}
                {canSell && pp.status === "active" && (
                  <Button variant="primary" icon={ClipboardCheck} onClick={() => setRecording(true)}>
                    Record session
                  </Button>
                )}
              </div>
            </>
          )
        }
      >
        {q.isLoading ? (
          <div className="space-y-3 p-6">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : !pp ? (
          <EmptyState icon={Package} title="Package not found" description="It may have been removed, or you may not have access." />
        ) : (
          <div className="space-y-6 px-6 py-5">
            <SessionsProgress used={pp.sessions_used} total={pp.sessions_total} />
            <DetailList
              items={[
                { label: "Patient", value: pp.patient ? `${pp.patient.full_name} · ${pp.patient.patient_no}` : "—" },
                { label: "Purchased", value: formatDate(pp.purchased_on) },
                {
                  label: "Expires",
                  value: pp.expires_on ? (
                    <span>
                      {formatDate(pp.expires_on)}
                      {pp.status === "active" && daysLeft !== null && (
                        <span className={daysLeft < 0 ? "text-rose-600" : daysLeft <= 30 ? "text-amber-700" : "text-ink-400"}>
                          {" "}
                          · {daysLeft < 0 ? "expired" : `${daysLeft} days left`}
                        </span>
                      )}
                    </span>
                  ) : (
                    "No expiry"
                  ),
                },
                { label: "Invoice", value: pp.invoice ? `${pp.invoice.invoice_no ?? "Draft"} · ${money(pp.invoice.total)}` : "—" },
              ]}
            />
            {pp.notes && <p className="whitespace-pre-line rounded-xl bg-canvas px-3.5 py-2.5 text-[12.5px] text-ink-600 ring-1 ring-line">{pp.notes}</p>}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" icon={UserRound} onClick={() => navigate(`/patients?id=${pp.patient_id}&tab=packages`)}>
                Patient profile
              </Button>
              {pp.invoice && (
                <Button size="sm" variant="ghost" icon={FileText} onClick={() => navigate(`/billing?id=${pp.invoice!.id}`)}>
                  Open invoice
                </Button>
              )}
              {canSell && pp.status === "active" && (
                <Button size="sm" variant="ghost" icon={CalendarClock} onClick={() => navigate(`/appointments?new=1&patientId=${pp.patient_id}`)}>
                  Book next session
                </Button>
              )}
            </div>

            <section>
              <h3 className="mb-2 text-[13.5px] font-semibold text-ink-900">Session history</h3>
              <p className="mb-3 text-[12px] text-ink-500">Sessions are recorded automatically when an appointment linked to this package is completed.</p>
              {pp.sessions.length === 0 ? (
                <p className="rounded-xl bg-canvas px-4 py-3 text-[12.5px] text-ink-500 ring-1 ring-line">No sessions used yet.</p>
              ) : (
                <ol className="divide-y divide-line overflow-hidden rounded-xl ring-1 ring-line">
                  {pp.sessions.map((s, i) => (
                    <li key={s.id} className="flex items-center gap-3 bg-white px-4 py-3">
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-50 text-[11.5px] font-semibold text-brand-700 tabular">{pp.sessions.length - i}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-medium text-ink-900">{formatDate(s.used_on)}</p>
                        <p className="truncate text-[12px] text-ink-500">
                          {s.appointment ? (
                            <button type="button" className="font-mono underline-offset-2 hover:underline" onClick={() => navigate(`/appointments?id=${s.appointment!.id}`)}>
                              {s.appointment.appt_no}
                            </button>
                          ) : (
                            "Recorded manually"
                          )}
                          {s.notes ? ` · ${s.notes}` : ""}
                        </p>
                      </div>
                      {isAdmin && (
                        <Button size="icon-sm" variant="ghost" icon={Trash2} aria-label="Remove session" title="Remove session (correction)" onClick={() => setRemoving(s.id)} />
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        )}
      </SlideOver>

      {pp && <RecordSessionModal open={recording} pp={pp} onClose={() => setRecording(false)} />}
      {pp && <AdjustPackageModal open={adjusting} pp={pp} onClose={() => setAdjusting(false)} />}
      {pp && <CancelPackageModal open={cancelling} pp={pp} onClose={() => setCancelling(false)} />}
      <Modal
        open={!!removing}
        onClose={() => !delSession.isPending && setRemoving(null)}
        size="sm"
        title="Remove this session?"
        description="Use this only to correct a mistake. The session is returned to the package and the change is audited."
        footer={
          <>
            <Button variant="secondary" onClick={() => setRemoving(null)} data-autofocus>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={delSession.isPending}
              onClick={() =>
                removing &&
                delSession.mutate(removing, {
                  onSuccess: () => {
                    toast({ title: "Session removed" });
                    setRemoving(null);
                  },
                  onError: (e) => {
                    toast({ tone: "error", title: dbError(e) });
                    setRemoving(null);
                  },
                })
              }
            >
              Remove session
            </Button>
          </>
        }
      >
        {null}
      </Modal>
    </>
  );
}

function RecordSessionModal({ open, pp, onClose }: { open: boolean; pp: PatientPackageFull; onClose: () => void }) {
  const toast = useToast();
  const rec = useRecordSession();
  const appts = useSessionAppointments(open ? pp.patient_id : null);
  const [date, setDate] = useState(istToday());
  const [apptId, setApptId] = useState("");
  const [notes, setNotes] = useState("");
  useEffect(() => {
    if (open) {
      setDate(istToday());
      setApptId("");
      setNotes("");
    }
  }, [open]);
  const used = useMemo(() => new Set(pp.sessions.map((s) => s.appointment_id).filter(Boolean)), [pp.sessions]);
  const submit = () =>
    rec.mutate(
      { patient_package_id: pp.id, used_on: date, appointment_id: apptId || null, notes: notes.trim() || null },
      {
        onSuccess: () => {
          toast({ title: "Session recorded", description: `${pp.sessions_used + 1} of ${pp.sessions_total} used` });
          onClose();
        },
        onError: (e) => toast({ tone: "error", title: dbError(e) }),
      },
    );
  return (
    <Modal
      open={open}
      onClose={() => !rec.isPending && onClose()}
      size="sm"
      title="Record a session"
      description="For sessions given without a linked appointment. Linked appointments record their session automatically when completed."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={rec.isPending}>
            Cancel
          </Button>
          <Button variant="primary" loading={rec.isPending} disabled={!date} onClick={submit}>
            Record session
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Date" required>
          {(id) => <Input id={id} type="date" value={date} max={istToday()} min={pp.purchased_on} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <Field label="Appointment" optional>
          {(id) => (
            <Select id={id} value={apptId} onChange={(e) => setApptId(e.target.value)}>
              <option value="">No appointment</option>
              {(appts.data ?? [])
                .filter((a) => !used.has(a.id))
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.appt_no} · {formatDateTime(a.starts_at)}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        <Field label="Notes" optional>
          {(id) => <Textarea id={id} rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />}
        </Field>
      </div>
    </Modal>
  );
}

function AdjustPackageModal({ open, pp, onClose }: { open: boolean; pp: PatientPackageFull; onClose: () => void }) {
  const toast = useToast();
  const upd = useUpdatePatientPackage();
  const [expires, setExpires] = useState("");
  const [total, setTotal] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    if (open) {
      setExpires(pp.expires_on ?? "");
      setTotal(String(pp.sessions_total));
      setNote("");
    }
  }, [open, pp]);
  const t = Number(total);
  const totalErr = !Number.isInteger(t) || t < Math.max(1, pp.sessions_used) || t > 100 ? `Between ${Math.max(1, pp.sessions_used)} and 100` : undefined;
  const expErr = expires && expires < pp.purchased_on ? "Can't be before the purchase date" : undefined;
  const submit = () => {
    if (totalErr || expErr) return;
    const stamp = `${formatDate(istToday())}: ${note.trim() || "Adjusted"} (expiry ${expires ? formatDate(expires) : "none"}, ${t} sessions)`;
    upd.mutate(
      { id: pp.id, values: { expires_on: expires || null, sessions_total: t, notes: [pp.notes, stamp].filter(Boolean).join("\n").slice(-1000) } },
      {
        onSuccess: () => {
          toast({ title: "Package updated" });
          onClose();
        },
        onError: (e) => toast({ tone: "error", title: dbError(e) }),
      },
    );
  };
  return (
    <Modal
      open={open}
      onClose={() => !upd.isPending && onClose()}
      size="sm"
      title="Extend or adjust"
      description="Owner/admin only. An expired package becomes active again when its expiry is moved forward."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={upd.isPending}>
            Cancel
          </Button>
          <Button variant="primary" loading={upd.isPending} onClick={submit}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Expires on" optional error={expErr} hint="Leave empty for no expiry.">
          {(id) => (
            <div className="flex gap-2">
              <Input id={id} type="date" value={expires} min={pp.purchased_on} onChange={(e) => setExpires(e.target.value)} />
              <Button size="sm" variant="secondary" className="h-9" onClick={() => setExpires(addDays(expires && expires > istToday() ? expires : istToday(), 30))}>
                +30 days
              </Button>
            </div>
          )}
        </Field>
        <Field label="Total sessions" required error={totalErr} hint={`${pp.sessions_used} already used`}>
          {(id) => <Input id={id} type="number" min={Math.max(1, pp.sessions_used)} max={100} step={1} value={total} onChange={(e) => setTotal(e.target.value)} />}
        </Field>
        <Field label="Reason" optional>
          {(id) => <Input id={id} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Patient travelled; goodwill extension" />}
        </Field>
      </div>
    </Modal>
  );
}

function CancelPackageModal({ open, pp, onClose }: { open: boolean; pp: PatientPackageFull; onClose: () => void }) {
  const toast = useToast();
  const upd = useUpdatePatientPackage();
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (open) {
      setReason("");
      setTouched(false);
    }
  }, [open]);
  const submit = () => {
    setTouched(true);
    if (!reason.trim()) return;
    upd.mutate(
      { id: pp.id, values: { status: "cancelled", notes: [pp.notes, `${formatDate(istToday())}: Cancelled. ${reason.trim()}`].filter(Boolean).join("\n").slice(-1000) } },
      {
        onSuccess: () => {
          toast({ title: "Package cancelled", description: "Refund any money from the invoice if needed." });
          onClose();
        },
        onError: (e) => toast({ tone: "error", title: dbError(e) }),
      },
    );
  };
  return (
    <Modal
      open={open}
      onClose={() => !upd.isPending && onClose()}
      size="sm"
      title="Cancel this package?"
      description={`${pp.sessions_total - pp.sessions_used} unused sessions will no longer be available. The invoice is not changed; refund it separately if needed.`}
      icon={
        <span className="grid h-9 w-9 place-items-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-rose-100">
          <Ban size={16} />
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={upd.isPending} data-autofocus>
            Keep package
          </Button>
          <Button variant="danger" loading={upd.isPending} onClick={submit}>
            Cancel package
          </Button>
        </>
      }
    >
      <Field label="Reason" required error={touched && !reason.trim() ? "A reason is required" : undefined}>
        {(id) => <Textarea id={id} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
    </Modal>
  );
}
