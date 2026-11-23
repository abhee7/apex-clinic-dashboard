import { BarChart3, CalendarDays, CreditCard, LayoutGrid, Settings, UserRound, Inbox, type LucideIcon } from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  badgeKey?: "newLeads" | "todayAppointments" | "pendingPayments";
}

export const NAV_MAIN: NavItem[] = [
  { to: "/", label: "Overview", icon: LayoutGrid },
  { to: "/leads", label: "Leads", icon: Inbox, badgeKey: "newLeads" },
  { to: "/appointments", label: "Appointments", icon: CalendarDays, badgeKey: "todayAppointments" },
  { to: "/patients", label: "Patients", icon: UserRound },
  { to: "/payments", label: "Payments", icon: CreditCard, badgeKey: "pendingPayments" },
];
export const NAV_INSIGHTS: NavItem[] = [{ to: "/reports", label: "Reports", icon: BarChart3 }];
export const NAV_SYSTEM: NavItem[] = [{ to: "/settings", label: "Settings", icon: Settings }];

export const ROUTE_LABELS: Record<string, string> = {
  "/": "Overview",
  "/leads": "Leads",
  "/appointments": "Appointments",
  "/patients": "Patients",
  "/payments": "Payments",
  "/reports": "Reports",
  "/settings": "Settings",
};
