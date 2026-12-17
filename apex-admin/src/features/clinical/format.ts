import type { ConcernArea, ConsultationStatus, MedicationRoute, PrescriptionStatus } from "@/data/db";
import type { Tone } from "@/features/patients/format";

export const CONCERN_AREA_LABEL: Record<ConcernArea, string> = { skin: "Skin", hair: "Hair", nails: "Nails", other: "Other" };
export const CONCERN_AREAS = Object.keys(CONCERN_AREA_LABEL) as ConcernArea[];

export const CONSULTATION_STATUS_LABEL: Record<ConsultationStatus, string> = { draft: "Draft", final: "Finalised" };
export const CONSULTATION_STATUS_TONE: Record<ConsultationStatus, Tone> = { draft: "amber", final: "sage" };

export const RX_STATUS_LABEL: Record<PrescriptionStatus, string> = { draft: "Draft", final: "Final", void: "Void" };
export const RX_STATUS_TONE: Record<PrescriptionStatus, Tone> = { draft: "amber", final: "sage", void: "neutral" };

export const ROUTE_LABEL: Record<MedicationRoute, string> = { topical: "Topical", oral: "Oral", injection: "Injection", other: "Other" };
export const ROUTES = Object.keys(ROUTE_LABEL) as MedicationRoute[];
