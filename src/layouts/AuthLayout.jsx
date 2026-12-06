// src/layouts/AuthLayout.jsx
import { Navigate, Outlet } from "react-router-dom";
import { Suspense } from "react";
import { useAuth } from "../contexts/AuthContext";
import styles from "./AuthLayout.module.css";
import Header from "../components/Header/Header";

const AuthLayout = () => {
  const { user, loading } = useAuth();

  // Якщо контекст ще вантажиться, чекаємо
  if (loading) {
    return (
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          marginTop: "20vh",
          color: "var(--color-text-primary)",
        }}
      >
        Перевірка сесії...
      </div>
    );
  }

  // Якщо сесія перевірена, але юзера немає - на логін
  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className={styles.appContainer}>
      <Header />
      <main className={styles.mainContent}>
        <Suspense fallback={<div className={styles.loading}>Завантаження сторінки...</div>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
};

export default AuthLayout;
