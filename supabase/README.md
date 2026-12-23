# APEX Speciality Clinic: Supabase backend

Everything the clinic system stores lives here: the Postgres schema with row-level security, the Edge Functions, and the tests. The admin app (`apex-clinic/admin/`) and the public site (`apex-clinic/`) are static files on GitHub Pages. They hold only the project URL and the **anon key**, which are public by design. Every rule is enforced in the database and in the Edge Functions.

The approved design is [`docs/production-design.md`](../docs/production-design.md).

```
supabase/
  migrations/                 run in filename order (0100 ... 1500)
  seed-config.sql             clinic configuration only (settings, 15 services, 7 message templates)
  functions/
    public-enquiry/           website booking form -> lead (no login)
    staff-admin/              invite staff, change role, deactivate / reactivate
    whatsapp-send/            send a queued WhatsApp message (Cloud API)
    whatsapp-webhook/         delivery/read receipts from Meta
    document-url/             logged, 60-second download links for patient documents
    _shared/                  CORS, clients, enquiry validation, client IP / Turnstile, WhatsApp helpers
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
| 15 | `20261217001400_privileges.sql` | function execute privileges (must come after every migration that creates functions) |
| 16 | `20261217001500_enquiry_kind.sql` | `leads.enquiry_kind` (`appointment` / `question`) and the new `create_website_enquiry` (only replaces an existing function; restates its grants) |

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
- **Upload**: owner/admin and dermatologists can upload every category. Receptionists can upload only `consent` and `id_proof`. The `staff` role has no access.
- **Download**: always through the Edge Function **`document-url`**. It checks that the caller may read the `patient_documents` row (under RLS), writes the access log on the server, and returns a signed URL valid for 60 seconds. Only the clinic **owner** can also read objects directly. Nobody else can create signed URLs themselves.
- **Delete**: staff remove a document with `delete_patient_document()`, which is a soft delete (`deleted_at`). After that the document is visible to owner/admin only. Only the **owner** can hard-delete the record or the file.
- Files cannot be overwritten.
- Failed-upload clean-up: the person who uploaded a file can read and delete it themselves, but only within 24 hours and only while no `patient_documents` row references its path. This covers an orphan left when saving the metadata failed.
- MFA: owner, admin and dermatologist sessions must be `aal2` to touch this bucket (section 5).

## 5. Authentication settings (dashboard)

**Authentication > Sign In / Providers > Email**

- **Allow new users to sign up: OFF** (staff are invite-only).
- Confirm email: ON.
- Minimum password length: **10**. Password requirements: lowercase, uppercase letters and digits.

**Authentication > URL Configuration** (pilot hosting: GitHub Pages)

- **Site URL:** `https://abhee7.github.io/apex-clinic-dashboard/apex-clinic/admin/`
- **Redirect URLs:** add the same URL (and `http://localhost:5173/` for local development).

> **Accepted pilot risk: shared origin.** `abhee7.github.io` is a shared GitHub Pages origin. The staff session (access and refresh token in browser storage) can be read by any script served from that origin, including other repositories' pages under `abhee7.github.io`.
> The owner accepted this for the pilot. To limit it:
> - publish nothing else on that account's Pages;
> - keep MFA on;
> - keep the idle sign-out on.
>
> **Before scaling**, move the admin app to its own origin (for example `admin.<clinic-domain>` on any static host). Then update Site URL, Redirect URLs and `ALLOWED_ORIGINS`.

**Authentication > Multi-Factor (TOTP): enable.** While `clinic_settings.require_mfa` is `true` (the default), every owner, admin and dermatologist must enrol an authenticator app and sign in to `aal2`.
- Restrictive RLS policies on all patient, clinical, billing, notification and audit tables, and on the documents bucket, return nothing to an `aal1` session of those roles.
- Clinical RPCs (`open_consultation`, `merge_patients`, `erase_lead`, and others) fail with hint `mfa_required`.
- `staff`, `staff_directory` and `clinic_settings` stay readable at `aal1`, so the app can send people to enrolment.
- Receptionist and staff accounts are not gated.
- To switch the requirement off: `update public.clinic_settings set require_mfa = false;`. This is not recommended.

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

