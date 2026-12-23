# APEX Clinic Management System: production design

Status: **proposal, v1** (17 Dec 2026). Each module below is shown before it is built. Modules are built in the order of section 3.

## 1. Architecture

```
Browser (staff)                    Browser (public)
  apex-clinic/admin/  (React SPA)    apex-clinic/  (static site, booking form)
        │  supabase-js (anon key + user JWT)        │  fetch POST (no key needed)
        ▼                                            ▼
  Supabase ── Postgres (RLS on every table) ◄── Edge Function `public-enquiry`
          ── Auth (email + password, invite-only staff)
          ── Storage (private bucket `patient-documents`)
          ── Edge Functions: `public-enquiry`, `staff-admin`, `whatsapp-send`, `whatsapp-webhook`
```

- **Hosting.** GitHub Pages keeps serving the static site and the built SPA. Both are static files. The SPA ships only the Supabase **URL and anon key**, which are public by design. Every protection is enforced in Postgres (RLS, constraints, triggers) and in Edge Functions. GitHub Pages hosts no backend and stores no secrets.
- **Secrets** (service-role key, WhatsApp token, Turnstile secret) live only as Supabase Edge Function secrets. `.env.example` files list the names only.
- **Region:** Supabase project in Mumbai (ap-south-1), so patient data stays in India.
- **Time zone:** clinic logic runs in `Asia/Kolkata`, and timestamps are stored as `timestamptz`.
- **Repo layout**

```
apex-admin/                 React app (existing design system kept)
  src/lib/supabase.ts       client
  src/data/api/*.ts         typed queries/mutations per module (TanStack Query)
supabase/
  migrations/*.sql          schema, RLS, functions, triggers (ordered, idempotent where possible)
  functions/*/index.ts      Edge Functions (Deno)
  tests/*.test.ts           SQL behaviour tests run against embedded Postgres (PGlite)
  seed-config.sql           clinic configuration only (services catalogue, message templates); no patients, leads or money
docs/                       this design, setup guide, operations runbook
```

- **No demo data.** The local seed, fake KPIs, demo login, reset buttons and localStorage storage are removed. Empty databases show empty states and zeros. Trend percentages are shown only when the comparison period has data.

## 2. Cross-cutting rules

| Concern | Design |
|---|---|
| Roles | `owner`, `admin`, `dermatologist`, `receptionist`, `staff` (enum `staff_role`) |
| Identity | `staff.id = auth.users.id`; helpers `auth_role()`, `is_admin()`, `is_clinical()`, `is_front_desk()` (SECURITY DEFINER, stable) |
| RLS | Enabled on every table; default deny; policies per role (matrix in §4) |
| IDs | `uuid` primary keys; human numbers from sequences: `PT-000123`, `LD-000045`, `AP-000890`, `RX-000210`, invoices `APX/2026-27/0001` (per Indian financial year) |
| Audit | Generic trigger writes `audit_log` (actor, role, table, row id, action, changed columns, old/new JSON) for every PHI and money table; explicit `log_access()` RPC records views of clinical records |
| Concurrency | Double-booking blocked by a Postgres **exclusion constraint** (dermatologist + time range) and validated in the same transaction (hours, holidays, leave) |
| Immutability | Finalised consultations, finalised prescriptions and issued invoices cannot be edited; corrections go through addenda, a new prescription version or a credit note |
| Phones | Stored as normalised E.164 `+91XXXXXXXXXX`; duplicate detection is soft (families share numbers) with a review/merge workflow |
| Deletion | Patient records are never hard-deleted by the UI (status `inactive` / `merged`); leads can be archived |

## 3. Build order

1. Foundation: settings, staff and roles, audit, services catalogue
2. Leads and enquiries, and the public enquiry endpoint
3. Appointments: requests, approval workflow, calendar
4. Patients (directory, profile, documents, duplicate review)
5. Consultations
6. Digital prescriptions
7. Billing and payments
8. Treatment packages and sessions
9. Inventory and stock
10. WhatsApp notifications
11. Reports and analytics, and the overview dashboard
12. Staff management UI and clinic settings UI

## 4. Permission matrix (RLS)

| Data | owner/admin | dermatologist | receptionist | staff |
|---|---|---|---|---|
| Leads, lead activity | full | read | full | read, add notes |
| Appointments | full | read all, update own status/notes | full | read |
| Patients (demographics) | full | read, update | full | read |
| Consultations | read (audited) | full (own drafts; finalise own) | none | none |
| Prescriptions | read | full (own) | read finalised (to print/hand over) | none |
| Patient documents | full | full | upload/read non-clinical category | none |
| Invoices, payments | full | read | full (no void/refund) | read |
| Packages | full | read | full | read |
| Inventory | full | read, record consumption | read, record sale | read, record consumption |
| Staff, settings | full | read self | read self | read self |
| Audit log | read | none | none | none |
| Public (anon) | **insert enquiry via Edge Function only; no reads at all** |

