# APEX Speciality Clinic: Supabase backend

Everything the clinic system stores lives here: the Postgres schema with row-level security, the Edge Functions, and the tests. The admin app (`apex-clinic/admin/`) and the public site (`apex-clinic/`) are static files on GitHub Pages. They hold only the project URL and the **anon key**, which are public by design. Every rule is enforced in the database and in the Edge Functions.

The approved design is [`docs/production-design.md`](../docs/production-design.md).

```
supabase/
  migrations/                 run in filename order (0100 ... 1400)
  seed-config.sql             clinic configuration only (settings, 15 services, 7 message templates)
  functions/
    public-enquiry/           website booking form -> lead (no login)
    staff-admin/              invite staff, change role, deactivate / reactivate
    whatsapp-send/            send a queued WhatsApp message (Cloud API)
    whatsapp-webhook/         delivery/read receipts from Meta
    _shared/                  CORS, clients, enquiry validation, WhatsApp helpers
  tests/                      PGlite database tests + Node unit tests
  config.toml                 Supabase CLI config (functions JWT settings, auth defaults)
  .env.example                names of the Edge Function secrets (no values)
```

There is **no demo data** anywhere. A new database shows empty lists and zeros until the clinic enters real records.

---

## 1. Create the project

1. Sign in at <https://supabase.com/dashboard> and click **New project**.
2. Choose a strong database password and store it in a password manager.
3. **Region: South Asia (Mumbai) `ap-south-1`**, so patient data stays in India.
4. Plan: use a paid plan for production. It gives daily backups, and point-in-time recovery (PITR) can be added. PITR is strongly recommended for clinical and billing data.
5. When the project is ready, open **Project Settings > API** and note:
   - **Project URL** (`https://<ref>.supabase.co`)
   - **anon public key**. The admin app needs both values.
   - Never put the `service_role` key in the website or app. Only Edge Functions use it, and Supabase provides it to them automatically.

## 2. Run the migrations

### Option A: SQL editor (no tools needed)

Open **SQL Editor > New query**. Paste and **Run** each file from `supabase/migrations/` **in this order**. Run one file at a time and wait for "Success" before you start the next.

| # | File | What it creates |
|---|---|---|
| 1 | `20261217000100_foundation.sql` | extensions, enums, settings, staff and roles, services, audit log |
| 2 | `20261217000200_patients_leads.sql` | patients, documents, leads, lead activity, rate limits |
| 3 | `20261217000300_appointments.sql` | appointments, double-booking constraint, scheduling rules, history |
| 4 | `20261217000400_clinical.sql` | consultations, addenda, prescriptions, favourites |
| 5 | `20261217000500_billing.sql` | invoices, items, payments, refunds, numbering |
| 6 | `20261217000600_packages.sql` | packages and session tracking |
| 7 | `20261217000700_inventory.sql` | suppliers, items, batches, stock movements, stock views |
| 8 | `20261217000800_notifications.sql` | message templates, notification queue |
| 9 | `20261217000900_rls.sql` | row-level security policies and table privileges |
| 10 | `20261217001000_rpc.sql` | the RPC functions the app calls |
| 11 | `20261217001100_reports.sql` | report and overview functions |
| 12 | `20261217001200_storage.sql` | private `patient-documents` bucket and its policies |
| 13 | `20261217001300_scheduled_jobs.sql` | reminder and retention jobs (scheduled if pg_cron is enabled) |
| 14 | `20261217001350_realtime.sql` | adds leads, appointments, lead_activities, invoices, payments, notifications to the `supabase_realtime` publication |
| 15 | `20261217001400_privileges.sql` | function execute privileges (**must be last**) |

> Before step 13, enable **pg_cron** under **Database > Extensions**, so the jobs are scheduled automatically. If you forgot, see section 9.

### Option B: Supabase CLI (if you install it later)

```bash
supabase login
supabase link --project-ref <your-project-ref>
supabase db push            # applies supabase/migrations in order
```

## 3. Load the configuration seed

Run `supabase/seed-config.sql` in the SQL editor. It creates:

