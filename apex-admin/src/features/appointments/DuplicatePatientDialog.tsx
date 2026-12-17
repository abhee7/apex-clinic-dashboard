import { useEffect, useState, type ReactNode } from "react";
import { UserPlus, Users } from "lucide-react";
import { Avatar, Badge, Button, Modal, Skeleton } from "@/components/ui";
import { usePatientsByPhone } from "@/data/api/appointments";
import { cn, formatDate, formatPhone } from "@/lib/utils";

const GENDER_SHORT: Record<string, string> = { female: "F", male: "M", other: "Other", prefer_not_to_say: "" };

/**
 * The phone number already belongs to a differently-named patient (hint duplicate_phone).
 * Families often share one number, so staff choose: link one of those patients, or create a new one.
 */
export function DuplicatePatientDialog({
  open,
  phone,
  name,
  pending,
  onClose,
  onChoose,
}: {
  open: boolean;
  phone: string | null;
  name: string;
  pending?: boolean;
  onClose: () => void;
  /** patient id to link, or null to create a new patient */
  onChoose: (patientId: string | null) => void;
}) {
  const list = usePatientsByPhone(open ? phone : null);
  const [choice, setChoice] = useState<string>("");
  useEffect(() => {
    if (open) setChoice("");
  }, [open]);
  const patients = list.data ?? [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title="This phone number is already registered"
      description={
        <>
          {phone ? formatPhone(phone) : "This number"} belongs to {patients.length === 1 ? "another patient" : `${patients.length || "other"} patients`}. Families
          often share a number. Link {name} to an existing record, or create a separate patient.
        </>
      }
      icon={
        <span className="grid h-9 w-9 place-items-center rounded-full bg-amber-50 text-amber-700 ring-1 ring-amber-600/15">
          <Users size={16} />
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!choice} loading={pending} onClick={() => onChoose(choice === "new" ? null : choice)}>
            {choice === "new" ? "Create new patient" : "Link this patient"}
          </Button>
        </>
      }
    >
      <div role="radiogroup" aria-label="Choose a patient" className="space-y-2">
        {list.isLoading &&
          Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-[58px] w-full rounded-xl" />)}
        {patients.map((p) => {
          const meta = [p.patient_no, p.age_years ? `${p.age_years} yrs` : null, p.gender ? GENDER_SHORT[p.gender] : null, `since ${formatDate(p.created_at)}`]
            .filter(Boolean)
            .join(" · ");
          return (
            <Option key={p.id} selected={choice === p.id} onSelect={() => setChoice(p.id)}>
              <Avatar name={p.full_name} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium text-ink-900">{p.full_name}</span>
                <span className="block truncate text-[12px] text-ink-500 tabular">{meta}</span>
              </span>
              <Badge size="sm" tone="teal">
                Existing
              </Badge>
            </Option>
          );
        })}
        <Option selected={choice === "new"} onSelect={() => setChoice("new")}>
          <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-600/15">
            <UserPlus size={15} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-medium text-ink-900">Create a new patient for {name}</span>
            <span className="block text-[12px] text-ink-500">Same phone number, separate record</span>
          </span>
        </Option>
      </div>
    </Modal>
  );
}

function Option({ selected, onSelect, children }: { selected: boolean; onSelect: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left ring-1 transition-[box-shadow,background] duration-150",
        selected ? "bg-brand-50/60 ring-[1.5px] ring-brand-500" : "bg-white ring-line-strong hover:ring-ink-300",
      )}
    >
      {children}
    </button>
  );
}