## 5. Module specifications

### 5.1 Foundation
**Tables**
- `clinic_settings` (single row): name, legal_name, address, phone, email, gstin, invoice_prefix, slot_minutes, `weekly_hours jsonb` (`{"mon":[["12:00","21:00"]],…,"sun":[]}`), default_consultation_fee, timezone, whatsapp_status (`not_configured|configured|error`, no secrets), created/updated.
- `clinic_holidays` (date PK, reason).
- `staff` (id → auth.users, full_name, role, email, phone, registration_no, calendar_tone, is_active, created_at).
- `staff_availability` (staff_id, weekday, start_time, end_time) and `staff_leave` (staff_id, daterange, reason).
- `services` (id, name, category `skin|hair|cosmetic|laser`, default_duration_min, default_price, is_active). The setup script loads the 15 dermatology services from the brief as editable configuration.
- `audit_log` (bigserial, at, actor_id, actor_role, table_name, row_id, action, changed jsonb).

### 5.2 Leads and enquiries
**Functionality:** add/edit, search, filter by status/source/date/assignee, assign to staff, follow-up dates (overdue highlighting), contact history (call/WhatsApp/email/note), schedule an appointment from a lead, convert to patient (with duplicate check), mark lost with a reason, and duplicate hints by phone.
**Tables**
- `leads`: id, lead_no, enquiry_ref (public reference, e.g. `APX-7K2Q9F`), full_name, phone_e164, email, date_of_birth, age_years, gender, concern, service_id, preferred_date, preferred_time_window, message, source (`website|walk_in|phone|whatsapp|instagram|referral|manual`), status (`new|contacted|interested|appointment_requested|appointment_scheduled|converted|lost`), lost_reason, assigned_to → staff, follow_up_date, patient_id → patients, consent_at, created_by (null for website), created_at, updated_at.
- `lead_activities`: id, lead_id, kind (`note|call|whatsapp|email|status_change|system`), body, created_by, created_at.
- RPC `convert_lead(lead_id, patient_id default null)`: links an existing patient or creates one, then marks the lead converted, all in one transaction.

**Public endpoint** (`public-enquiry` Edge Function, service role, inserts only):
- validates with the same zod schema as the site (phone `/^[6-9]\d{9}$/`, date not past or Sunday, consent required);
- spam protection: honeypot field, minimum fill time, per-IP and per-phone rate limits (table `enquiry_rate_limits`), and optional Cloudflare Turnstile (*awaiting configuration* until a key is set);
- inserts a lead with `source=website` and returns only `{enquiry_ref}`; the body's `kind` sets `leads.enquiry_kind` (migration 1500):
  - `appointment` (default when `kind` is missing): `status=appointment_requested`, reviewed in the requests queue;
  - `question` (general contact-form question): `message` required, no service / preferred date / time, `status=new`; shown in Leads with a "Question" badge and handled like any lead (contact, log activity, book directly, convert, mark lost), never in the requests queue;
- CORS limited to the site's origins; never returns stored data.

### 5.3 Appointments
**Functionality:** a pending-requests queue (website and phone requests), approval workflow (confirm into a slot, propose another time, reject with reason), day/week/month/list calendar, reschedule, cancel, check-in, in consultation, completed, no-show, assign dermatologist, availability-aware slot picker (clinic hours, holidays, dermatologist availability and leave, existing bookings). Public requests are **never** auto-confirmed.
**Tables**
- `appointments`: id, appt_no, patient_id (required once confirmed), lead_id, dermatologist_id, type (`first_consultation|follow_up|skin_assessment|hair_consultation|cosmetic_procedure|laser_session|treatment_review`), service_id, starts_at, ends_at, `slot tstzrange` (generated), fee, status (`requested|confirmed|checked_in|in_consultation|completed|cancelled|rejected|no_show`), status_reason, notes, created_by, confirmed_by, confirmed_at, created_at, updated_at.
- `EXCLUDE USING gist (dermatologist_id WITH =, slot WITH &&) WHERE (status IN ('requested','confirmed','checked_in','in_consultation','completed'))`
- Trigger `validate_appointment()`: clinic hours, holidays, dermatologist availability and leave, `ends_at > starts_at`, legal status transitions (e.g. completed → confirmed is not allowed).
- `appointment_status_history` (appointment_id, from, to, reason, by, at).

