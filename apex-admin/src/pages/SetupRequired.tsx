import { Database, KeyRound, Server, ShieldCheck } from "lucide-react";
import { LogoLockup } from "@/components/layout/Logo";

/**
 * Shown when the build has no Supabase configuration. The app never falls back to sample data:
 * without a database it can't do anything useful, so it says exactly what's missing.
 */
export default function SetupRequired() {
  const steps = [
    { icon: Database, title: "Create the Supabase project", text: "At supabase.com, region Mumbai (ap-south-1). Run the SQL migrations in supabase/migrations, then supabase/seed-config.sql." },
    { icon: KeyRound, title: "Add the public keys to the build", text: "Create apex-admin/.env.local with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (Project Settings → API), then run npm run build." },
    { icon: Server, title: "Deploy the Edge Functions", text: "public-enquiry, staff-admin, whatsapp-send and whatsapp-webhook. Secrets are set in Supabase, never in this app." },
    { icon: ShieldCheck, title: "Create the owner account", text: "In Supabase → Authentication → Users, use “Add user” for the owner's email, then run select bootstrap_owner('you@clinic.in'); once in the SQL editor. Invite everyone else from Staff Management." },
  ];
  return (
    <div className="min-h-dvh bg-canvas px-6 py-12 sm:py-20">
      <div className="mx-auto max-w-2xl">
        <LogoLockup dark={false} />
        <h1 className="mt-10 font-display text-[32px] font-[500] leading-tight tracking-[-0.02em] text-ink-950">Connect the clinic database</h1>
        <p className="mt-3 max-w-xl text-[14.5px] leading-relaxed text-ink-500">
          This build of the APEX workspace isn't connected to a database yet, so there is nothing to show. Patient data is never stored in the browser. Complete these steps, described in full in <code className="rounded bg-muted px-1 py-0.5 text-[13px]">supabase/README.md</code>:
        </p>
        <ol className="mt-8 space-y-3">
          {steps.map(({ icon: Icon, title, text }, i) => (
            <li key={title} className="flex gap-4 rounded-2xl bg-white p-5 shadow-card">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-100">
                <Icon size={17} />
              </span>
              <span>
                <span className="block text-[14px] font-semibold text-ink-900">{i + 1}. {title}</span>
                <span className="mt-1 block text-[13px] leading-relaxed text-ink-500">{text}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