- the clinic settings row: Mon–Fri 12:00–21:00, Sat 11:00–21:00, Sun closed, Asia/Kolkata, default consultation fee ₹500;
- the 15 services. Prices are left **empty** for the clinic to fill in, and appointments fall back to the default fee;
- 7 WhatsApp message templates.

You can run the seed again safely. It never overwrites values you have edited, and it never creates patients, leads, appointments or payments.

Then, in the app's Settings (or **Table Editor > clinic_settings**), fill in the clinic address, phone, email, GSTIN and invoice prefix.

## 4. Storage

Migration 12 creates the **private** bucket `patient-documents` (max 10 MB per file; PDF, JPEG, PNG, WebP or HEIC) and its access policies. Check that it exists under **Storage**. If your project refused the insert, create the bucket by hand with exactly those settings (name `patient-documents`, **Public: off**, size limit 10 MB, the MIME types above), then run migration 12 again.

- Path convention: `patients/<patient_id>/<category>/<uuid>-<filename>`.
- Owner/admin and dermatologists can read and upload every category. Receptionists can read and upload only `consent` and `id_proof`. The `staff` role has no access. Only owner/admin can delete.
- Files cannot be overwritten. The app downloads through signed URLs valid for 60 seconds.
- Failed-upload clean-up: the person who uploaded a file can delete it themselves, but only within 24 hours and only while no `patient_documents` row references its path. This covers an orphan left when saving the metadata failed. Once the document is recorded, only owner/admin can delete it.

## 5. Authentication settings (dashboard)

**Authentication > Sign In / Providers > Email**

- **Allow new users to sign up: OFF** (staff are invite-only).
- Confirm email: ON.
- Minimum password length: **10**. Password requirements: lowercase, uppercase letters and digits.

**Authentication > URL Configuration**

- **Site URL:** the admin app URL, e.g. `https://abhee7.github.io/apex-clinic-dashboard/apex-clinic/admin/`
- **Redirect URLs:** add the same URL (and `http://localhost:5173/` for local development).

**Authentication > Email Templates.** The admin app uses a hash router, so links must carry a `token_hash`. The app calls `verifyOtp({ token_hash, type })` and then `updateUser({ password })`.

- **Invite user**: make the link
  `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=invite`
- **Reset password**: make the link
  `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery`

**Authentication > Sessions / JWT**

- JWT expiry: **3600** seconds (1 hour). Refresh-token rotation: on.
- The app signs users out after inactivity (`clinic_settings.idle_timeout_minutes`, default 30).

**SMTP:** Supabase's built-in email sender is heavily rate-limited. For real invitations and password resets, set up a custom SMTP provider under **Project Settings > Authentication > SMTP**.

## 6. Create the first owner

Sign-ups are disabled, so create the owner account in the dashboard:

1. **Authentication > Users > Add user > Create new user**: the owner's email and a strong password (10+ characters). Tick **Auto confirm**.
2. In the SQL editor run:

```sql
select public.bootstrap_owner('owner@yourclinic.in', 'Dr Full Name');
```

This works **only while no owner exists**, and it cannot be called through the API. The owner signs in to the admin app and invites everyone else from **Staff** (which uses the `staff-admin` function).

> If the owner also sees patients, give them a separate **dermatologist** account for clinical work. The owner role can read clinical records, but by design it cannot write them.

## 7. Edge Functions

