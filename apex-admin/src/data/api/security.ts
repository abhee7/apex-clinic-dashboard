import { db } from "@/lib/supabase";

/*
 * Security-review RPCs and Edge Functions: export log, document links, document soft delete,
 * enquiry erasure and audited clinical reads for owner/admin. Signatures follow
 * supabase/migrations/20261217001000_rpc.sql. They go through `callRpc` because the generated
 * `Database` types in data/db.ts don't list these functions yet; once they do, these wrappers keep
 * working unchanged.
 */

type RpcFn = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

export async function callRpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const client = db();
  const rpc = client.rpc.bind(client) as unknown as RpcFn;
  const { data, error } = await rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export type ExportKind = "leads" | "invoices";

/**
 * Records a bulk export (owner/admin) BEFORE the CSV is generated. The server keeps only the
 * filter KEYS; free-text search is never passed.
 */
export function logExport(kind: ExportKind, rows: number, filters: Record<string, unknown>) {
  return callRpc<void>("log_export", { p_kind: kind, p_rows: rows, p_filters: filters });
}

/** Short-lived (60 s) link for a patient document from the `document-url` Edge Function, which checks access and logs it. */
export async function documentUrl(documentId: string, download: boolean): Promise<string> {
  const { data, error } = await db().functions.invoke<{ url?: string; signedUrl?: string; signed_url?: string }>("document-url", {
    body: { document_id: documentId, download },
  });
  if (error) {
    const name = (error as { name?: string }).name;
    if (name === "FunctionsFetchError") throw new Error("The document service (document-url Edge Function) isn't reachable. Check that it is deployed.");
    throw error;
  }
  const url = data?.url ?? data?.signedUrl ?? data?.signed_url;
  if (!url) throw new Error("The document link could not be created. Please try again.");
  return url;
}

/** Soft-deletes a patient document (hidden from everyone but owner/admin). */
export function deletePatientDocument(documentId: string) {
  return callRpc<void>("delete_patient_document", { p_id: documentId });
}

/** Permanently erases an enquiry, its activity history, its patient-less messages and their audit copies (owner/admin). */
export function eraseLead(leadId: string) {
  return callRpc<void>("erase_lead", { p_lead_id: leadId });
}

/** Audited read of a consultation (+ addenda): logs the access first, then returns the record. */
export function openConsultation<C, A = unknown>(id: string, purpose = "view") {
  return callRpc<{ consultation: C; addenda: A[] }>("open_consultation", { p_id: id, p_purpose: purpose });
}

/** Audited read of a prescription (+ items): logs the access first, then returns the record. */
export function openPrescription<P, I = unknown>(id: string, purpose = "view") {
  return callRpc<{ prescription: P; items: I[] }>("open_prescription", { p_id: id, p_purpose: purpose });
}
