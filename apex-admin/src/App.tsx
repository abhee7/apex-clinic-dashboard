import { lazy, Suspense } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, RequireAuth } from "@/auth";
import { DataProvider } from "@/data/store";
import { ToastProvider } from "@/components/ui";
import { AppLayout } from "@/components/layout/AppLayout";
import Login from "@/pages/Login";

/* Each module is owned by one developer; routes are lazy-loaded to keep the first paint light. */
const Overview = lazy(() => import("@/pages/overview/OverviewPage"));
const Leads = lazy(() => import("@/pages/leads/LeadsPage"));
const Appointments = lazy(() => import("@/pages/appointments/AppointmentsPage"));
const Patients = lazy(() => import("@/pages/patients/PatientsPage"));
const Payments = lazy(() => import("@/pages/payments/PaymentsPage"));
const Reports = lazy(() => import("@/pages/reports/ReportsPage"));
const Settings = lazy(() => import("@/pages/settings/SettingsPage"));

function PageFallback() {
  return (
    <div className="space-y-6">
      <div className="skeleton h-8 w-56 rounded-lg" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="skeleton h-[124px] rounded-2xl" />
        ))}
      </div>
      <div className="skeleton h-[360px] rounded-2xl" />
    </div>
  );
}

export default function App() {
  return (
    <HashRouter>
      <ToastProvider>
        <DataProvider>
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route
                element={
                  <RequireAuth>
                    <AppLayout />
                  </RequireAuth>
                }
              >
                {[
                  ["/", Overview],
                  ["/leads", Leads],
                  ["/appointments", Appointments],
                  ["/patients", Patients],
                  ["/payments", Payments],
                  ["/reports", Reports],
                  ["/settings", Settings],
                ].map(([path, Comp]) => {
                  const C = Comp as React.ComponentType;
                  return (
                    <Route
                      key={path as string}
                      path={path as string}
                      element={
                        <Suspense fallback={<PageFallback />}>
                          <C />
                        </Suspense>
                      }
                    />
                  );
                })}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </AuthProvider>
        </DataProvider>
      </ToastProvider>
    </HashRouter>
  );
}
