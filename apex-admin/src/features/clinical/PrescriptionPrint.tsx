import { createPortal } from "react-dom";
import type { PrescriptionDetail } from "@/data/api/prescriptions";
import type { StaffName } from "@/data/api/patients";
import { ageGender, clinicDate, clinicDateTime } from "@/features/patients/format";
import { ROUTE_LABEL } from "./format";

export interface Letterhead {
  name: string;
  legal_name: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  prescription_footer: string | null;
}

/** The prescription on the clinic letterhead (screen preview and print use the same markup). */
export function RxDocument({ rx, clinic, doctor }: { rx: PrescriptionDetail; clinic: Letterhead | null | undefined; doctor: StaffName | undefined }) {
  const date = rx.finalised_at ?? rx.created_at;
  return (
    <article className="rx-doc mx-auto max-w-[760px] bg-white text-[13px] leading-relaxed text-ink-900">
      <header className="flex items-start justify-between gap-6 border-b-2 border-brand-700 pb-4">
        <div>
          <h1 className="font-display text-[24px] font-[600] tracking-[-0.01em] text-brand-800">{clinic?.name || "Clinic"}</h1>
          {clinic?.legal_name && clinic.legal_name !== clinic.name && <p className="text-[11.5px] text-ink-500">{clinic.legal_name}</p>}
          {clinic?.address && <p className="mt-1 max-w-[380px] whitespace-pre-line text-[12px] text-ink-600">{clinic.address}</p>}
          <p className="text-[12px] text-ink-600">{[clinic?.phone, clinic?.email].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="text-right">
          <p className="text-[15px] font-semibold text-ink-900">{doctor?.full_name ?? "Dermatologist"}</p>
          <p className="text-[12px] text-ink-600">Dermatologist</p>
          {doctor?.registration_no ? <p className="text-[12px] text-ink-600">Reg. No. {doctor.registration_no}</p> : <p className="text-[11.5px] text-ink-400">Registration no. not set</p>}
        </div>
      </header>

      <section className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1 rounded-lg bg-canvas px-4 py-3 text-[12.5px] print:bg-transparent print:px-0">
        <p>
          <span className="text-ink-500">Patient: </span>
          <span className="font-semibold">{rx.patient.full_name}</span>
        </p>
        <p className="text-right">
          <span className="text-ink-500">Date: </span>
          <span className="font-medium">{clinicDate(date)}</span>
        </p>
        <p>
          <span className="text-ink-500">Age / Gender: </span>
          {ageGender(rx.patient)}
        </p>
        <p className="text-right">
          <span className="text-ink-500">Rx no.: </span>
          <span className="font-mono font-semibold">{rx.rx_no ?? "DRAFT (not valid)"}</span>
        </p>
        <p>
          <span className="text-ink-500">Patient no.: </span>
          <span className="font-mono">{rx.patient.patient_no}</span>
        </p>
        {rx.status === "void" && (
          <p className="text-right font-semibold text-rose-700">VOID{rx.voided_reason ? `: ${rx.voided_reason}` : ""}</p>
        )}
      </section>

      {rx.diagnosis && (
        <section className="mt-4">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500">Diagnosis</h2>
          <p className="mt-0.5 whitespace-pre-wrap">{rx.diagnosis}</p>
        </section>
      )}

      <section className="mt-4">
        <h2 className="font-display text-[22px] font-[600] text-brand-800">℞</h2>
        <table className="mt-1 w-full border-collapse text-left text-[12.5px]">
          <thead>
            <tr className="border-b border-line-strong text-[11px] uppercase tracking-[0.06em] text-ink-500">
              <th className="py-1.5 pr-2 font-medium">#</th>
              <th className="py-1.5 pr-2 font-medium">Medicine</th>
              <th className="py-1.5 pr-2 font-medium">Dose</th>
              <th className="py-1.5 pr-2 font-medium">Frequency</th>
              <th className="py-1.5 pr-2 font-medium">Duration</th>
              <th className="py-1.5 font-medium">Route</th>
            </tr>
          </thead>
          <tbody>
            {rx.items.map((i, idx) => (
              <tr key={i.id} className="border-b border-line align-top">
                <td className="py-2 pr-2 text-ink-500">{idx + 1}</td>
                <td className="py-2 pr-2">
                  <p className="font-semibold">
                    {i.medication_name}
                    {i.strength ? <span className="font-normal text-ink-600"> {i.strength}</span> : null}
                  </p>
                  {i.instructions && <p className="text-[12px] text-ink-600">{i.instructions}</p>}
                </td>
                <td className="py-2 pr-2">{i.dosage ?? "—"}</td>
                <td className="py-2 pr-2">{i.frequency ?? "—"}</td>
                <td className="py-2 pr-2">{i.duration ?? "—"}</td>
                <td className="py-2">{ROUTE_LABEL[i.route]}</td>
              </tr>
            ))}
            {!rx.items.length && (
              <tr>
                <td colSpan={6} className="py-3 text-ink-400">
                  No medicines added.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      {rx.general_instructions && (
        <section className="mt-4">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500">Instructions</h2>
          <p className="mt-0.5 whitespace-pre-wrap">{rx.general_instructions}</p>
        </section>
      )}
      {(rx.follow_up_advice || rx.follow_up_date) && (
        <section className="mt-4">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500">Follow-up</h2>
          <p className="mt-0.5 whitespace-pre-wrap">
            {rx.follow_up_advice}
            {rx.follow_up_date ? `${rx.follow_up_advice ? " · " : ""}Review on ${clinicDate(rx.follow_up_date)}` : ""}
          </p>
        </section>
      )}

      <footer className="mt-12 flex items-end justify-between gap-6">
        <p className="max-w-[420px] whitespace-pre-line text-[11px] text-ink-500">{clinic?.prescription_footer ?? ""}</p>
        <div className="w-[220px] text-center">
          <div className="h-12" />
          <div className="border-t border-ink-700 pt-1 text-[12px]">
            <p className="font-semibold">{doctor?.full_name ?? "Dermatologist"}</p>
            {doctor?.registration_no && <p className="text-[11px] text-ink-500">Reg. No. {doctor.registration_no}</p>}
          </div>
        </div>
      </footer>
      {rx.finalised_at && <p className="mt-4 text-center text-[10.5px] text-ink-400">Digitally issued {clinicDateTime(rx.finalised_at)}</p>}
    </article>
  );
}

/**
 * Mounted only while a print preview is open: a copy of the document outside the app root and a
 * scoped print stylesheet that hides everything else, so window.print() prints just the prescription.
 */
export function RxPrintPortal(props: { rx: PrescriptionDetail; clinic: Letterhead | null | undefined; doctor: StaffName | undefined }) {
  return createPortal(
    <div className="apex-rx-print">
      <style>{`
        .apex-rx-print { display: none; }
        @media print {
          @page { size: A4; margin: 14mm; }
          body > *:not(.apex-rx-print) { display: none !important; }
          body { background: #fff !important; }
          .apex-rx-print { display: block !important; }
          .apex-rx-print * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
      <RxDocument {...props} />
    </div>,
    document.body,
  );
}
