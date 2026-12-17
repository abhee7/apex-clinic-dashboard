import { clsx, type ClassValue } from "clsx";
import { toDate } from "./dates";

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-IN");

/** ₹1,23,450 */
export function formatINR(value: number) {
  return inr.format(Math.round(value || 0));
}

/** ₹1.2L / ₹45.3K for compact KPI display and chart axes */
export function formatINRCompact(value: number) {
  const v = Math.round(value || 0);
  if (Math.abs(v) >= 1_00_00_000) return `₹${trim(v / 1_00_00_000)}Cr`;
  if (Math.abs(v) >= 1_00_000) return `₹${trim(v / 1_00_000)}L`;
  if (Math.abs(v) >= 1_000) return `₹${trim(v / 1_000)}K`;
  return `₹${v}`;
}
function trim(n: number) {
  return n.toFixed(n >= 100 ? 0 : 1).replace(/\.0$/, "");
}

export function formatNumber(value: number) {
  return num.format(value || 0);
}

export function formatPercent(value: number, digits = 1) {
  return `${(value || 0).toFixed(digits).replace(/\.0$/, "")}%`;
}

/** "98000 12345" → "+91 98000 12345" */
export function formatPhone(phone: string) {
  const d = (phone || "").replace(/\D/g, "").slice(-10);
  if (d.length !== 10) return phone;
  return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
}

/**
 * Search match for a person-like record: `query` (case-insensitive) in any of `fields`, or 3+ typed
 * digits inside the 10-digit `phone` (also with the "91" country code). An empty query matches everything.
 */
export function matchPerson(query: string, phone: string | undefined, fields: ReadonlyArray<string | undefined>): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, "");
  if (phone && digits.length >= 3 && (phone.includes(digits) || `91${phone}`.includes(digits))) return true;
  return fields.some((f) => f !== undefined && f.toLowerCase().includes(q));
}

export function initials(name: string) {
  const parts = (name || "").replace(/^Dr\.?\s+/i, "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return ((parts[0][0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function firstName(name: string) {
  return (name || "").replace(/^Dr\.?\s+/i, "").trim().split(/\s+/)[0] || name;
}

/** Stable hash for colour assignment */
export function hashString(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Plain object (not null, not an array): for validating parsed JSON. */
export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** "14:30" → "2:30 PM" */
export function formatTime12(time: string) {
  const [h, m] = time.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, "0")} ${suffix}`;
}

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });
const dateShortFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });
const weekdayFmt = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short" });

/* Formatters never throw: Intl throws a RangeError on Invalid Date, so bad stored data renders "—". */
function safeFormat(fmt: Intl.DateTimeFormat, value: string | Date | undefined | null) {
  if (value == null || value === "") return "—";
  const d = toDateValue(value);
  return isNaN(d.getTime()) ? "—" : fmt.format(d);
}

/** "23 Nov 2026" from ISO timestamp or YYYY-MM-DD */
export function formatDate(value: string | Date) {
  return safeFormat(dateFmt, value);
}
/** "23 Nov" */
export function formatDateShort(value: string | Date) {
  return safeFormat(dateShortFmt, value);
}
/** "Mon, 23 Nov" */
export function formatWeekday(value: string | Date) {
  return safeFormat(weekdayFmt, value);
}
function toDateValue(value: string | Date) {
  if (value instanceof Date) return value;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? toDate(value) : new Date(value);
}

/** "just now", "12m ago", "3h ago", "2d ago", else date */
export function timeAgo(iso: string, now = Date.now()) {
  const t = new Date(iso).getTime();
  if (isNaN(t)) return "—";
  const diff = Math.round((now - t) / 60000);
  if (diff < 1) return "just now";
  if (diff < 60) return `${diff}m ago`;
  if (diff < 1440) return `${Math.round(diff / 60)}h ago`;
  if (diff < 1440 * 7) return `${Math.round(diff / 1440)}d ago`;
  return formatDateShort(iso);
}

export function pluralize(n: number, one: string, many = one + "s") {
  return `${formatNumber(n)} ${n === 1 ? one : many}`;
}

export function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

/**
 * Spreadsheet-safe cell: text starting with = + - @ (or tab/CR) is prefixed with ' so Excel/Sheets
 * never evaluate it as a formula (names and messages can come from the public website form).
 * Plain numbers (incl. negatives) are left untouched.
 */
function csvCell(c: string | number | undefined | null) {
  if (typeof c === "number") return String(c);
  let s = String(c ?? "");
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

/** Download a CSV built from rows (first row = header). */
export function downloadCSV(filename: string, rows: (string | number | undefined | null)[][]) {
  const csv = rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
