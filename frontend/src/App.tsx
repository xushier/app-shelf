import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "@/components/auth";
import { ThemeProvider } from "@/components/theme";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LoadingScreen } from "@/components/common";
import { AppLayout } from "@/components/layout";
import { LoginPage } from "@/pages/login";
import { SetupPage } from "@/pages/setup";
import { PublicSharePage } from "@/pages/share";
import { PublicAppPage } from "@/pages/public-app";
import { LibraryPage } from "@/pages/library";
import { AppDetailPage } from "@/pages/app-detail";
import { JobsPage } from "@/pages/jobs";
import { SettingsPage } from "@/pages/settings";
import { AboutPage } from "@/pages/about";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 10_000,
    },
  },
});

function RequireAuth() {
  const { user, setup, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!setup?.initialized) return <Navigate to="/setup" replace />;
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/setup" element={<SetupPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/share/:token" element={<PublicSharePage />} />
      <Route path="/s/:token" element={<PublicAppPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route index element={<LibraryPage />} />
          <Route path="apps/:id" element={<AppDetailPage />} />
          <Route path="jobs" element={<JobsPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="about" element={<AboutPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <TooltipProvider delayDuration={200}>
          <BrowserRouter>
            <AuthProvider>
              <AppRoutes />
              <Toaster richColors closeButton position="top-right" />
            </AuthProvider>
          </BrowserRouter>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
