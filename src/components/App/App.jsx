import { recordError } from "../../utils/diagnostics.js";
// src/components/App/App.jsx
import { lazy, Suspense } from "react";
import {
  createBrowserRouter,
  RouterProvider,
  useRouteError,
  Navigate,
} from "react-router-dom";
import { Toaster } from "react-hot-toast";

import { ThemeProvider } from "../../contexts/ThemeContext";
import { AuthProvider, useAuth } from "../../contexts/AuthContext";
import AuthLayout from "../../layouts/AuthLayout";
import AdminRoute from "../ProtectedRoute/AdminRoute";
import LoginPage from "../../Pages/LoginPage";
import RegisterPage from "../../Pages/RegisterPage";

// Ліниве завантаження сторінок
const StoreInvoicesListPage = lazy(
  () => import("../../Pages/StoreInvoicesListPage"),
);
const StoreInvoiceDetailsPage = lazy(
  () => import("../../Pages/StoreInvoiceDetailsPage"),
);
const DashboardPage = lazy(() => import("../../Pages/DashboardPage"));
const PeopleSection = lazy(() => import("../PeopleSection/PeopleSection"));
const PersonPage = lazy(() => import("../../Pages/PersonPage"));
const CompanyListPage = lazy(() => import("../../Pages/CompanyListPage"));
const CompanyTablesPage = lazy(() => import("../../Pages/CompanyTablesPage"));
const TableDetailsPage = lazy(() => import("../../Pages/TableDetailsPage"));
const PersonTableDetailsPage = lazy(
  () => import("../../Pages/PersonTableDetailsPage"),
);
const InactiveWorkersPage = lazy(
  () => import("../../Pages/InactiveWorkersPage"),
);
const InactiveCompaniesPage = lazy(
  () => import("../../Pages/InactiveCompaniesPage"),
);
const AddressListPage = lazy(() => import("../../Pages/AddressListPage"));
const AddressDetailsPage = lazy(() => import("../../Pages/AddressDetailsPage"));
const FeedbackPage = lazy(() => import("../../Pages/FeedbackPage"));
const AdminPage = lazy(() => import("../../Pages/AdminPage"));
const CalendarPage = lazy(() => import("../../Pages/CalendarPage"));
const WorkerPortal = lazy(() => import("../../Pages/WorkerPortal"));
const BuildersListPage = lazy(() => import("../../Pages/BuildersListPage"));

function PeopleLoadError() {
  const error = useRouteError();
  const resource = /dynamic.*import|loading chunk|module script|preload css/i.test(error?.message ?? "");
  return <section role="alert" style={{ padding: 24, textAlign: "center" }}>
    <p>{resource ? "Не вдалося завантажити файли сторінки. Перевірте з’єднання." :
      "Не вдалося відкрити список працівників."}</p>
    <button type="button" onClick={() => window.location.reload()}>Оновити сторінку</button>
  </section>;
}

// Розумний редирект для головної сторінки
const IndexRedirect = () => {
  const { role, loading } = useAuth();

  if (loading || !role)
    return (
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          height: "100vh",
          backgroundColor: "var(--color-background)",
          color: "var(--color-text-primary)",
        }}
      >
        Перевірка сесії...
      </div>
    );

  if (role === "admin") {
    return <Navigate to="/addresses" replace />;
  }

  return <Navigate to="/worker-portal" replace />;
};