> If the owner also sees patients, give them a separate **dermatologist** account for clinical work. Owner and admin read consultations and prescriptions only through `open_consultation()` / `open_prescription()`, which log every read. By design they cannot write clinical records. Granting or removing the owner or admin role, and deactivating an admin, is owner-only.

## 7. Edge Functions

Install the Supabase CLI (<https://supabase.com/docs/guides/cli>), then from the repository root:

```bash
supabase link --project-ref <your-project-ref>
supabase functions deploy public-enquiry --no-verify-jwt
supabase functions deploy staff-admin
supabase functions deploy whatsapp-send
supabase functions deploy whatsapp-webhook --no-verify-jwt
supabase functions deploy document-url
```

`public-enquiry` and `whatsapp-webhook` take no Supabase login. The public site sends a plain JSON POST, and Meta signs its webhooks. `config.toml` records the same settings.

### Secrets (names only, see `.env.example`)

Set them under **Edge Functions > Secrets**, or with `supabase secrets set NAME=value`:

| Secret | Needed for | Description |
|---|---|---|
| `ALLOWED_ORIGINS` | all browser calls | Comma-separated exact origins. Pilot: `https://abhee7.github.io` (origin only, no path), plus `http://localhost:5173` for development. CORS headers are returned only for these. The invite `redirect_to` (the exact admin URL `https://abhee7.github.io/apex-clinic-dashboard/apex-clinic/admin/`) must be on one of them. |
| `ENQUIRY_IP_SALT` | public-enquiry | Random 32+ character secret used to salt the SHA-256 hashes of IP addresses and phone numbers for rate limiting. Raw IPs are never stored. |
| `TURNSTILE_SECRET` | public-enquiry (**required**) | Cloudflare Turnstile secret key. Without it the endpoint answers `503` and accepts no enquiries. |
| `ALLOWED_TURNSTILE_HOSTNAMES` | public-enquiry | Hostnames where a token may be solved (comma-separated, e.g. `abhee7.github.io`). Default: the hostnames of `ALLOWED_ORIGINS`. Tokens solved elsewhere are rejected. |
| `ENQUIRY_ALLOW_NO_TURNSTILE` | public-enquiry (**development only**) | `true` accepts enquiries without Turnstile. Never set it on the production project. |
| `ENQUIRY_CONSENT_VERSION` | public-enquiry (optional) | Label of the privacy notice version shown on the form, e.g. `privacy-2026-12`. It is stored with the consent on the lead and the patient. |
| `WHATSAPP_TOKEN` | whatsapp-send | Permanent access token of the WhatsApp Business system user. |
| `WHATSAPP_PHONE_NUMBER_ID` | whatsapp-send | Phone-number ID from WhatsApp Manager. |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | whatsapp-webhook | Any random string. Enter the same value in the Meta webhook settings. |
| `WHATSAPP_APP_SECRET` | whatsapp-webhook | Meta app secret, used to verify `X-Hub-Signature-256`. |
| `WHATSAPP_GRAPH_VERSION` | whatsapp-send (optional) | Graph API version. Default `v21.0`. |
| `WHATSAPP_DISPATCH_SECRET` | whatsapp-send (optional) | Shared secret for the scheduled dispatcher (section 9). |

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically.

### public-enquiry contract

`POST https://<ref>.supabase.co/functions/v1/public-enquiry`, `Content-Type: application/json`, no auth header.

Body fields (`kind` = `"appointment"` (default when missing, as sent by the existing apex-clinic form) or `"question"` (general contact-form question)):

- `kind?`: `appointment` | `question`; anything else is a `400` on `fields.kind`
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
- `turnstile_token` (required in production)

The list above is for `kind = "appointment"`. For `kind = "question"` the shared fields (`full_name`, `phone`, `email?`, `consent`, `page?`, `heard_via?`, `website`, `rendered_at`, `turnstile_token`) are the same, `message` (1–500 after trimming) is **required**, `concern?` (≤200) is an optional subject, and `service`, `preferred_date`, `preferred_time`, `age`, `date_of_birth`, `gender` are ignored. Rate limits are shared by both kinds.

Responses:

- `200 {enquiry_ref}`
- `400 {error, fields?}` (including a failed Turnstile check)
- `403` (origin not allowed)
- `405`, `413`, `415`
- `429 {error}`: at most 5 per hour per IP, 3 per 24 h per phone, and `clinic_settings.enquiry_hourly_cap` (default 30) website enquiries per hour for the whole clinic
- `503 {error}`: Turnstile not configured

If the honeypot is filled, the function answers `200` with a random reference and stores nothing. The function never returns stored data. Appointment requests are created as `status = appointment_requested`, `enquiry_kind = appointment` and are **never auto-confirmed**. Questions are created as `status = new`, `enquiry_kind = question`, with no service, preferred date or time; they appear in Leads (with a "Question" badge), never in the appointment-request queue (a check constraint keeps questions out of `appointment_requested`), and staff book them directly.

**Nothing is sent to the submitted number automatically.** The number is unverified, so after reviewing the request, staff send the `request_received` acknowledgement from the requests queue with `queue_notification(..., p_lead_id)`. The optional dispatcher never sends `request_received`.

#### Verifying the client IP

Rate limits key on `cf-connecting-ip` when present, otherwise on the **last** `x-forwarded-for` hop, which is the address added by the proxy in front of the function. Earlier hops are supplied by the client and are ignored.

To check the setup on your project:
1. Deploy the function and temporarily add `console.log(req.headers.get('x-forwarded-for'), req.headers.get('cf-connecting-ip'))`.
2. Submit the form from a phone on mobile data.
3. In **Edge Functions > Logs**, confirm that the value used matches the phone's public IP (for example from a "what is my IP" page).
4. Remove the log line.

If Supabase's proxy chain changes and the last hop becomes an internal address, every visitor shares one IP bucket. That fails safe: the limits get tighter, never looser. In that case, adjust `clientIpFrom` in `functions/_shared/net.ts`.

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
- Messages queued automatically (by triggers or the reminder job) are **not** sent by themselves. Staff send them from the app, unless the optional dispatcher in section 9 is set up. That dispatcher sends only `queued` rows, up to 25 per run, and **never** `request_received`. Failed rows wait for a manual retry.
- `queue_notification` limits:
  - a non-admin may message only the patient's own phone or alt phone, or the lead's phone (hint `recipient_not_allowed`);
  - extra variables may only *add* keys matching `^[a-z_]{1,40}$`, with values capped at 200 characters; record-derived values always win;
  - each staff member can queue at most 60 messages per hour (`AP429`).
- `whatsapp-send` only sends a message the caller can see under RLS, which includes the MFA gate.

## 9. Scheduled jobs (pg_cron)

Migration 13 schedules these jobs when pg_cron is enabled:

| Job | Schedule (UTC) | IST | Does |
|---|---|---|---|
| `apex-appointment-reminders` | `30 12 * * *` | 18:00 daily | queues `appointment_reminder` for tomorrow's confirmed appointments (once each) |
| `apex-daily-maintenance` | `30 21 * * *` | 03:00 daily | purges unconverted enquiries of **any source** older than `clinic_settings.enquiry_retention_days` (default 180), with their activities, patient-less messages and audit copies; deletes rate-limit rows older than 24 h; marks expired packages |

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
- **Exports:** `pg_dump` with the database connection string (Project Settings > Database), or CSV export from the app's reports. The app calls `log_export(kind, rows, filters)` for every export. This writes an `EXPORT` audit row that stores the filter **keys** only, never the values.
- **Retention:**
  - Clinical records are never hard-deleted by the app; patients become `inactive` or `merged`.
  - Unconverted enquiries from **every source** (website, phone, walk-in, …) are purged after `enquiry_retention_days` (default 180, range 30–3650). Change it with `update public.clinic_settings set enquiry_retention_days = 365;`.
- **Erasure:** owner/admin can erase a single enquiry on request with `erase_lead(id)`. It removes the lead, its activities, its messages that are not tied to a patient, and every audit copy of them. A single `ERASE` audit row with no personal data is left behind.
- **The audit log is not permanent.** It is append-only for everyone, with no update, delete or truncate. The exception is the retention purge and `erase_lead`, which delete the audit rows that copy a purged or erased enquiry's data, so personal data does not outlive its retention period. Audit rows for patients, clinical records and money are kept.
- **Consent:** patients carry `consent_at`, `consent_version` and `consent_channel`. They are copied from the enquiry when it is converted or confirmed (`ENQUIRY_CONSENT_VERSION` labels the website notice version). The front desk records them for walk-ins.
- **Compliance:** these are technical controls only. The clinic should review its obligations under India's DPDP Act 2023 and medical-records rules, and its consent wording.

## 11. Security model (summary)

- RLS is enabled on **every** table, and default is deny. The `anon` role has **no** privileges on any table, view, sequence or function in `public`. Public enquiries go only through `public-enquiry`.
- Role helpers `auth_role()`, `is_admin()`, `is_clinical()`, `is_front_desk()` are SECURITY DEFINER and resolve to "no access" for inactive staff.
- Every function pins `search_path = ''`. SECURITY DEFINER functions check the caller's role first. No SQL is built from user input.
- **Audit trigger.** A generic audit trigger records actor, role, table, row, action and changed columns (old/new) on these tables:
  - staff, settings, leave, availability, holidays, services, packages, message templates;
  - patients, documents, leads, lead activities, appointments;
  - consultations, addenda, prescriptions, prescription items;
  - invoices, items, payments, refunds, patient packages, package sessions, stock movements, notifications.
- **Read logging.** Reads of clinical records are logged on the server:
  - `open_consultation()` / `open_prescription()` for owner/admin;
  - the `document-url` function for documents;
  - `log_access()`, which only logs rows the caller can actually read.
- **Audit log protection.** The audit log is append-only. Nobody has UPDATE, DELETE or TRUNCATE on it, including the service role, and a trigger blocks TRUNCATE. The only deletions are retention and erasure (section 10).
- **MFA.** Restrictive RLS policies require an `aal2` session for owner, admin and dermatologist on every PHI table and on the documents bucket (`clinic_settings.require_mfa`).
- **Pilot hosting.** The admin app runs on the shared `abhee7.github.io` origin, which is an accepted pilot risk (section 5). Move it to its own origin before scaling.
- Immutability:
  - finalised consultations are locked (use addenda);
  - finalised prescriptions can only be voided (and reissued as a new version);
  - issued invoices change only through payments, refunds or an admin void;
  - payments, refunds, stock movements, addenda and status history are append-only.
- Derived values cannot be forged: invoice totals, status and amounts paid; package `sessions_used`; human numbers (`PT-`, `LD-`, `AP-`, `RX-`, `APX/2026-27/0001`); author and actor columns.

Interpretations of the permission matrix where the design is silent:

- Every staff member can read clinic configuration (hours, holidays, services, templates, availability, leave), because scheduling and printing need it. Only owner/admin can change it.
- The `staff` table returns your own row (owner/admin see all). Everyone sees names, roles and tones through the `staff_directory` view.
- Dermatologists read all consultations and prescriptions (continuity of care) but write only their own. A consultation can only be opened by the dermatologist the appointment is booked with.
- Owner/admin have **no direct SELECT** on consultations, addenda, prescriptions or prescription items. They use `open_consultation()` / `open_prescription()`, which log first. Receptionists keep direct read access to finalised prescriptions.
- Patient packages are created through `sell_package()`. Direct inserts are owner/admin only.
- Non-admins can only record payments dated today (hint `payment_date_not_today`).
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
| `log_access(p_table, p_row_id, p_purpose?)` | SECURITY DEFINER. Logs only rows the caller can read (else hint `not_found`). |
| `open_consultation(p_id, p_purpose?) → {consultation, addenda[]}` | Owner/admin/dermatologist. Logs `ACCESS` first; needs MFA. |
| `open_prescription(p_id, p_purpose?) → {prescription, items[]}` | Owner/admin/dermatologist; receptionist for finalised prescriptions only. Logs `ACCESS` first. |
| `list_consultation_index(p_patient_id?, p_status?, p_from?, p_to?, p_limit=50, p_offset=0)` | Owner/admin/dermatologist with MFA. Metadata only: patient name and number, status, dates, `has_addenda`, `total_count`. No clinical text. |
| `list_prescription_index(same filters)` | Owner/admin/dermatologist with MFA. Metadata only: `rx_no`, status, dates, `item_count`, `total_count`. No medicines or diagnosis. |
| `delete_patient_document(p_id)` | Soft delete. Owner/admin/dermatologist; receptionist for `consent`/`id_proof` only. |
| `log_export(p_kind, p_rows, p_filters?)` | Owner/admin. `EXPORT` audit row with filter keys only. |
| `erase_lead(p_lead_id)` | Owner/admin with MFA. Erases the enquiry and its audit copies, leaving one `ERASE` row. |
| `mfa_ok() → boolean` | Whether this session meets the MFA rule |
| `issue_invoice(p_invoice_id) → invoices` | In the same transaction, deducts every `product` line's quantity from stock, earliest-expiring unexpired batch first. It writes `sale` movements linked to the line. If stock is short, the whole issue rolls back with hint `insufficient_stock`. It never deducts a line twice. |
| `void_invoice(p_invoice_id, p_reason) → invoices` | Owner/admin; refused while money is held (refund first, hint `invoice_has_payments`). Voiding an issued invoice returns the sold stock to the same batches (`return` movements) and cancels the patient packages sold on it (open visits linked to them are unlinked). A refund alone moves no stock. |
| `record_payment(p_invoice_id, p_amount, p_method, p_reference?, p_received_at?) → payments` | |
| `refund_payment(p_payment_id, p_amount, p_reason, p_method?) → refunds` | Owner/admin |
| `sell_package(p_patient_id, p_package_id, p_invoice_id?) → {patient_package_id, invoice_id}[]` | Deleting the draft invoice, or just its package line, releases the unused patient package; if a session was already used the delete is refused (hint `package_in_use`). A package can only be linked to a visit on or before its expiry date (hint `package_expired`). |
| `record_stock_movement(p_item_id, p_qty, p_reason, p_batch_id?, p_note?, p_appointment_id?, p_invoice_item_id?) → stock_movements[]` | First-expiry-first-out when no batch is given |
| `receive_stock(p_item_id, p_batch_no, p_qty, p_unit_cost?, p_expiry_date?, p_supplier_id?, p_received_on?, p_note?) → uuid` | Owner/admin |
| `queue_notification(p_template_key, p_patient_id?, p_lead_id?, p_appointment_id?, p_variables?, p_to_phone?) → uuid` | SECURITY DEFINER, role-checked. Recipient, variable and rate limits are listed in section 8. |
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

Edge Functions called by the app:

- `staff-admin`: invite, set_role, deactivate, reactivate. Owner/admin with MFA; owner/admin roles are owner-only.
- `whatsapp-send`: `{notification_id}` or `{action: "status"}`.
- `document-url`: `{document_id, purpose?}` returns `{url, expires_in: 60, file_name, mime}`.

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
npm run test:unit   # enquiry validation, CORS, client IP / Turnstile / byte cap, WhatsApp helpers
```

MFA is simulated through the JWT `aal` claim. The harness signs in as `aal2` by default, and the tests pass `{ aal: 'aal1' }` to check the gate.

The database tests boot an embedded Postgres (PGlite 0.6.0 with `btree_gist` and `pgcrypto`). The harness adds stand-ins for the parts of Supabase the migrations depend on: the roles, Supabase's default grants, `auth.users`/`auth.uid()`/`auth.jwt()`, and `storage.buckets`/`storage.objects`/`storage.foldername()`. It applies every migration and the seed, then acts as each staff role through `set role authenticated` with JWT claims. Workarounds exist only in the harness:

- pg_cron is unavailable in PGlite, so only the scheduling block is skipped. The job functions are tested.
- The real Storage API and Auth server are not exercised. The storage *policies* are tested directly against `storage.objects`.
- PGlite has a single connection. Double-booking is verified through the exclusion constraint, which is what serialises real concurrent bookings.
