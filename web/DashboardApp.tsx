import { useEffect, useState } from "react";
import { Route, Routes, Navigate, useParams } from "react-router-dom";
import { useAuth } from "./store/auth-store";
import { DashboardLayout } from "./layout/DashboardLayout";
import { AccountSettings } from "./pages/accountPage/AccountSettings";
import { LoginPage } from "./pages/loginPage/loginPage";
import { ProjectPage } from "./pages/projectPage/projectPage";

function ProtectedWorkspace() {
  const { status, user } = useAuth();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void useAuth.getState().start(controller.signal);
    const expire = useAuth.getState().expire;
    window.addEventListener("staff-expired", expire);
    return () => {
      controller.abort();
      window.removeEventListener("staff-expired", expire);
    };
  }, [retry]);
  if (status === "password-required" && user) return <AccountSettings user={user} />;
  if (status !== "signed-in" || !user) return <LoginPage reconnect={() => setRetry((n) => n + 1)} />;
  return <DashboardLayout />;
}
function ProjectRoute() {
  const { slug } = useParams();
  if (!slug || !/^[a-z0-9][a-z0-9-]{1,79}$/.test(slug)) return <Navigate to="/" replace />;
  return <ProjectPage key={slug} slug={slug} />;
}
export function DashboardApp() {
  return (
    <Routes>
      <Route element={<ProtectedWorkspace />}>
        <Route index element={<></>} />
        <Route path="projects/:slug" element={<ProjectRoute />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
