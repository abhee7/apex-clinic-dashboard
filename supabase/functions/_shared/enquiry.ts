// Pure validation for the public enquiry endpoint.
// No Deno or Node APIs: imported by functions/public-enquiry (Deno, `zod` mapped
// in its deno.json) and by supabase/tests/unit (Node, `zod` from node_modules).
import { z } from "zod";

export const SERVICE_NAMES = [
  "Acne and Pimple Treatment",
  "Acne Scar Treatment",
  "Pigmentation Treatment",
  "Melasma Treatment",
  "Hair Fall Consultation",
  "Dandruff and Scalp Treatment",
  "Skin Allergy Consultation",
  "Eczema and Psoriasis Consultation",
  "Anti-Aging Treatment",
  "Chemical Peels",
  "Laser Hair Reduction",
  "Skin Rejuvenation",
  "Mole and Wart Consultation",
  "Cosmetic Dermatology",
  "General Skin Consultation",
] as const;

/** En dashes (U+2013), exactly as on the public site. */
export const TIME_WINDOWS = ["11 AM – 1 PM", "1 PM – 4 PM", "4 PM – 7 PM", "7 PM – 9 PM", "Any time"] as const;

export const GENDERS = ["female", "male", "other", "prefer_not_to_say"] as const;

export const MIN_FILL_MS = 3_000;
export const MAX_FORM_AGE_MS = 2 * 60 * 60 * 1000;
export const MAX_BODY_BYTES = 10_000;
const IST_OFFSET_MS = 330 * 60 * 1000;

/** Clinic-local (Asia/Kolkata) calendar date for an instant, as YYYY-MM-DD. */
export function istDate(now: Date): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function isRealDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function isoWeekday(date: string): number {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return dow === 0 ? 7 : dow;
}

/** Strips spaces/dashes and a leading +91 / 91 / 0; returns the 10-digit number or null. */
export function normalizeIndianMobile(input: string): string | null {
  let d = input.replace(/[\s\-().]/g, "");
  if (d.startsWith("+91")) d = d.slice(3);
  else if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .optional()
    .transform((v) => (v === "" ? undefined : v));

/** "appointment" = appointment request (default when absent); "question" = general contact-form question. */
export const ENQUIRY_KINDS = ["appointment", "question"] as const;
export type EnquiryKind = (typeof ENQUIRY_KINDS)[number];

/**
 * Discriminated union on `kind`. Fields shared by both kinds (identity, consent,
 * honeypot, rendered_at, Turnstile) live in `common`; unknown keys are stripped,
 * so appointment-only fields sent with a question are ignored.
 */
function buildSchema(now: Date) {
  const today = istDate(now);
  const last = addDays(today, 90);
  const common = {
    full_name: z.string({ required_error: "Name is required" }).trim().min(2, "Enter your full name").max(80, "Name is too long"),
    phone: z
      .string({ required_error: "Mobile number is required" })
      .transform((v, ctx) => {
        const n = normalizeIndianMobile(v);
        if (!n) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Enter a valid 10-digit Indian mobile number" });
          return z.NEVER;
        }
        return n;
      }),
    email: z
      .string()
      .trim()
      .max(254)
      .optional()
      .transform((v) => (v === "" ? undefined : v))
      .refine((v) => v === undefined || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Enter a valid email address"),
    consent: z.literal(true, { errorMap: () => ({ message: "Please accept the privacy notice to continue" }) }),
    heard_via: optionalText(60),
    page: optionalText(80),
    website: z.string().optional(),
    rendered_at: z.number({ required_error: "Please reload the page and try again", invalid_type_error: "Please reload the page and try again" }),
    turnstile_token: z.string().max(4096).optional(),
  };
  const appointment = z
    .object({
      ...common,
      kind: z.literal("appointment"),
      age: z.number().int("Age must be a whole number").min(1, "Age must be between 1 and 110").max(110, "Age must be between 1 and 110").optional(),
      date_of_birth: z
        .string()
        .optional()
        .transform((v) => (v === "" ? undefined : v))
        .refine((v) => v === undefined || (isRealDate(v) && v <= today && v >= addDays(today, -110 * 366)), "Enter a valid date of birth"),
      gender: z.enum(GENDERS).optional(),
      concern: z.string({ required_error: "Tell us your main concern" }).trim().min(1, "Tell us your main concern").max(200, "Keep it under 200 characters"),
      service: z.enum(SERVICE_NAMES, { errorMap: () => ({ message: "Choose a service from the list" }) }).default("General Skin Consultation"),
      preferred_date: z
        .string({ required_error: "Choose a preferred date" })
        .refine(isRealDate, "Choose a valid date")
        .refine((v) => !isRealDate(v) || v >= today, "The date cannot be in the past")
        .refine((v) => !isRealDate(v) || v <= last, "Choose a date within the next 90 days")
        .refine((v) => !isRealDate(v) || isoWeekday(v) !== 7, "The clinic is closed on Sundays"),
      preferred_time: z.enum(TIME_WINDOWS, { errorMap: () => ({ message: "Choose a preferred time" }) }),
      message: optionalText(500),
    })
    .strip();
  const question = z
    .object({
      ...common,
      kind: z.literal("question"),
      message: z
        .string({ required_error: "Please write your question", invalid_type_error: "Please write your question" })
        .trim()
        .min(1, "Please write your question")
        .max(500, "Keep it under 500 characters"),
      concern: optionalText(200),
    })
    .strip();
  return z.discriminatedUnion("kind", [appointment, question], {
    errorMap: (issue, ctx) =>
      issue.code === z.ZodIssueCode.invalid_union_discriminator ? { message: "Choose appointment or question" } : { message: ctx.defaultError },
  });
}

type CommonInput = {
  full_name: string;
  phone: string;
  email?: string;
  consent: true;
  heard_via?: string;
  page?: string;
  turnstile_token?: string;
};

export type AppointmentEnquiryInput = CommonInput & {
  kind: "appointment";
  age?: number;
  date_of_birth?: string;
  gender?: (typeof GENDERS)[number];
  concern: string;
  service: (typeof SERVICE_NAMES)[number];
  preferred_date: string;
  preferred_time: (typeof TIME_WINDOWS)[number];
  message?: string;
};

export type QuestionEnquiryInput = CommonInput & {
  kind: "question";
  concern?: string;
  message: string;
};

export type EnquiryInput = AppointmentEnquiryInput | QuestionEnquiryInput;

export type EnquiryValidation =
  | { ok: true; spam: false; data: EnquiryInput }
  | { ok: true; spam: true }
  | { ok: false; error: string; fields?: Record<string, string> };

/**
 * Validates a parsed JSON body. `spam: true` means the honeypot was filled:
 * the caller must answer 200 with a fake-looking reference and store nothing.
 */
export function validateEnquiry(body: unknown, now: Date = new Date()): EnquiryValidation {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, error: "Invalid request body" };
  }
  const raw = body as Record<string, unknown>;
  if (typeof raw.website === "string" && raw.website.trim() !== "") {
    return { ok: true, spam: true };
  }
  // Missing kind = appointment (the original apex-clinic form sends no kind).
  const parsed = buildSchema(now).safeParse(raw.kind === undefined ? { ...raw, kind: "appointment" } : raw);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      if (!fields[key]) fields[key] = issue.message;
    }
    return { ok: false, error: "Please correct the highlighted fields", fields };
  }
  const elapsed = now.getTime() - parsed.data.rendered_at;
  if (!Number.isFinite(elapsed) || elapsed < MIN_FILL_MS) {
    return { ok: false, error: "That was quick! Please check your details and submit again." };
  }
  if (elapsed > MAX_FORM_AGE_MS) {
    return { ok: false, error: "This form has expired. Please reload the page and try again." };
  }
  const { website: _w, rendered_at: _r, ...data } = parsed.data;
  return { ok: true, spam: false, data: data as EnquiryInput };
}