### 5.4 Patients
**Functionality:** register/edit, search (name, phone, patient no.), profile tabs (Overview, Appointments, Consultations, Prescriptions, Billing, Documents, Packages), follow-up schedule, duplicate review and merge (admin), deactivate.
**Tables**
- `patients`: id, patient_no, full_name, phone_e164, alt_phone, email, date_of_birth, age_years (when DOB unknown), gender, address_city, status (`active|inactive|merged`), merged_into, source, admin_notes (non-clinical), created_by, created_at, updated_at.
- `patient_documents`: id, patient_id, category (`consent|lab_report|referral|id_proof|other`), storage_path, file_name, mime, size_bytes, uploaded_by, uploaded_at.
- Storage bucket `patient-documents` (private). Storage policies mirror the document categories (clinical categories are for clinical roles only). Downloads use short-lived signed URLs.
- RPC `merge_patients(keep_id, merge_id)` (admin): re-points every relation and marks the merged record.

### 5.5 Consultations (clinical; dermatologists only)
**Functionality:** a workspace opened from a checked-in appointment. Structured fields plus free-text notes, autosaved drafts, finalise (locks the record, stamps author and time), addenda after finalising, and view history.
**Tables**
- `consultations`: id, appointment_id (unique), patient_id, dermatologist_id, status (`draft|final`), chief_complaint, duration_of_concern, concern_area (`skin|hair|nails|other`), medical_history, allergies, examination, diagnosis, treatment_plan, follow_up_advice, follow_up_date, clinical_notes, consulted_at, finalised_at, finalised_by, created_at, updated_at.
- `consultation_addenda`: id, consultation_id, body, created_by, created_at.
- A trigger blocks updates once `status='final'`. Reads are logged through `log_access`.
- No AI generates diagnoses or prescriptions.

### 5.6 Digital prescriptions
**Functionality:** create from a consultation, add medicine lines (with a favourites list per dermatologist), edit while in draft, finalise (locks it and assigns the RX number), print/PDF on the clinic letterhead with the doctor's registration number, void and reissue (keeping a version chain), share through WhatsApp (link to a signed PDF, once configured).
**Tables**
- `prescriptions`: id, rx_no, patient_id, consultation_id, dermatologist_id, status (`draft|final|void`), diagnosis, general_instructions, follow_up_advice, follow_up_date, replaces_id, finalised_at, voided_reason, created_at, updated_at.
- `prescription_items`: id, prescription_id, position, medication_name, strength, dosage, frequency, duration, route (`topical|oral|injection|other`), instructions.
- `medication_favourites`: id, dermatologist_id, medication_name, strength, dosage, frequency, duration, route, instructions.

### 5.7 Billing and payments
**Functionality:** draft and issue invoices (from an appointment, package or product sale), line items with optional GST, discounts, part payments (UPI/cash/card/net banking with reference), receipts, outstanding balances, refunds and credit notes (admin), printable invoice, and day-end collection summary.
**Tables**
- `invoices`: id, invoice_no (assigned on issue, per financial year), patient_id, appointment_id, status (`draft|issued|partially_paid|paid|void|refunded`), issue_date, subtotal, discount, tax_total, total, amount_paid (maintained by trigger), notes, created_by, issued_at.
- `invoice_items`: id, invoice_id, kind (`service|package|product|other`), service_id, package_id, inventory_item_id, description, qty, unit_price, discount, gst_rate, line_total.
- `payments`: id, invoice_id, amount, method (`upi|cash|card|net_banking`), reference, received_at, received_by.
- `refunds`: id, invoice_id, amount, method, reason, approved_by, created_at.
- Totals and status are derived in triggers. Issued invoices are immutable apart from payments and refunds.

### 5.8 Treatment packages and session tracking
**Functionality:** a package catalogue (e.g. "Laser Hair Reduction, 6 sessions"), sell to a patient (creates an invoice line), track sessions used and remaining, consume a session when a linked appointment completes, expiry dates, freeze/extend (admin), and alerts for expiring or unused packages.
**Tables**
- `packages`: id, name, service_id, sessions_count, price, validity_days, gst_rate, is_active.
- `patient_packages`: id, patient_id, package_id, invoice_id, sessions_total, sessions_used (trigger-maintained), purchased_on, expires_on, status (`active|completed|expired|cancelled`).
- `package_sessions`: id, patient_package_id, appointment_id (unique), used_on, notes, recorded_by.

