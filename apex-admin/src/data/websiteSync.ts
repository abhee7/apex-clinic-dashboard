/* =====================================================================
   Public website → dashboard lead import (pure functions + tiny DB helpers).
   The public site stores enquiries in localStorage["apex.leads"].
   ===================================================================== */
import {
  GENDERS,
  PREFERRED_TIMES,
  SERVICES,
  WEBSITE_LEADS_KEY,
  type Activity,
  type ActivityKind,
  type DB,
  type Gender,
  type ID,
  type Lead,
  type LeadNote,
  type LeadStatus,
  type NoteKind,
  type PreferredTime,
  type Service,
} from "../types";
import { isValidISODate, isValidPhone, normalizePhone } from "./selectors";

/* ------------------------------------------------- shared DB helpers */

let uidSeq = 0;
/** Unique-enough id for notes and activities ("AC-lx2k9a-1f"). */
export function uid(prefix: string): string {
  uidSeq = (uidSeq + 1) % 1_000_000;
  return `${prefix}-${Date.now().toString(36)}-${uidSeq.toString(36)}${Math.floor(Math.random() * 1296)
    .toString(36)
    .padStart(2, "0")}`;
}

export type CounterKind = keyof DB["counters"];

const ID_PREFIX: Record<Exclude<CounterKind, "invoice">, string> = {
  lead: "LD",
  patient: "PT",
  appointment: "AP",
  payment: "PY",
};

/** Formats a counter value as a display id. Invoices use the given year. */
export function formatId(kind: CounterKind, n: number, year: number = new Date().getFullYear()): string {
  if (kind === "invoice") return `INV-${year}-${String(n).padStart(4, "0")}`;
  return `${ID_PREFIX[kind]}-${n}`;
}

/** Allocates the next id of a kind; returns the id and the updated counters. Counters hold the LAST used number. */
export function nextId(
  counters: DB["counters"],
  kind: CounterKind,
  now: Date = new Date(),
): { id: string; counters: DB["counters"] } {
  const n = counters[kind] + 1;
  return { id: formatId(kind, n, now.getFullYear()), counters: { ...counters, [kind]: n } };
}

export const ACTIVITY_CAP = 200;

export function makeActivity(
  kind: ActivityKind,
  title: string,
  opts: { detail?: string; refId?: ID; at?: string } = {},
): Activity {
  const a: Activity = { id: uid("AC"), at: opts.at ?? new Date().toISOString(), kind, title };
  if (opts.detail) a.detail = opts.detail;
  if (opts.refId) a.refId = opts.refId;
  return a;
}

/** Prepends activities (given newest first) and caps the feed. */
export function pushActivities(activities: readonly Activity[], ...items: Activity[]): Activity[] {
  return [...items, ...activities].slice(0, ACTIVITY_CAP);
}

export function makeNote(kind: NoteKind, text: string, at: string = new Date().toISOString()): LeadNote {
  return { id: uid("NT"), at, kind, text };
}

/* ------------------------------------------------- reading the site rows */

