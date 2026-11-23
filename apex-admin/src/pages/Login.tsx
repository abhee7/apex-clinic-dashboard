import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight, CalendarCheck2, Globe, Inbox, ShieldCheck, Sparkles, TrendingUp } from "lucide-react";
import { useAuth } from "@/auth";
import { useData } from "@/data/store";
import { Avatar, Button } from "@/components/ui";
import { LogoLockup, LogoMark } from "@/components/layout/Logo";

export default function Login() {
  const { signedIn, login } = useAuth();
  const { db } = useData();
  const navigate = useNavigate();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const from = (location.state as { from?: string } | null)?.from || "/";
  if (signedIn) return <Navigate to={from} replace />;

  const enter = () => {
    setBusy(true);
    setTimeout(() => {
      login();
      navigate(from, { replace: true });
    }, 650);
  };

  const s = db.settings;
  return (
    <div className="grid min-h-dvh bg-canvas lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <div className="relative hidden overflow-hidden bg-navy-900 p-12 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute -left-32 -top-32 h-[480px] w-[480px] rounded-full bg-brand-500/20 blur-[100px]" />
        <div className="pointer-events-none absolute -bottom-40 right-0 h-[420px] w-[420px] rounded-full bg-champagne-400/10 blur-[100px]" />
        <div className="pointer-events-none absolute inset-0 opacity-[0.35] [background-image:radial-gradient(rgb(255_255_255/0.08)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent_75%)]" />

        <div className="relative">
          <LogoLockup />
        </div>

        <div className="relative mt-auto max-w-[520px]">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/[0.06] px-3 py-1 text-[12px] font-medium text-champagne-200 ring-1 ring-white/10">
            <Sparkles size={13} /> Dermatology practice suite
          </p>
          <h1 className="font-display text-[44px] font-[450] leading-[1.05] tracking-[-0.025em]">
            Every enquiry, consultation and invoice. <span className="text-brand-300">One calm workspace.</span>
          </h1>
          <p className="mt-5 text-[15px] leading-relaxed text-white/55">
            Website enquiries land here automatically, next to walk-ins, calls and WhatsApp leads, so the front desk never loses a patient.
          </p>

          {/* floating preview cards */}
          <div className="relative mt-10 h-[200px]">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              className="absolute left-0 top-0 w-[290px] rounded-2xl bg-white/[0.07] p-4 ring-1 ring-white/10 backdrop-blur-md"
            >
              <div className="flex items-center gap-2 text-[12px] text-white/50">
                <Globe size={13} /> New website enquiry
              </div>
              <div className="mt-3 flex items-center gap-3">
                <Avatar name="Sneha Patil" size="sm" className="ring-white/10" />
                <div>
                  <p className="text-[13.5px] font-medium">Sneha Patil</p>
                  <p className="text-[12px] text-white/50">Laser Hair Reduction · Sat, 4–7 PM</p>
                </div>
              </div>
            </motion.div>
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.38, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              className="absolute right-0 top-14 w-[230px] rounded-2xl bg-white p-4 text-ink-900 shadow-pop"
            >
              <div className="flex items-center justify-between text-[12px] text-ink-500">
                Monthly revenue <TrendingUp size={13} className="text-brand-600" />
              </div>
              <p className="mt-1.5 text-[24px] font-semibold tracking-[-0.03em] tabular">₹4.8L</p>
              <p className="mt-1 text-[11.5px] font-medium text-brand-700">+11.2% vs last month</p>
            </motion.div>
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.52, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              className="absolute bottom-0 left-16 flex items-center gap-2.5 rounded-full bg-brand-500/15 px-3.5 py-2 text-[12.5px] font-medium text-brand-200 ring-1 ring-brand-300/20"
            >
              <CalendarCheck2 size={14} /> 9 consultations today
            </motion.div>
          </div>
        </div>

        <p className="relative mt-12 text-[12px] text-white/30">© {new Date().getFullYear()} {s.clinicName} · {s.city}</p>
      </div>

      {/* Sign-in */}
      <div className="flex items-center justify-center p-6 sm:p-10">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} className="w-full max-w-[400px]">
          <div className="mb-10 lg:hidden">
            <LogoMark size={40} />
          </div>
          <h2 className="font-display text-[30px] font-[500] tracking-[-0.02em] text-ink-950">Welcome back</h2>
          <p className="mt-2 text-[14px] text-ink-500">Sign in to the {s.clinicName} practice dashboard.</p>

          <div className="mt-8 rounded-2xl bg-white p-4 shadow-card">
            <p className="text-[11.5px] font-semibold uppercase tracking-[0.08em] text-ink-400">Demo account</p>
            <div className="mt-3 flex items-center gap-3">
              <Avatar name={s.adminName} size="lg" />
              <div className="min-w-0">
                <p className="truncate text-[14px] font-semibold text-ink-900">{s.adminName}</p>
                <p className="truncate text-[12.5px] text-ink-500">{s.adminRole} · {s.adminEmail}</p>
              </div>
            </div>
          </div>

          <Button variant="primary" size="lg" className="mt-5 w-full justify-center" iconRight={ArrowRight} loading={busy} onClick={enter} data-autofocus>
            Enter dashboard
          </Button>

          <div className="mt-8 space-y-3 border-t border-line pt-6">
            {[
              { icon: ShieldCheck, text: "No password needed. This is a demo and nothing leaves your browser." },
              { icon: Inbox, text: "Enquiries sent from the clinic website on this device appear under Leads." },
            ].map(({ icon: Icon, text }) => (
              <p key={text} className="flex items-start gap-2.5 text-[12.5px] leading-relaxed text-ink-500">
                <Icon size={15} className="mt-0.5 shrink-0 text-brand-600" />
                {text}
              </p>
            ))}
          </div>
          <a href="../" className="mt-8 inline-flex items-center gap-1.5 text-[13px] font-medium text-brand-700 hover:text-brand-800">
            ← Back to the clinic website
          </a>
        </motion.div>
      </div>
    </div>
  );
}
