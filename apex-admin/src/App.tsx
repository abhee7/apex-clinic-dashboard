import { Suspense } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, RequireArea, RequireAuth, reportApiError } from "@/auth";
import { ToastProvider } from "@/components/ui";
import { AppLayout } from "@/components/layout/AppLayout";
import { NAV } from "@/components/layout/nav";
import { supabaseConfigured } from "@/lib/supabase";
import { AVAILABLE_PATHS, PAGE_COMPONENTS } from "@/routes";
import Login from "@/pages/Login";
import SetupRequired from "@/pages/SetupRequired";

const queryClient = new QueryClient({
  // Expired sessions and deactivated accounts surface as API errors: let auth re-check them.
  queryCache: new QueryCache({ onError: reportApiError }),
  mutationCache: new MutationCache({ onError: reportApiError }),
  defaultOptions: {
    queries: { staleTime: 30_000, refetchOnWindowFocus: true, retry: 1 },
    mutations: { retry: 0 },
  },
});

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
  if (!supabaseConfigured) return <SetupRequired />;
  return (
    <QueryClientProvider client={queryClient}>
      <HashRouter>
        <ToastProvider>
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
                  {NAV.filter((n) => AVAILABLE_PATHS.has(n.to)).map((n) => {
                    const Page = PAGE_COMPONENTS[n.to];
                    return (
                      <Route
                        key={n.to}
                        path={n.to}
                        element={
                          <RequireArea area={n.area}>
                            <Suspense fallback={<PageFallback />}>
                              <Page />
                            </Suspense>
                          </RequireArea>
                        }
                      />
                    );
                  })}
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </AuthProvider>
        </ToastProvider>
      </HashRouter>
    </QueryClientProvider>
  );
}
