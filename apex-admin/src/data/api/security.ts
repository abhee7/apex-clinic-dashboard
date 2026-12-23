import { db } from "@/lib/supabase";
import { must } from "@/data/api/common";
import {
  EDGE_FUNCTIONS,
  type ClinicalIndexArgs,
  type ConsultationIndexRow,
  type ConsultationStatus,
  type DocumentUrlResponse,
  type Json,
  type OpenConsultationResult,
  type OpenPrescriptionResult,
  type PrescriptionIndexRow,
  type PrescriptionStatus,
} from "@/data/db";

/*
 * Security-review RPCs and Edge Functions: export log, document links, document soft delete,
 * enquiry erasure, audited clinical reads and the PHI-minimised clinical indexes (owner/admin).
 */

export type ExportKind = "leads" | "invoices";

/**
 * Records a bulk export (owner/admin) BEFORE the CSV is generated. The server keeps only the
 * filter KEYS; free-text search is never passed.
 */
export async function logExport(kind: ExportKind, rows: number, filters: Record<string, unknown>) {
  const { error } = await db().rpc("log_export", { p_kind: kind, p_rows: rows, p_filters: filters as Json });
  if (error) throw error;
}

export interface DocumentLink {
  url: string;
  fileName: string;
  mime: string;
}

/**
 * 60-second signed link for a patient document from the `document-url` Edge Function, which checks
 * access under RLS and writes the access log server-side.
 */
export async function documentUrl(documentId: string, purpose: "view" | "download"): Promise<DocumentLink> {
  const { data, error } = await db().functions.invoke<DocumentUrlResponse>(EDGE_FUNCTIONS.documentUrl, { body: { document_id: documentId, purpose } });
  if (error) {
    const name = (error as { name?: string }).name;
    const status = (error as { context?: { status?: number } }).context?.status;
    if (name === "FunctionsFetchError") throw new Error("The document service isn't reachable. Check your connection and try again.");
    if (status === 401) throw new Error("Your session has expired. Please sign in again.");
    if (status === 404) throw new Error("This document isn't available: it may have been deleted, or you don't have access to it.");
    throw error;
  }
  if (!data || "error" in data) throw new Error((data && "error" in data && data.error) || "The document link could not be created. Please try again.");
  return { url: data.url, fileName: data.file_name, mime: data.mime };
}

/** Soft-deletes a patient document (hidden from everyone but owner/admin). */
export async function deletePatientDocument(documentId: string) {
  const { error } = await db().rpc("delete_patient_document", { p_id: documentId });
  if (error) throw error;
}

/** Permanently erases an enquiry, its activity history, its patient-less messages and their audit copies (owner/admin). */
export async function eraseLead(leadId: string) {
  const { error } = await db().rpc("erase_lead", { p_lead_id: leadId });
  if (error) throw error;
}

/** Audited read of a consultation (+ addenda): logs the access first, then returns the record. */
export async function openConsultation(id: string, purpose = "view"): Promise<OpenConsultationResult> {
  return must(await db().rpc("open_consultation", { p_id: id, p_purpose: purpose })) as OpenConsultationResult;
}

/** Audited read of a prescription (+ items): logs the access first, then returns the record. */
export async function openPrescription(id: string, purpose = "view"): Promise<OpenPrescriptionResult> {
  return must(await db().rpc("open_prescription", { p_id: id, p_purpose: purpose })) as OpenPrescriptionResult;
}

/** Whether this session satisfies the clinic's MFA rule. */
export async function mfaOk(): Promise<boolean> {
  return !!must(await db().rpc("mfa_ok"));
}

export const INDEX_MAX_LIMIT = 200;

/** Metadata-only consultation list (owner/admin). Returns the page and the total matching rows. */
export async function listConsultationIndex(args: ClinicalIndexArgs & { p_status?: ConsultationStatus | null }) {
  const rows = (must(await db().rpc("list_consultation_index", { ...args, p_limit: Math.min(args.p_limit ?? 50, INDEX_MAX_LIMIT) })) ?? []) as ConsultationIndexRow[];
  return { rows, total: rows[0] ? Number(rows[0].total_count) : 0 };
}

/** Metadata-only prescription list (owner/admin). Returns the page and the total matching rows. */
export async function listPrescriptionIndex(args: ClinicalIndexArgs & { p_status?: PrescriptionStatus | null }) {
  const rows = (must(await db().rpc("list_prescription_index", { ...args, p_limit: Math.min(args.p_limit ?? 50, INDEX_MAX_LIMIT) })) ?? []) as PrescriptionIndexRow[];
  return { rows, total: rows[0] ? Number(rows[0].total_count) : 0 };
}
