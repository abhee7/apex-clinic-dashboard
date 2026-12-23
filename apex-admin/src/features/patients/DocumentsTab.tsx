import { useMemo, useRef, useState } from "react";
import { Download, Eye, FileImage, FileText, FolderOpen, Loader2, Trash2, Upload } from "lucide-react";
import { Badge, Button, ConfirmDialog, EmptyState, Field, Input, Select, Skeleton, useToast } from "@/components/ui";
import { useAuth } from "@/auth";
import { errorMessage } from "@/lib/supabase";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { NON_CLINICAL_DOCUMENT_CATEGORIES, PATIENT_DOCUMENT_MIME_TYPES, type DocumentCategory, type PatientRow } from "@/data/db";
import {
  checkDocumentFile,
  documentSignedUrl,
  useDeleteDocument,
  usePatientDocuments,
  useStaffDirectory,
  useUploadDocument,
  type PatientDocument,
} from "@/data/api/patients";
import { clinicDateTime, DOCUMENT_CATEGORIES, DOCUMENT_CATEGORY_LABEL, formatBytes } from "./format";

const ACCEPT = [...PATIENT_DOCUMENT_MIME_TYPES, ".heic", ".pdf", ".jpg", ".jpeg", ".png", ".webp"].join(",");

export function DocumentsTab({ patient }: { patient: PatientRow }) {
  const { role } = useAuth();
  const toast = useToast();
  const isAdmin = role === "owner" || role === "admin";
  const [showDeleted, setShowDeleted] = useState(false);
  const docs = usePatientDocuments(patient.id, isAdmin && showDeleted);
  const staff = useStaffDirectory();
  const upload = useUploadDocument();
  const del = useDeleteDocument();
  // Soft delete: owner/admin and dermatologists; the front desk only for non-clinical categories.
  const canDelete = (d: PatientDocument) =>
    !d.deleted_at &&
    patient.status !== "merged" &&
    can(role, "document.delete") &&
    (role !== "receptionist" || NON_CLINICAL_DOCUMENT_CATEGORIES.includes(d.category));
  const categories = useMemo<DocumentCategory[]>(
    () => (role === "receptionist" ? [...NON_CLINICAL_DOCUMENT_CATEGORIES] : role === "staff" ? [] : DOCUMENT_CATEGORIES),
    [role],
  );
  const canUpload = categories.length > 0 && patient.status !== "merged";

  const [category, setCategory] = useState<DocumentCategory>(categories[0] ?? "consent");
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<PatientDocument | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const pick = (f: File | null) => {
    setFile(f);
    setFileError(null);
    if (f) {
      const check = checkDocumentFile(f);
      if ("error" in check) setFileError(check.error);
    }
  };

  const submit = () => {
    if (!file || fileError) return;
    setProgress(0);
    upload.mutate(
      { patientId: patient.id, category, file, notes, onProgress: setProgress },
      {
        onSuccess: (d) => {
          toast({ title: "Document uploaded", description: `${d.file_name} · ${DOCUMENT_CATEGORY_LABEL[d.category]}` });
          setFile(null);
          setNotes("");
          if (inputRef.current) inputRef.current.value = "";
        },
        onError: (e) => setFileError(errorMessage(e)),
        onSettled: () => setProgress(null),
      },
    );
  };

  const open = async (doc: PatientDocument, download: boolean) => {
    // open the tab synchronously so pop-up blockers allow it, then point it at the signed URL
    const win = download ? null : window.open("", "_blank");
    setOpening(doc.id + (download ? ":d" : ":v"));
    try {
      const { url, fileName } = await documentSignedUrl(doc, download);
      if (download) {
        // Cross-origin links may ignore `download`; then the file simply opens in a new tab.
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName || doc.file_name;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else if (win) {
        win.opener = null;
        win.location.href = url;
      } else window.open(url, "_blank", "noopener,noreferrer");
    } catch (e) {
      win?.close();
      toast({ tone: "error", title: "Couldn't open the document", description: errorMessage(e) });
    } finally {
      setOpening(null);
    }
  };

  return (
    <div className="space-y-5">
      {canUpload && (
        <section className="rounded-2xl bg-canvas/70 p-4 ring-1 ring-inset ring-line">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Category" hint={role === "receptionist" ? "Front desk can upload consent forms and ID proofs." : undefined}>
              {(id) => (
                <Select id={id} value={category} onChange={(e) => setCategory(e.target.value as DocumentCategory)} disabled={upload.isPending}>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {DOCUMENT_CATEGORY_LABEL[c]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Note" optional>
              {(id) => <Input id={id} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Signed laser consent" disabled={upload.isPending} />}
            </Field>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT}
              className="sr-only"
              id={`doc-file-${patient.id}`}
              onChange={(e) => pick(e.target.files?.[0] ?? null)}
              disabled={upload.isPending}
            />
            <label
              htmlFor={`doc-file-${patient.id}`}
              className={cn(
                "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3 text-[13px] font-medium text-ink-800 shadow-[0_1px_2px_rgb(15_23_42/0.05),0_0_0_1px_var(--color-line-strong)] hover:bg-canvas",
                upload.isPending && "pointer-events-none opacity-50",
              )}
            >
              <FolderOpen size={14} /> Choose file
            </label>
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink-600">{file ? `${file.name} · ${formatBytes(file.size)}` : "PDF or image, up to 10 MB"}</span>
            <Button variant="primary" size="sm" icon={Upload} onClick={submit} disabled={!file || !!fileError} loading={upload.isPending}>
              Upload
            </Button>
          </div>
          {progress != null && (
            <div className="mt-3" aria-live="polite">
              <div className="h-1.5 overflow-hidden rounded-full bg-white ring-1 ring-inset ring-line">
                <div className="h-full rounded-full bg-brand-500 transition-[width] duration-200" style={{ width: `${progress}%` }} />
              </div>
              <p className="mt-1 text-[11.5px] text-ink-500 tabular">{progress < 100 ? `Uploading… ${progress}%` : "Saving…"}</p>
            </div>
          )}
          {fileError && (
            <p role="alert" className="mt-2 text-[12px] font-medium text-rose-600">
              {fileError}
            </p>
          )}
        </section>
      )}

      {isAdmin && (
        <label className="flex w-fit cursor-pointer items-center gap-2 text-[12.5px] text-ink-600">
          <input type="checkbox" className="h-3.5 w-3.5 accent-brand-600" checked={showDeleted} onChange={(e) => setShowDeleted(e.target.checked)} />
          Show deleted documents
        </label>
      )}

      {docs.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-xl" />
          ))}
        </div>
      ) : docs.isError ? (
        <EmptyState compact icon={FileText} title="Couldn't load documents" description={errorMessage(docs.error)} action={<Button size="sm" onClick={() => void docs.refetch()}>Try again</Button>} />
      ) : !docs.data?.length ? (
        <EmptyState
          compact
          icon={FolderOpen}
          title="No documents"
          description={role === "receptionist" ? "Consent forms and ID proofs you upload appear here. Clinical documents are visible to clinical staff only." : "Uploaded consent forms, lab reports, referrals and IDs appear here."}
        />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl ring-1 ring-line">
          {docs.data.map((d) => {
            const Icon = d.mime === "application/pdf" ? FileText : FileImage;
            return (
              <li key={d.id} className={cn("flex items-center gap-3 bg-white px-4 py-3", d.deleted_at && "bg-muted/60 opacity-70")}>
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-muted text-ink-600">
                  <Icon size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-ink-900" title={d.file_name}>
                    {d.file_name}
                  </p>
                  <p className="truncate text-[11.5px] text-ink-500">
                    {clinicDateTime(d.uploaded_at)} · {formatBytes(d.size_bytes)}
                    {d.uploaded_by ? ` · ${staff.data?.byId.get(d.uploaded_by)?.full_name ?? "Staff"}` : ""}
                    {d.notes ? ` · ${d.notes}` : ""}
                  </p>
                </div>
                {d.deleted_at && (
                  <Badge tone="rose" size="sm">
                    Deleted {clinicDateTime(d.deleted_at)}
                  </Badge>
                )}
                <Badge tone={NON_CLINICAL_DOCUMENT_CATEGORIES.includes(d.category) ? "sky" : "violet"} size="sm">
                  {DOCUMENT_CATEGORY_LABEL[d.category]}
                </Badge>
                <div className="flex items-center gap-0.5">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    icon={opening === d.id + ":v" ? Loader2 : Eye}
                    aria-label={`View ${d.file_name}`}
                    title="View"
                    disabled={!!opening}
                    onClick={() => void open(d, false)}
                  />
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    icon={opening === d.id + ":d" ? Loader2 : Download}
                    aria-label={`Download ${d.file_name}`}
                    title="Download"
                    disabled={!!opening}
                    onClick={() => void open(d, true)}
                  />
                  {canDelete(d) && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      icon={Trash2}
                      aria-label={`Delete ${d.file_name}`}
                      title="Delete"
                      className="hover:bg-rose-50 hover:text-rose-600"
                      onClick={() => setDeleting(d)}
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-[11.5px] text-ink-400">Files are stored privately. Links open for 60 seconds and each view is recorded in the audit log.</p>

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        danger
        title="Delete this document?"
        description={
          deleting
            ? `“${deleting.file_name}” will be removed from the patient's documents. It stays recoverable for the clinic owner/administrator for the retention period, and the deletion is recorded in the audit log.`
            : undefined
        }
        confirmLabel="Delete document"
        onConfirm={() => {
          const d = deleting;
          if (!d) return;
          del.mutate(d, {
            onSuccess: () => toast({ title: "Document deleted", description: d.file_name }),
            onError: (e) => toast({ tone: "error", title: "Couldn't delete the document", description: errorMessage(e) }),
          });
        }}
      />
    </div>
  );
}