/** Payload for public.create_website_enquiry (server re-validates). Questions carry no service/date/time. */
export function toDbPayload(d: EnquiryInput): Record<string, unknown> {
  const common: Record<string, unknown> = {
    kind: d.kind,
    full_name: d.full_name,
    phone: d.phone,
    email: d.email ?? null,
    concern: d.concern ?? null,
    message: d.message ?? null,
    heard_via: d.heard_via ?? null,
    page: d.page ?? null,
    consent: true,
  };
  if (d.kind === "question") return common;
  return {
    ...common,
    age: d.age ?? null,
    date_of_birth: d.date_of_birth ?? null,
    gender: d.gender ?? null,
    service: d.service,
    preferred_date: d.preferred_date,
    preferred_time: d.preferred_time,
  };
}

const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Random reference in the same shape as real ones (used for honeypot hits). */
export function fakeEnquiryRef(randomBytes: Uint8Array): string {
  let s = "APX-";
  for (let i = 0; i < 6; i++) s += REF_ALPHABET[randomBytes[i] % 32];
  return s;
}

/** Maps a database error (hint/code) from create_website_enquiry to an HTTP response. */
export function mapDbError(err: { code?: string; hint?: string | null; message?: string }): {
  status: number;
  body: { error: string; fields?: Record<string, string> };
} {
  if (err.code === "AP429" || err.hint === "rate_limited") {
    return { status: 429, body: { error: "Too many requests. Please try again later or call the clinic." } };
  }
  const fieldByHint: Record<string, string> = {
    invalid_phone: "phone",
    preferred_date: "preferred_date",
    service: "service",
    consent: "consent",
    date_of_birth: "date_of_birth",
    message: "message",
    kind: "kind",
  };
  const field = err.hint ? fieldByHint[err.hint] : undefined;
  if (field) {
    return { status: 400, body: { error: "Please correct the highlighted fields", fields: { [field]: err.message ?? "Invalid value" } } };
  }
  if (err.code === "23514" || err.code === "22023" || err.code === "22P02") {
    return { status: 400, body: { error: "Some details could not be accepted. Please check the form." } };
  }
  return { status: 500, body: { error: "We could not submit your request right now. Please call the clinic." } };
}