const router = createBrowserRouter(
  [
    {
      path: "/login",
      element: <LoginPage />,
    },
    {
      path: "/register",
      element: <RegisterPage />,
    },
    {
      path: "/",
      element: <AuthLayout />,
      children: [
        {
          path: "/",
          element: <IndexRedirect />,
        },
        // МАРШРУТ ДЛЯ ПРАЦІВНИКІВ
        {
          path: "worker-portal",
          element: <WorkerPortal />,
        },
        // НОВИЙ МАРШРУТ ДЛЯ АДМІНА: РЕЖИМ ПЕРЕГЛЯДУ ПРАЦІВНИКА
        {
          path: "worker-view/:personId",
          element: (
            <AdminRoute>
              <WorkerPortal />
            </AdminRoute>
          ),
        },
        // МАРШРУТИ ДЛЯ АДМІНІСТРАТОРІВ
        {
          path: "addresses",
          element: (
            <AdminRoute>
              <AddressListPage />
            </AdminRoute>
          ),
        },
        {
          path: "address/:addressId",
          element: (
            <AdminRoute>
              <AddressDetailsPage />
            </AdminRoute>
          ),
        },
        {
          path: "store-invoices",
          element: (
            <AdminRoute>
              <StoreInvoicesListPage />
            </AdminRoute>
          ),
        },
        {
          path: "store-invoices/:storeId",
          element: (
            <AdminRoute>
              <StoreInvoiceDetailsPage />
            </AdminRoute>
          ),
        },
        {
          path: "builders",
          element: (
            <AdminRoute>
              <BuildersListPage />
            </AdminRoute>
          ),
        },
        {
          path: "people",
          errorElement: <PeopleLoadError />,
          element: (
            <AdminRoute>
              <PeopleSection />
            </AdminRoute>
          ),
        },
        {
          path: "person/:personId",
          element: (
            <AdminRoute>
              <PersonPage />
            </AdminRoute>
          ),
        },
        {
          path: "person/:personId/tables/:tableId",
          element: (
            <AdminRoute>
              <PersonTableDetailsPage />
            </AdminRoute>
          ),
        },
        {
          path: "admin/report",
          element: <AdminRoute><FeedbackPage /></AdminRoute>,
        },
        {
          path: "admin/feedback",
          element: <AdminRoute><FeedbackPage inbox /></AdminRoute>,
        },
        {
          path: "admin",
          element: (
            <AdminRoute>
              <AdminPage />
            </AdminRoute>
          ),
        },
        {
          path: "inactive-workers",
          element: (
            <AdminRoute>
              <InactiveWorkersPage />
            </AdminRoute>
          ),
        },
        {
          path: "dashboard",
          element: (
            <AdminRoute>
              <DashboardPage />
            </AdminRoute>
          ),
        },
        {
          path: "companies",
          element: (
            <AdminRoute>
              <CompanyListPage />
            </AdminRoute>
          ),
        },
        {
          path: "inactive-companies",
          element: (
            <AdminRoute>
              <InactiveCompaniesPage />
            </AdminRoute>
          ),
        },
        {
          path: "company/:companyId",
          element: (
            <AdminRoute>
              <CompanyTablesPage />
            </AdminRoute>
          ),
        },
        {
          path: "company/:companyId/table/:tableId",
          element: (
            <AdminRoute>
              <TableDetailsPage />
            </AdminRoute>
          ),
        },
        {
          path: "calendar",
          element: (
            <AdminRoute>
              <CalendarPage />
            </AdminRoute>
          ),
        },
      ],
    },
  ],
  {
    future: {
      v7_relativeSplatPath: true,
      v7_startTransition: true,
      v7_fetcherPersist: true,
      v7_normalizeFormMethod: true,
      v7_partialHydration: true,
      v7_skipActionErrorRevalidation: true,
    },
  },
);

const App = () => {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Toaster position="bottom-center" containerStyle={{ pointerEvents: "none", bottom: "calc(88px + env(safe-area-inset-bottom))" }}
          toastOptions={{ duration: 3000, style: { maxWidth: "calc(100vw - 32px)", overflowWrap: "anywhere", pointerEvents: "none" } }} />
        <Suspense
          fallback={
            <div
              style={{
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                height: "100vh",
                backgroundColor: "var(--color-background)",
                color: "var(--color-text-primary)",
              }}
            >
              Підготовка сторінки...
            </div>
          }
        >
          <RouterProvider onError={error => recordError(error, "REACT")} router={router} future={{ v7_startTransition: true }} />
        </Suspense>
      </AuthProvider>
    </ThemeProvider>
  );
};

export default App;