### 5.9 Inventory and stock
**Functionality:** item master (medicines, consumables, retail skincare products, equipment supplies), batches with expiry, stock in (purchase), stock out (sale on invoice, consumption in a procedure, adjustment, expiry write-off), current stock by FEFO (first-expiry, first-out), low-stock and near-expiry alerts, supplier list, and valuation.
**Tables**
- `suppliers`: id, name, phone, email, gstin, notes.
- `inventory_items`: id, sku, name, category (`medicine|consumable|retail_product|equipment_supply`), unit, reorder_level, sale_price, gst_rate, is_active.
- `stock_batches`: id, item_id, batch_no, expiry_date, supplier_id, unit_cost, received_on.
- `stock_movements`: id, item_id, batch_id, qty (+ in / − out), reason (`purchase|sale|consumption|adjustment|expired|return`), invoice_item_id, appointment_id, note, by, at.
- View `stock_on_hand` (item, batch, qty, expiry). A trigger rejects movements that would make a batch negative.

### 5.10 WhatsApp notifications
**Functionality:** templates (appointment confirmed, rescheduled, reminder, cancelled, prescription ready, payment receipt), automatic queueing on events (e.g. confirmation), a reminder job the day before, a delivery log with status, and manual send.
- **Live mode** (once configured): the Edge Function `whatsapp-send` calls the **WhatsApp Cloud API** with an approved template. `whatsapp-webhook` records delivery and read receipts.
- **Awaiting configuration** (no token set): messages are queued with status `awaiting_configuration`. The UI shows an honest banner and offers "Open in WhatsApp" (`wa.me`), which marks the message `sent_manually` when staff confirm. Nothing pretends to be sent.

**Tables**
- `message_templates`: key, name, body (with `{{patient_name}}`-style variables), wa_template_name, language, is_active.
- `notifications`: id, channel, to_phone, template_key, variables jsonb, rendered_body, status (`queued|sending|sent|delivered|read|failed|awaiting_configuration|sent_manually`), provider_message_id, error, appointment_id, lead_id, patient_id, created_by, created_at, sent_at.

**Secrets** (Edge Function only): `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`.

### 5.11 Reports, analytics and overview
**Functionality**
- **Overview:** the 10 KPIs from the brief, today's schedule, pending enquiries, and charts (monthly revenue, appointment trends, new vs returning, lead conversion, treatment categories) with a date-range filter.
- **Reports:**
  - revenue by day/month/service/dermatologist/payment method
  - outstanding ageing
  - appointment outcomes (no-show and cancellation rates)
  - lead sources and conversion
  - package utilisation
  - inventory valuation, expiry and consumption
  - staff activity
  - CSV export with formula-injection guarding
- All figures come from SQL functions such as `report_revenue(from, to, group_by)` and `report_overview(day)` that run with the caller's rights, so RLS applies. Changes against a prior period show only when the prior period has data.

### 5.12 Staff management and settings
**Functionality**
- Invite staff by email with a role (Edge Function `staff-admin` uses the service role server-side), change role, deactivate (sign-in blocked), and set dermatologist availability and leave.
- Clinic profile, hours, holidays, services catalogue, fees, invoice prefix and GSTIN, message templates, and WhatsApp connection status (read-only, no secrets).
- **First-owner bootstrap:** after deploying, the owner signs up once. Then one SQL call (`select bootstrap_owner('owner@clinic.in')`) makes that account the owner. This works only while no owner exists.

### 5.13 Security, privacy and operations
- RLS on every table with tests per role. Clinical tables are hidden from non-clinical roles. The anon role has **no** table privileges.
- **Sessions:** Supabase Auth with refresh tokens, auto sign-out after inactivity (configurable, default 30 minutes), and passwords of at least 10 characters.
- **Audit:** an audit log on all patient, clinical and money tables, plus read-access logging for clinical records.
- **Storage:** a private bucket, signed URLs valid for 60 seconds, and upload size and type limits.
- **Retention:** clinical records are kept (no hard delete from the UI). Unconverted website enquiries are purged after 180 days by a scheduled function (configurable). Backups come from Supabase daily backups; enabling point-in-time recovery is recommended. A runbook covers restores and exports.
- **Compliance:** the system provides technical controls only. The clinic should review its obligations under India's DPDP Act 2023 and medical-records rules, and its consent wording.

## 6. Testing
- `supabase/tests`: migrations applied to embedded Postgres (PGlite) with `auth.uid()` and role simulation. Tests cover:
  - every RLS rule per role
  - double-booking races (exclusion constraint)
  - clinic hours, holidays and leave
  - status transitions
  - invoice totals and status
  - package session consumption
  - stock that can't go negative
  - immutability after finalising
  - enquiry endpoint validation
- Frontend: type-check, production build, and a browser walk-through against a real Supabase project once its URL and anon key are provided.
