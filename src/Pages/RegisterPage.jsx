// src/Pages/RegisterPage.jsx
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../supabaseClient";
import toast from "react-hot-toast";
import styles from "./LoginPage.module.css";

const RegisterPage = () => {
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    firstName: "",
    lastName: "",
    email: "",
    password: "",
  });

  const handleRegister = async (e) => {
    e.preventDefault();
    setLoading(true);

    try {
      const { error } = await supabase.auth.signUp({
        email: formData.email,
        password: formData.password,
        options: {
          data: {
            first_name: formData.firstName,
            last_name: formData.lastName,
            role: "worker", // Тригер бази даних призначить цю роль
          },
        },
      });

      if (error) throw error;

      toast.success("Реєстрація успішна! Тепер ви можете увійти.");
      navigate("/login");
    } catch (error) {
      console.error("Помилка реєстрації:", error.message);
      toast.error("Помилка: " + error.message);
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
            Реєстрація працівника
          </h2>
          <p style={{ margin: 0, color: "var(--color-text-secondary)" }}>
            Створіть свій обліковий запис
          </p>
        </div>

        <form
          onSubmit={handleRegister}
          style={{ display: "flex", flexDirection: "column", gap: "20px" }}
        >
          <div className={styles.nameFields}>
            <div className={styles.inputGroup}>
              <label htmlFor="register-first-name">Ім’я</label>
              <input
                id="register-first-name"
                name="firstName"
                autoComplete="given-name"
                type="text"
                required
                value={formData.firstName}
                onChange={(e) =>
                  setFormData({ ...formData, firstName: e.target.value })
                }
                style={{
                  width: "100%",
                  padding: "12px",
                  borderRadius: "8px",
                  border: "1px solid var(--color-border)",
                  backgroundColor: "var(--color-background)",
                  color: "var(--color-text-primary)",
                }}
              />
            </div>
            <div className={styles.inputGroup}>
              <label htmlFor="register-last-name">Прізвище</label>
              <input
                id="register-last-name"
                name="lastName"
                autoComplete="family-name"
                type="text"
                required
                value={formData.lastName}
                onChange={(e) =>
                  setFormData({ ...formData, lastName: e.target.value })
                }
                style={{
                  width: "100%",
                  padding: "12px",
                  borderRadius: "8px",
                  border: "1px solid var(--color-border)",
                  backgroundColor: "var(--color-background)",
                  color: "var(--color-text-primary)",
                }}
              />
            </div>
          </div>

          <div className={styles.inputGroup}>
            <label htmlFor="register-email">Email</label>
            <input
              id="register-email"
              name="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              type="email"
              required
              value={formData.email}
              onChange={(e) =>
                setFormData({ ...formData, email: e.target.value })
              }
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
            <label htmlFor="register-password">Пароль</label>
            <input
              id="register-password"
              name="password"
              autoComplete="new-password"
              type="password"
              required
              placeholder="Щонайменше 6 символів"
              value={formData.password}
              onChange={(e) =>
                setFormData({ ...formData, password: e.target.value })
              }
              minLength="6"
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
            {loading ? "Створення..." : "Зареєструватися"}
          </button>
        </form>

        <div
          style={{ marginTop: "20px", textAlign: "center", fontSize: "0.9rem" }}
        >
          <span style={{ color: "var(--color-text-secondary)" }}>
            Вже маєте акаунт?{" "}
          </span>
          <Link
            to="/login"
            style={{
              color: "var(--color-text-primary)",
              textDecoration: "underline",
              fontWeight: "bold",
            }}
          >
            Увійти
          </Link>
        </div>
      </div>
    </div>
  );
};

export default RegisterPage;