/** Raw rows from localStorage (never throws). */
export function readWebsiteRows(): unknown[] {
  try {
    const raw = localStorage.getItem(WEBSITE_LEADS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export interface WebsiteEnquiry {
  ref: string;
  createdAt: string; // ISO
  name: string;
  phone: string;
  email?: string;
  age?: number;
  gender?: Gender;
  concern: Service;
  preferredDate?: string;
  preferredTime?: PreferredTime;
  message?: string;
  prefText?: string; // legacy free-text preference
  heard?: string;
  status: LeadStatus;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function str(v: unknown, max: number): string | undefined {
  if (typeof v !== "string" && typeof v !== "number") return undefined;
  // control characters → spaces, then collapse whitespace
  const s = String(v).replace(/[\u0000-\u001F\u007F-\u009F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
  return s ? s : undefined;
}

/** Small stable string hash (FNV-1a, base 36) for rows that carry no id. */
function stableHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function isService(v: unknown): v is Service {
  return typeof v === "string" && (SERVICES as readonly string[]).includes(v);
}
function isGender(v: unknown): v is Gender {
  return typeof v === "string" && (GENDERS as readonly string[]).includes(v);
}
function isPreferredTime(v: unknown): v is PreferredTime {
  return typeof v === "string" && (PREFERRED_TIMES as readonly string[]).includes(v);
}

/** Ordered keyword table: first match wins, so specific terms come before generic ones. */
const INTEREST_KEYWORDS: ReadonlyArray<readonly [ReadonlyArray<string>, Service]> = [
  [["laser-hair", "laser hair"], "Laser Hair Reduction"],
  [["acne-scar", "acne scar", "mnrf", "microneedling", "fractional"], "Acne Scar Treatment"],
  [["acne", "pimple"], "Acne and Pimple Treatment"],
  [["melasma"], "Melasma Treatment"],
  [["pigment", "q-switched"], "Pigmentation Treatment"],
  [["hair-fall", "hair fall", "gfc", "mesotherapy"], "Hair Fall Consultation"],
  [["dandruff", "scalp"], "Dandruff and Scalp Treatment"],
  [["peel"], "Chemical Peels"],
  [["hydrafacial", "rejuven", "glow"], "Skin Rejuvenation"],
  [["ageing", "aging", "botox", "filler", "wrinkle", "booster", "hifu"], "Anti-Aging Treatment"],
  [["mole", "wart", "skin-tag", "skin tag", "cryo", "rf-ablation"], "Mole and Wart Consultation"],
  [["eczema", "psoriasis"], "Eczema and Psoriasis Consultation"],
  [["allergy", "rash", "urticaria"], "Skin Allergy Consultation"],
  [["microblading", "cosmetic"], "Cosmetic Dermatology"],
];

/** Maps a legacy interest slug ("t:laser-hair-reduction", "c:acne-scars-pores", "") to the nearest Service. */
export function mapInterestToService(interest: string): Service {
  const s = interest.toLowerCase().replace(/^[a-z]:/, "");
  if (!s) return "General Skin Consultation";
  for (const [keys, service] of INTEREST_KEYWORDS) {
    if (keys.some((k) => s.includes(k))) return service;
  }
  return "General Skin Consultation";
}

function mapLegacyStatus(v: unknown): LeadStatus {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (s === "contacted") return "Contacted";
  if (s === "booked") return "Booked";
  if (s === "not interested" || s === "lost") return "Lost";
  if (s === "follow-up" || s === "follow up") return "Follow-up";
  return "New";
}

function parseTimestamp(v: unknown, now: Date): string {
  let t = NaN;
  if (typeof v === "number") t = v;
  else if (typeof v === "string") t = /^\d+$/.test(v) ? Number(v) : Date.parse(v);
  if (!Number.isFinite(t) || t <= 0 || t > now.getTime()) t = now.getTime();
  return new Date(t).toISOString();
}

/** Validates/sanitises one row. Returns null for rows without a usable name or phone. */
export function parseWebsiteRow(raw: unknown, now: Date = new Date()): WebsiteEnquiry | null {
  if (!isRecord(raw)) return null;
  const name = str(raw.name, 60);
  const phone = normalizePhone(typeof raw.phone === "string" || typeof raw.phone === "number" ? String(raw.phone) : "");
  if (!name || name.length < 2 || !isValidPhone(phone)) return null;

  const createdAt = parseTimestamp(raw.ts, now);
  // rows without an id need a ref that is the same on every sync (createdAt falls back to "now")
  const ref = str(raw.id, 40) ?? `WEB-${phone}-${stableHash(`${String(raw.ts ?? "")}|${name}`)}`;

  let concern: Service;
  if (isService(raw.concern)) concern = raw.concern;
  else {
    const interest = str(raw.interest, 80) ?? str(raw.concern, 80) ?? "";
    concern = mapInterestToService(interest);
    if (concern === "General Skin Consultation" && !interest) {
      const page = str(raw.page, 80);
      if (page && page !== "home") concern = mapInterestToService(page);
    }
  }

  const enquiry: WebsiteEnquiry = { ref, createdAt, name, phone, concern, status: mapLegacyStatus(raw.status) };

  const email = str(raw.email, 120)?.toLowerCase();
  // same rule as the store's cleanEmail, so imported leads stay editable
  if (email && /^[^\s@?&=#<>"(),;:\\/]+@[^\s@?&=#<>"(),;:\\/]+\.[^\s@?&=#<>"(),;:\\/]{2,}$/.test(email)) enquiry.email = email;

  const ageNum = typeof raw.age === "number" ? raw.age : typeof raw.age === "string" ? Number(raw.age) : NaN;
  if (Number.isFinite(ageNum)) {
    const age = Math.round(ageNum);
    if (age >= 1 && age <= 110) enquiry.age = age;
  }
  if (isGender(raw.gender)) enquiry.gender = raw.gender;
  if (typeof raw.prefDate === "string" && isValidISODate(raw.prefDate)) enquiry.preferredDate = raw.prefDate;
  if (isPreferredTime(raw.prefTime)) enquiry.preferredTime = raw.prefTime;
  const message = str(raw.msg, 500);
  if (message) enquiry.message = message;
  const prefText = str(raw.pref, 80);
  if (prefText) enquiry.prefText = prefText;
  const heard = str(raw.heard, 60);
  if (heard) enquiry.heard = heard;
  return enquiry;
}

/**
 * Imports every row not yet in db.importedWebsiteIds (or already present as a lead websiteRef).
 * Pure: returns the next DB (same reference when nothing was imported) and the imported leads.
 */
export function importWebsiteLeads(
  db: DB,
  rows: readonly unknown[],
  now: Date = new Date(),
): { db: DB; imported: Lead[] } {
  const seen = new Set<string>(db.importedWebsiteIds);
  for (const l of db.leads) if (l.websiteRef) seen.add(l.websiteRef);

  const fresh: WebsiteEnquiry[] = [];
  for (const raw of rows) {
    const e = parseWebsiteRow(raw, now);
    if (!e || seen.has(e.ref)) continue;
    seen.add(e.ref);
    fresh.push(e);
  }
  if (fresh.length === 0) return { db, imported: [] };

  // oldest first so ids increase with time
  fresh.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  let counters = db.counters;
  const imported: Lead[] = [];
  const activities: Activity[] = [];
  for (const e of fresh) {
    const alloc = nextId(counters, "lead", now);
    counters = alloc.counters;
    const notes: LeadNote[] = [];
    // newest first: the earliest note (system) goes last
    if (e.status !== "New") notes.push(makeNote("status", `Status on website: ${e.status}`, e.createdAt));
    if (e.heard) notes.push(makeNote("note", `Heard about us via: ${e.heard}`, e.createdAt));
    if (e.prefText && !e.preferredTime) notes.push(makeNote("note", `Preferred time (from website): ${e.prefText}`, e.createdAt));
    notes.push(makeNote("system", "Received via website enquiry form", e.createdAt));

    const lead: Lead = {
      id: alloc.id,
      name: e.name,
      phone: e.phone,
      concern: e.concern,
      source: "Website",
      status: e.status,
      createdAt: e.createdAt,
      notes,
      websiteRef: e.ref,
    };
    if (e.email) lead.email = e.email;
    if (e.age !== undefined) lead.age = e.age;
    if (e.gender) lead.gender = e.gender;
    if (e.preferredDate) lead.preferredDate = e.preferredDate;
    if (e.preferredTime) lead.preferredTime = e.preferredTime;
    if (e.message) lead.message = e.message;
    imported.push(lead);
    activities.unshift(
      makeActivity("lead", `New website enquiry from ${e.name}`, {
        detail: e.concern,
        refId: lead.id,
        at: e.createdAt,
      }),
    );
  }

  const leads = [...imported, ...db.leads].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // enquiries keep their real received time, so re-sort the feed to stay newest first
  const feed = [...activities, ...db.activities].sort((a, b) => b.at.localeCompare(a.at)).slice(0, ACTIVITY_CAP);
  return {
    db: {
      ...db,
      leads,
      counters,
      importedWebsiteIds: [...db.importedWebsiteIds, ...fresh.map((e) => e.ref)],
      activities: feed,
    },
    imported,
  };
}
