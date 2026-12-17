import {
  BarChart3,
  Boxes,
  CalendarDays,
  ClipboardPlus,
  CreditCard,
  Inbox,
  LayoutGrid,
  Package,
  Pill,
  Settings,
  Stethoscope,
  UserRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import type { Area } from "@/lib/permissions";

export interface NavItem {
  area: Area;
  to: string;
  label: string;
  icon: LucideIcon;
  group: "Clinic" | "Clinical" | "Business" | "Admin";
  badgeKey?: "pendingRequests" | "newLeads" | "todayAppointments" | "outstandingInvoices" | "lowStock";
}

/** The 12 areas from the brief, in sidebar order. Visibility per role comes from lib/permissions. */
export const NAV: NavItem[] = [
  { area: "overview", to: "/", label: "Overview", icon: LayoutGrid, group: "Clinic" },
  { area: "leads", to: "/leads", label: "Leads & Enquiries", icon: Inbox, group: "Clinic", badgeKey: "newLeads" },
  { area: "appointments", to: "/appointments", label: "Appointments", icon: CalendarDays, group: "Clinic", badgeKey: "pendingRequests" },
  { area: "patients", to: "/patients", label: "Patients", icon: UserRound, group: "Clinic" },
  { area: "consultations", to: "/consultations", label: "Consultations", icon: Stethoscope, group: "Clinical" },
  { area: "prescriptions", to: "/prescriptions", label: "Prescriptions", icon: Pill, group: "Clinical" },
  { area: "billing", to: "/billing", label: "Billing & Payments", icon: CreditCard, group: "Business", badgeKey: "outstandingInvoices" },
  { area: "inventory", to: "/inventory", label: "Inventory", icon: Boxes, group: "Business", badgeKey: "lowStock" },
  { area: "packages", to: "/packages", label: "Treatment Packages", icon: Package, group: "Business" },
  { area: "reports", to: "/reports", label: "Reports", icon: BarChart3, group: "Business" },
  { area: "staff", to: "/staff", label: "Staff Management", icon: UsersRound, group: "Admin" },
  { area: "settings", to: "/settings", label: "Settings", icon: Settings, group: "Admin" },
];

export const NAV_GROUPS: NavItem["group"][] = ["Clinic", "Clinical", "Business", "Admin"];

export const ROUTE_LABELS: Record<string, string> = Object.fromEntries(NAV.map((n) => [n.to, n.label]));

/** Quick-create entries for the top bar "New" menu and ⌘K (each page honours ?new=1). */
export const QUICK_CREATE: { label: string; to: string; area: Area; icon: LucideIcon }[] = [
  { label: "New enquiry", to: "/leads?new=1", area: "leads", icon: Inbox },
  { label: "Book appointment", to: "/appointments?new=1", area: "appointments", icon: CalendarDays },
  { label: "Register patient", to: "/patients?new=1", area: "patients", icon: UserRound },
  { label: "New invoice", to: "/billing?new=1", area: "billing", icon: ClipboardPlus },
];
