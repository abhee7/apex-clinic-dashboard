import { useState } from "react";
import { ArrowRight, CheckCircle2, ExternalLink, GitMerge, Users } from "lucide-react";
import { Badge, Button, EmptyState, Modal, Skeleton, useToast } from "@/components/ui";
import { errorMessage } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { useDuplicateGroups, useMergePatients, type DuplicateGroup } from "@/data/api/patients";
import { ageGender, clinicDate, formatE164 } from "./format";

type Person = DuplicateGroup["patients"][number];

/**
 * Admin duplicate review: active patients sharing a mobile number. Families often share a number,
 * so nothing is merged automatically; the admin picks which record to keep and confirms.
 */
export function DuplicateReviewModal({ open, onClose, onOpenPatient }: { open: boolean; onClose: () => void; onOpenPatient: (id: string) => void }) {
  const groups = useDuplicateGroups(open);
  const merge = useMergePatients();
  const toast = useToast();
  const [pair, setPair] = useState<{ keep: Person; drop: Person } | null>(null);

  const confirmMerge = () => {
    if (!pair) return;
    const { keep, drop } = pair;
    merge.mutate(
      { keepId: keep.id, mergeId: drop.id },
      {
        onSuccess: () => {
          toast({ title: "Patients merged", description: `${drop.patient_no} merged into ${keep.patient_no}` });
          setPair(null);
        },
        onError: (e) => toast({ tone: "error", title: "Merge failed", description: errorMessage(e) }),
      },
    );
  };

  return (
    <>
      <Modal
        open={open && !pair}
        onClose={onClose}
        size="lg"
        title="Duplicate review"
        description="Active patients registered with the same mobile number. Families often share a number, so only merge records that are truly the same person."
        icon={
          <span className="grid h-9 w-9 place-items-center rounded-full bg-violet-50 text-violet-700 ring-1 ring-violet-100">
            <Users size={16} />
          </span>
        }
        footer={<Button onClick={onClose}>Done</Button>}
      >
        {groups.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-28 w-full rounded-2xl" />
            <Skeleton className="h-28 w-full rounded-2xl" />
          </div>
        ) : groups.isError ? (
          <EmptyState compact icon={Users} title="Couldn't load duplicates" description={errorMessage(groups.error)} />
        ) : !groups.data?.length ? (
          <EmptyState compact icon={CheckCircle2} title="No possible duplicates" description="No two active patients share a mobile number." />
        ) : (
          <div className="space-y-4">
            {groups.data.map((g) => (
              <section key={g.phone_e164} className="rounded-2xl ring-1 ring-line">
                <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
                  <p className="text-[12.5px] font-semibold text-ink-800 tabular">{formatE164(g.phone_e164)}</p>
                  <Badge tone="violet" size="sm">
                    {g.patients.length} records
                  </Badge>
                </header>
                <ul className="divide-y divide-line">
                  {g.patients.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 text-[13px] font-medium text-ink-900">
                          {p.full_name}
                          <span className="font-mono text-[11.5px] text-ink-500">{p.patient_no}</span>
                        </p>
                        <p className="text-[11.5px] text-ink-500">
                          {ageGender(p)} · {p.email ?? "no email"} · {p.address_city ?? "no city"} · registered {clinicDate(p.created_at)}
                        </p>
                      </div>
                      <Button size="xs" variant="ghost" icon={ExternalLink} onClick={() => onOpenPatient(p.id)}>
                        Open
                      </Button>
                      {g.patients
                        .filter((o) => o.id !== p.id)
                        .map((o) => (
                          <Button key={o.id} size="xs" variant="subtle" icon={GitMerge} onClick={() => setPair({ keep: p, drop: o })}>
                            Keep this, merge {o.patient_no}
                          </Button>
                        ))}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </Modal>

      <Modal
        open={!!pair}
        onClose={() => !merge.isPending && setPair(null)}
        size="md"
        title="Merge these patient records?"
        description="This can't be undone from the app."
        icon={
          <span className="grid h-9 w-9 place-items-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-rose-100">
            <GitMerge size={16} />
          </span>
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setPair(null)} disabled={merge.isPending} data-autofocus>
              Cancel
            </Button>
            <Button variant="danger" icon={GitMerge} loading={merge.isPending} onClick={confirmMerge}>
              Merge records
            </Button>
          </>
        }
      >
        {pair && (
          <div className="space-y-4 text-[13px] text-ink-700">
            <div className="grid items-center gap-3 sm:grid-cols-[1fr_auto_1fr]">
              <PersonCard p={pair.drop} label="Will be merged" tone="rose" />
              <ArrowRight size={16} className="mx-auto hidden text-ink-400 sm:block" />
              <PersonCard p={pair.keep} label="Will be kept" tone="sage" />
            </div>
            <ul className="list-disc space-y-1 pl-5 text-[12.5px] text-ink-600">
              <li>
                All appointments, consultations, prescriptions, invoices, packages, documents and messages of <b>{pair.drop.patient_no}</b> move to{" "}
                <b>{pair.keep.patient_no}</b>.
              </li>
              <li>Details missing on the kept record (email, date of birth, gender, city) are copied over.</li>
              <li>
                {pair.drop.patient_no} is marked “merged” and kept for history; it is never deleted. The merge is recorded in the audit log.
              </li>
            </ul>
          </div>
        )}
      </Modal>
    </>
  );
}

function PersonCard({ p, label, tone }: { p: Person; label: string; tone: "rose" | "sage" }) {
  return (
    <div className={cn("rounded-xl px-3.5 py-3 ring-1 ring-inset", tone === "rose" ? "bg-rose-50/60 ring-rose-200" : "bg-sage-50 ring-sage-200")}>
      <p className={cn("text-[11px] font-semibold uppercase tracking-[0.08em]", tone === "rose" ? "text-rose-600" : "text-sage-700")}>{label}</p>
      <p className="mt-1 text-[13.5px] font-semibold text-ink-900">{p.full_name}</p>
      <p className="text-[12px] text-ink-500">
        <span className="font-mono">{p.patient_no}</span> · {ageGender(p)}
      </p>
      <p className="text-[11.5px] text-ink-400">Registered {clinicDate(p.created_at)}</p>
    </div>
  );
}
