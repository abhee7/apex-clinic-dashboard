import { lazy, type ComponentType } from "react";

/*
 * Each area's page lives at src/pages/<folder>/<Name>Page.tsx and is lazy-loaded.
 * Routes and sidebar items exist only for pages present in the build, so navigation
 * never points at an empty placeholder.
 */
const PAGE_FILES = import.meta.glob<{ default: ComponentType }>("./pages/*/*Page.tsx");

const PAGE_FOR: Record<string, string> = {
  "/": "./pages/overview/OverviewPage.tsx",
  "/leads": "./pages/leads/LeadsPage.tsx",
  "/appointments": "./pages/appointments/AppointmentsPage.tsx",
  "/patients": "./pages/patients/PatientsPage.tsx",
  "/consultations": "./pages/consultations/ConsultationsPage.tsx",
  "/prescriptions": "./pages/prescriptions/PrescriptionsPage.tsx",
  "/billing": "./pages/billing/BillingPage.tsx",
  "/inventory": "./pages/inventory/InventoryPage.tsx",
  "/packages": "./pages/packages/PackagesPage.tsx",
  "/reports": "./pages/reports/ReportsPage.tsx",
  "/staff": "./pages/staff/StaffPage.tsx",
  "/settings": "./pages/settings/SettingsPage.tsx",
};

export const AVAILABLE_PATHS = new Set(
  Object.entries(PAGE_FOR)
    .filter(([, file]) => file in PAGE_FILES)
    .map(([path]) => path),
);

export const PAGE_COMPONENTS: Record<string, ComponentType> = Object.fromEntries(
  [...AVAILABLE_PATHS].map((path) => [path, lazy(PAGE_FILES[PAGE_FOR[path]])]),
);