Install the Supabase CLI (<https://supabase.com/docs/guides/cli>), then from the repository root:

```bash
supabase link --project-ref <your-project-ref>
supabase functions deploy public-enquiry --no-verify-jwt
supabase functions deploy staff-admin
supabase functions deploy whatsapp-send
supabase functions deploy whatsapp-webhook --no-verify-jwt
```

`public-enquiry` and `whatsapp-webhook` take no Supabase login. The public site sends a plain JSON POST, and Meta signs its webhooks. `config.toml` records the same settings.

### Secrets (names only, see `.env.example`)

Set them under **Edge Functions > Secrets**, or with `supabase secrets set NAME=value`:

| Secret | Needed for | Description |
|---|---|---|
| `ALLOWED_ORIGINS` | all browser calls | Comma-separated exact origins, e.g. `https://abhee7.github.io,http://localhost:5173`. CORS headers are returned only for these. The invite `redirect_to` must be on one of them. |
| `ENQUIRY_IP_SALT` | public-enquiry | Random 32+ character secret used to salt the SHA-256 hashes of IP addresses and phone numbers for rate limiting. Raw IPs are never stored. |
| `TURNSTILE_SECRET` | public-enquiry (optional) | Cloudflare Turnstile secret key. While empty, Turnstile is skipped (awaiting configuration, noted in the function log only). |
| `WHATSAPP_TOKEN` | whatsapp-send | Permanent access token of the WhatsApp Business system user. |
| `WHATSAPP_PHONE_NUMBER_ID` | whatsapp-send | Phone-number ID from WhatsApp Manager. |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | whatsapp-webhook | Any random string. Enter the same value in the Meta webhook settings. |
| `WHATSAPP_APP_SECRET` | whatsapp-webhook | Meta app secret, used to verify `X-Hub-Signature-256`. |
| `WHATSAPP_GRAPH_VERSION` | whatsapp-send (optional) | Graph API version. Default `v21.0`. |
| `WHATSAPP_DISPATCH_SECRET` | whatsapp-send (optional) | Shared secret for the scheduled dispatcher (section 9). |

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically.

### public-enquiry contract

`POST https://<ref>.supabase.co/functions/v1/public-enquiry`, `Content-Type: application/json`, no auth header.

Body fields:

- `full_name` (2–80 characters)
- `phone` (10 digits matching `^[6-9]\d{9}$` after stripping spaces and a leading +91, 91 or 0)
- `email?`
- `age?` (1–110) or `date_of_birth?` (`YYYY-MM-DD`)
- `gender?` (`female|male|other|prefer_not_to_say`)
- `concern` (1–200)
- `service`: one of the 15 service names exactly; default "General Skin Consultation"
- `preferred_date`: today to +90 days, not a Sunday, in Asia/Kolkata
- `preferred_time`: `11 AM – 1 PM`, `1 PM – 4 PM`, `4 PM – 7 PM`, `7 PM – 9 PM` or `Any time` (en dashes)
- `message?` (≤500), `consent: true`, `heard_via?` (≤60), `page?` (≤80)
- `website`: honeypot, must be empty
- `rendered_at`: milliseconds since epoch. The request is rejected if submitted less than 3 s after render or more than 2 h after.
- `turnstile_token?`

Responses:

- `200 {enquiry_ref}`
- `400 {error, fields?}`
- `403` (origin not allowed)
- `405`, `413`, `415`
- `429 {error}`: at most 5 per hour per IP and 3 per 24 h per phone

If the honeypot is filled, the function answers `200` with a random reference and stores nothing. The function never returns stored data. Requests are always created as `status = appointment_requested` and are **never auto-confirmed**.

## 8. WhatsApp (optional, "awaiting configuration" until set up)

Until the four WhatsApp secrets are set, every message is queued with status **`awaiting_configuration`**. The app shows a banner and offers **Open in WhatsApp** (`wa.me`). When staff confirm, the message is marked `sent_manually`. Nothing is ever shown as sent unless Meta accepted it.

To go live:

1. In Meta Business Manager, create a WhatsApp Business app and register the clinic's number.
2. Create and get approval for message templates matching the keys in **message_templates**. Set each template's `wa_template_name`, and put `wa_variables` in the template's `{{1}}`, `{{2}}`… order. The seed lists sensible variable orders.
3. Set the secrets above and deploy the functions.
4. Webhook: callback URL `https://<ref>.supabase.co/functions/v1/whatsapp-webhook`, verify token = `WHATSAPP_WEBHOOK_VERIFY_TOKEN`. Subscribe to `messages`.
5. Send one message from the app. On success `clinic_settings.whatsapp_status` becomes `configured`.

How sending works:

- `whatsapp-send` accepts a message in status `queued`, `awaiting_configuration` or `failed`.
- **Retrying a failed message reuses the same row**: `attempts` goes up by one and `last_attempt_at` is set.
- Messages queued automatically (by triggers or the reminder job) are **not** sent by themselves. Staff send them from the app, unless the optional dispatcher in section 9 is set up. That dispatcher sends only `queued` rows, up to 25 per run; failed rows wait for a manual retry.

## 9. Scheduled jobs (pg_cron)

Migration 13 schedules these jobs when pg_cron is enabled:

| Job | Schedule (UTC) | IST | Does |
|---|---|---|---|
| `apex-appointment-reminders` | `30 12 * * *` | 18:00 daily | queues `appointment_reminder` for tomorrow's confirmed appointments (once each) |
| `apex-daily-maintenance` | `30 21 * * *` | 03:00 daily | purges unconverted website enquiries older than `clinic_settings.enquiry_retention_days` (default 180), with their queued messages and audit copies; deletes rate-limit rows older than 24 h; marks expired packages |

Check them with `select jobname, schedule from cron.job;`. If pg_cron was not enabled when migration 13 ran, enable it and then run:

```sql
select cron.schedule('apex-appointment-reminders', '30 12 * * *', 'select public.queue_appointment_reminders()');
select cron.schedule('apex-daily-maintenance',     '30 21 * * *', 'select public.run_daily_maintenance()');
```

**Optional automatic sending of queued WhatsApp messages** (needs `pg_net` and Vault). Store `apex_project_url`, `apex_anon_key` and `apex_dispatch_secret` in **Vault** (the last one equals the `WHATSAPP_DISPATCH_SECRET` secret), then:

```sql
select cron.schedule('apex-whatsapp-dispatch', '*/5 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'apex_project_url') || '/functions/v1/whatsapp-send',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'apex_anon_key'),
      'x-dispatch-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'apex_dispatch_secret')),
    body := '{"action":"dispatch"}'::jsonb)
$$);
```

Without it, staff send queued messages from the app. Each send calls `whatsapp-send`.

### Realtime

Migration 14 adds `leads`, `appointments`, `lead_activities`, `invoices`, `payments` and `notifications` to the `supabase_realtime` publication, so the admin app can refresh lists live with `supabase.channel(...).on('postgres_changes', ...)`.

- Realtime applies RLS to each subscriber, so a user only receives changes to rows they are allowed to read. For example, receptionists never receive consultation data, which is not published at all.
- The migration does nothing if the publication does not exist, and it skips tables that are already members.
- Check the result under **Database > Publications**, or with `select tablename from pg_publication_tables where pubname = 'supabase_realtime';`.

## 10. Backups, retention and exports

- **Backups:** Supabase takes daily backups on paid plans. **Enable Point-in-Time Recovery** (Project Settings > Add-ons) for clinical and billing data. Practise a restore into a new project once.
- **Exports:** `pg_dump` with the database connection string (Project Settings > Database), or CSV export from the app's reports.
- **Retention:** clinical records are never hard-deleted by the app. Patients become `inactive` or `merged`. Unconverted **website** enquiries are purged after `enquiry_retention_days` (default 180, range 30–3650). Change it with `update public.clinic_settings set enquiry_retention_days = 365;`.
- **Compliance:** these are technical controls only. The clinic should review its obligations under India's DPDP Act 2023 and medical-records rules, and its consent wording.

## 11. Security model (summary)

- RLS is enabled on **every** table, and default is deny. The `anon` role has **no** privileges on any table, view, sequence or function in `public`. Public enquiries go only through `public-enquiry`.
- Role helpers `auth_role()`, `is_admin()`, `is_clinical()`, `is_front_desk()` are SECURITY DEFINER and resolve to "no access" for inactive staff.
- Every function pins `search_path = ''`. SECURITY DEFINER functions check the caller's role first. No SQL is built from user input.
- Generic audit trigger: actor, role, table, row, action and changed columns (old/new) on staff, settings, leave, patients, documents, leads, appointments, consultations, addenda, prescriptions, prescription items, invoices, items, payments, refunds, patient packages, package sessions and stock movements. `log_access()` records reads of clinical records. The audit log is append-only.
- Immutability:
  - finalised consultations are locked (use addenda);
  - finalised prescriptions can only be voided (and reissued as a new version);
  - issued invoices change only through payments, refunds or an admin void;
  - payments, refunds, stock movements, addenda and status history are append-only.
- Derived values cannot be forged: invoice totals, status and amounts paid; package `sessions_used`; human numbers (`PT-`, `LD-`, `AP-`, `RX-`, `APX/2026-27/0001`); author and actor columns.

Interpretations of the permission matrix where the design is silent:

- Every staff member can read clinic configuration (hours, holidays, services, templates, availability, leave), because scheduling and printing need it. Only owner/admin can change it.
- The `staff` table returns your own row (owner/admin see all). Everyone sees names, roles and tones through the `staff_directory` view.
- Dermatologists read all consultations and prescriptions (continuity of care) but write only their own.
- Document categories `consent` and `id_proof` are non-clinical. `lab_report`, `referral` and `other` are clinical.
- The package catalogue is owner/admin. Receptionists sell packages and record sessions. Extending, resizing or cancelling a package is owner/admin only.
- Notifications are visible to owner, admin, receptionist and dermatologist (not `staff`).
- Lead deletion is owner/admin only. Receptionists archive instead (`archived_at`).

## 12. API contract (RPC)

All RPCs are called with `supabase.rpc(name, args)`. They run with the caller's rights unless noted. Business errors return a `PostgrestError` whose `hint` is a stable machine code. The full list is `DbErrorHint` in `apex-admin/src/data/db.ts`.

Other error codes:

- double-booking: `code = 23P01`
- duplicate phone on convert: `code = AP409`, hint `duplicate_phone`
- rate limit: `code = AP429`

| Function | Notes |
|---|---|
| `convert_lead(p_lead_id, p_patient_id?, p_create_new?) → uuid` | Links or creates a patient. Same phone + same name links; same phone + different name raises `duplicate_phone`. |
| `confirm_appointment_request(p_lead_id, p_dermatologist_id, p_starts_at, p_ends_at?, p_type?, p_service_id?, p_fee?, p_patient_id?, p_create_new_patient?, p_notes?) → uuid` | One transaction: patient + confirmed appointment + lead `appointment_scheduled` |
| `propose_appointment_time(p_lead_id, p_starts_at, p_dermatologist_id?, p_message?)` | Validates the slot and records the proposal |
| `reject_appointment_request(p_lead_id, p_reason)` | Lead becomes `lost` with the reason |
| `set_appointment_status(p_appointment_id, p_status, p_reason?) → appointments` | Legal transitions only. Cancel and reject need a reason. |
| `reschedule_appointment(p_appointment_id, p_starts_at, p_ends_at?, p_dermatologist_id?, p_reason?) → appointments` | |
| `available_slots(p_date, p_dermatologist_id, p_duration_min?) → {starts_at, ends_at}[]` | |
| `patient_duplicate_candidates() → {phone_e164, patient_ids, full_names, patient_count}[]` | |
| `merge_patients(p_keep_id, p_merge_id)` | Owner/admin, SECURITY DEFINER |
| `finalise_consultation(p_consultation_id) → consultations` | |
| `finalise_prescription(p_prescription_id) → prescriptions` | Assigns the `RX-` number |
| `void_prescription(p_prescription_id, p_reason, p_create_replacement?) → uuid` | |
| `log_access(p_table, p_row_id, p_purpose?)` | SECURITY DEFINER |
| `issue_invoice(p_invoice_id) → invoices` | In the same transaction, deducts every `product` line's quantity from stock, earliest-expiring unexpired batch first. It writes `sale` movements linked to the line. If stock is short, the whole issue rolls back with hint `insufficient_stock`. It never deducts a line twice. |
| `void_invoice(p_invoice_id, p_reason) → invoices` | Owner/admin; refused while money is held (refund first, hint `invoice_has_payments`). Voiding an issued invoice returns the sold stock to the same batches (`return` movements) and cancels the patient packages sold on it (open visits linked to them are unlinked). A refund alone moves no stock. |
| `record_payment(p_invoice_id, p_amount, p_method, p_reference?, p_received_at?) → payments` | |
| `refund_payment(p_payment_id, p_amount, p_reason, p_method?) → refunds` | Owner/admin |
| `sell_package(p_patient_id, p_package_id, p_invoice_id?) → {patient_package_id, invoice_id}[]` | Deleting the draft invoice, or just its package line, releases the unused patient package; if a session was already used the delete is refused (hint `package_in_use`). A package can only be linked to a visit on or before its expiry date (hint `package_expired`). |
| `record_stock_movement(p_item_id, p_qty, p_reason, p_batch_id?, p_note?, p_appointment_id?, p_invoice_item_id?) → stock_movements[]` | First-expiry-first-out when no batch is given |
| `receive_stock(p_item_id, p_batch_no, p_qty, p_unit_cost?, p_expiry_date?, p_supplier_id?, p_received_on?, p_note?) → uuid` | Owner/admin |
| `queue_notification(p_template_key, p_patient_id?, p_lead_id?, p_appointment_id?, p_variables?, p_to_phone?) → uuid` | SECURITY DEFINER, role-checked |
| `log_lead_event(p_lead_id, p_body)` | |
| `update_my_profile(p_full_name, p_phone?) → staff` | Any active staff member can change their own name and phone, nothing else. SECURITY DEFINER, audited. |
| `staff_auth_status() → {staff_id, invited_at, email_confirmed_at, last_sign_in_at}[]` | Owner/admin only, SECURITY DEFINER. A pending invite has `invited_at` set and `last_sign_in_at` null. |
| `report_overview(p_from, p_to) → jsonb` | KPIs, each `{value, previous, change_pct}`. `previous` and `change_pct` are null when the prior period has no data. Also returns `cancelled_appointments`, `todays_revenue` (compared with yesterday) and `series.{revenue, completed, new_patients}`, with one `{date, value}` point per day. |
| `report_revenue(p_from, p_to, p_group_by = day\|month\|service\|dermatologist\|payment_method)` | |
| `report_collections(p_date)` | |
| `report_appointments(p_from, p_to)` | |
| `report_leads(p_from, p_to)` | |
| `report_packages(p_from, p_to)` | |
| `report_inventory(p_from, p_to)` | |
| `report_outstanding(p_as_of?)` | |
| `report_staff_activity(p_from, p_to)` | Data comes from the audit log, so only owner/admin get rows |
| `bootstrap_owner(p_email, p_full_name?)` | **SQL editor only** |
| `create_website_enquiry(...)` | **service role only** (`public-enquiry`) |

Views (all `security_invoker`):

- `staff_directory`
- `stock_on_hand`
- `inventory_low_stock`

## 13. Running the tests

Requirements: Node 22.6+ (no Docker, no Supabase CLI).

```bash
cd supabase
npm install
npm test            # all tests
npm run test:db     # database tests (PGlite)
npm run test:unit   # enquiry validation, CORS and WhatsApp helpers
```

The database tests boot an embedded Postgres (PGlite 0.6.0 with `btree_gist` and `pgcrypto`). The harness adds stand-ins for the parts of Supabase the migrations depend on: the roles, Supabase's default grants, `auth.users`/`auth.uid()`/`auth.jwt()`, and `storage.buckets`/`storage.objects`/`storage.foldername()`. It applies every migration and the seed, then acts as each staff role through `set role authenticated` with JWT claims. Workarounds exist only in the harness:

- pg_cron is unavailable in PGlite, so only the scheduling block is skipped. The job functions are tested.
- The real Storage API and Auth server are not exercised. The storage *policies* are tested directly against `storage.objects`.
- PGlite has a single connection. Double-booking is verified through the exclusion constraint, which is what serialises real concurrent bookings.
