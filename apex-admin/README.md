# APEX Speciality Clinic: clinic management system

The staff application for a single-location dermatology clinic. It covers enquiries and leads, appointment requests and scheduling, patients and documents, consultations, digital prescriptions, billing and payments, treatment packages, inventory, WhatsApp notifications, reports, staff management and settings.

- **Frontend:** this folder, a React 18 + TypeScript SPA (Vite 6, Tailwind v4, TanStack Query, react-hook-form + zod, Recharts, Lucide). It is built into `../apex-clinic/admin/` and served as static files (GitHub Pages works).
- **Backend:** Supabase (Postgres with Row Level Security, Auth, Storage, Edge Functions) in `../supabase/`. See `../supabase/README.md` for setup.
- **Design and permissions:** `../docs/production-design.md`.

The app holds no data of its own. Everything is read from and written to the clinic's Supabase project, and access is enforced by the database for each staff role. Without configuration the app shows a setup screen; it never falls back to sample data.

## Configure

Create `apex-admin/.env.local`. It is git-ignored; `.env.example` lists the variables.

```
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon public key>
```

Only these two public values belong here. The service-role key, WhatsApp tokens and every other secret are Supabase Edge Function secrets and must never appear in this folder.

## Develop

```bash
cd apex-admin
npm install
npm run dev        # http://localhost:5173 (talks to the Supabase project in .env.local)
npm run typecheck
npm run build      # type-checks, then writes ../apex-clinic/admin (commit this for GitHub Pages)
```

## Structure

```
src/
  auth.tsx                 Supabase Auth session, staff profile/role, invite + recovery links, idle sign-out
  lib/supabase.ts          client (anon key only) and error mapping
  lib/permissions.ts       role → area/action rules (mirrors the RLS matrix; UI only)
  data/db.ts               typed database contract (tables, enums, RPCs, report types)
  data/api/*.ts            TanStack Query hooks per module
  features/*               cross-page UI (booking, patients, clinical, billing, notifications)
  pages/*                  one folder per area; a page appears in the app only when its file exists
  components/ui, layout    design system and app shell
```
