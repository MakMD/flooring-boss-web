// src/Pages/LoginPage.jsx
import { useState } from "react";
import { Link, useNavigate, Navigate } from "react-router-dom";
import { supabase } from "../supabaseClient";
import toast from "react-hot-toast";
import styles from "./LoginPage.module.css";
import { useAuth } from "../contexts/AuthContext";

const LoginPage = () => {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { user } = useAuth();

  if (user) {
    return <Navigate to="/" replace />;
  }

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);

    try {
      let emailToSubmit = identifier.trim();

      // Перевіряємо, чи введено пошту (чи є символ '@')
      if (!emailToSubmit.includes("@")) {
        // Якщо це не пошта, обробляємо як номер телефону
        const cleanPhone = emailToSubmit.replace(/\D/g, "");

        if (cleanPhone.length < 4) {
          throw new Error("Невірний формат номера телефону.");
        }

        emailToSubmit = `${cleanPhone}@flooringboss.app`;
      }

      const { error } = await supabase.auth.signInWithPassword({
        email: emailToSubmit,
        password,
      });

      if (error) throw error;

      toast.success("Успішний вхід!");
      navigate("/");
    } catch (error) {
      console.error("Помилка входу:", error.message);
      toast.error("Неправильний логін або пароль.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={styles.authPage}
      lang="uk"
      style={{
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        minHeight: "100vh",
        backgroundColor: "var(--color-background)",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "400px",
          padding: "clamp(20px, 7vw, 40px)",
          backgroundColor: "var(--color-surface)",
          borderRadius: "12px",
          boxShadow: "var(--shadow-md)",
        }}
      >
        <div style={{ textAlign: "center", marginBottom: "30px" }}>
          <h2
            style={{ margin: "0 0 10px 0", color: "var(--color-text-primary)" }}
          >
            Flooring Boss
          </h2>
          <p style={{ margin: 0, color: "var(--color-text-secondary)" }}>
            Увійдіть у свій акаунт
          </p>
        </div>

        <form
          onSubmit={handleLogin}
          style={{ display: "flex", flexDirection: "column", gap: "20px" }}
        >
          <div className={styles.inputGroup}>
            <label htmlFor="login-identifier">Телефон або email</label>
            <input
              id="login-identifier"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              style={{
                width: "100%",
                padding: "12px",
                borderRadius: "8px",
                border: "1px solid var(--color-border)",
                backgroundColor: "var(--color-background)",
                color: "var(--color-text-primary)",
                boxSizing: "border-box",
              }}
            />
          </div>

          <div className={styles.inputGroup}>
            <label htmlFor="login-password">Пароль</label>
            <input
              id="login-password"
              name="password"
              autoComplete="current-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{
                width: "100%",
                padding: "12px",
                borderRadius: "8px",
                border: "1px solid var(--color-border)",
                backgroundColor: "var(--color-background)",
                color: "var(--color-text-primary)",
                boxSizing: "border-box",
              }}
            />
          </div>

          <button
            className={styles.submit}
            type="submit"
            disabled={loading}
            style={{
              padding: "14px",
              backgroundColor: "var(--color-primary)",
              color: "var(--color-secondary)",
              border: "none",
              borderRadius: "8px",
              fontWeight: "bold",
              fontSize: "1rem",
              cursor: loading ? "not-allowed" : "pointer",
              opacity: loading ? 0.7 : 1,
            }}
          >
            {loading ? "Завантаження..." : "Увійти"}
          </button>
        </form>

        <div
          style={{ marginTop: "20px", textAlign: "center", fontSize: "0.9rem" }}
        >
          <span style={{ color: "var(--color-text-secondary)" }}>
            Немає акаунта?{" "}
          </span>
          <Link
            to="/register"
            style={{
              color: "var(--color-text-primary)",
              textDecoration: "underline",
              fontWeight: "bold",
            }}
          >
            Створити
          </Link>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
