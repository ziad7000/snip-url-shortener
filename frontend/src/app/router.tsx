import { lazy, Suspense } from "react";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { Skeleton } from "../components/ui";
import { ProtectedRoute } from "../features/auth/ProtectedRoute";
import { LandingPage } from "../features/shorten/LandingPage";
import { AppShell } from "./AppShell";
import { StatusPage } from "./StatusPages";

const LoginPage = lazy(() =>
  import("../features/auth/LoginPage").then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import("../features/auth/RegisterPage").then((m) => ({ default: m.RegisterPage })),
);
const DashboardPage = lazy(() =>
  import("../features/links/DashboardPage").then((m) => ({ default: m.DashboardPage })),
);
const LinkDetailPage = lazy(() =>
  import("../features/analytics/LinkDetailPage").then((m) => ({ default: m.LinkDetailPage })),
);

function RouteFallback() {
  return (
    <div style={{ padding: "32px 0", display: "grid", gap: "16px" }} aria-label="Loading page">
      <Skeleton width={200} height={28} />
      <Skeleton height={120} />
    </div>
  );
}

function readServerLinkStatus(): { status: "not_found" | "expired"; code: string | null } | null {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="link-status"]');
  if (!meta) return null;
  const content = meta.getAttribute("content");
  if (content === "not_found" || content === "expired") {
    return { status: content, code: meta.getAttribute("data-code") };
  }
  return null;
}

const serverLinkStatus = readServerLinkStatus();

const router = createBrowserRouter([
  {
    path: "/",
    element: <AppShell />,
    children: [
      {
        index: true,
        element: <LandingPage />,
      },
      {
        path: "login",
        element: (
          <Suspense fallback={<RouteFallback />}>
            <LoginPage />
          </Suspense>
        ),
      },
      {
        path: "register",
        element: (
          <Suspense fallback={<RouteFallback />}>
            <RegisterPage />
          </Suspense>
        ),
      },
      {
        path: "dashboard",
        element: (
          <ProtectedRoute>
            <Suspense fallback={<RouteFallback />}>
              <DashboardPage />
            </Suspense>
          </ProtectedRoute>
        ),
      },
      {
        path: "links/:code",
        element: (
          <ProtectedRoute>
            <Suspense fallback={<RouteFallback />}>
              <LinkDetailPage />
            </Suspense>
          </ProtectedRoute>
        ),
      },
      {
        path: "not-found",
        element: <StatusPage kind="not_found" />,
      },
      {
        path: "expired",
        element: <StatusPage kind="expired" />,
      },
      {
        path: "*",
        element: serverLinkStatus ? (
          <StatusPage kind={serverLinkStatus.status} code={serverLinkStatus.code} />
        ) : (
          <StatusPage kind="app_not_found" />
        ),
      },
    ],
  },
]);

export function AppRouter() {
  return <RouterProvider router={router} />;
}
