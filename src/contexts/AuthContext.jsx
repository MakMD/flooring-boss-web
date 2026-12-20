import { createContext, useContext, useEffect, useState, useRef } from "react";
import { supabase } from "../supabaseClient";

const AuthContext = createContext({});

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [role, setRole] = useState(null);
  const [loading, setLoading] = useState(true);

  const currentUserId = useRef(null);

  const [authFailed, setAuthFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const generation = useRef(0);

  useEffect(() => {
    let active = true;
    let handledEvent = false;
    let pending;
    const load = (sessionUser) => {
      if (!active) return;
      clearTimeout(pending);
      const request = ++generation.current;
      currentUserId.current = sessionUser?.id ?? null;
      setAuthFailed(false);
      setRole(null);
      setUser(sessionUser ?? null);
      setLoading(Boolean(sessionUser));
      if (!sessionUser) return;

      // Don't await a new Supabase request inside the auth callback.
      pending = setTimeout(async () => {
        try {
          const { data, error } = await supabase.from("profiles").select("role")
            .eq("id", sessionUser.id).maybeSingle();
          if (!active || request !== generation.current) return;
          if (error) throw error;
          setRole(data?.role || "worker");
        } catch {
          if (active && request === generation.current) setAuthFailed(true);
        } finally {
          if (active && request === generation.current) setLoading(false);
        }
      }, 0);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active || event === "INITIAL_SESSION") return;
      if (event === "SIGNED_OUT") {
        handledEvent = true;
        load(null);
      } else if (session?.user && ["SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"].includes(event)) {
        handledEvent = true;
        if (session.user.id === currentUserId.current) setUser(session.user);
        else load(session.user);
      }
    });
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active || handledEvent) return;
      if (error) throw error;
      load(data?.session?.user);
    }).catch(() => {
      if (active && !handledEvent) {
        setAuthFailed(true);
        setLoading(false);
      }
    });

    return () => {
      active = false;
      currentUserId.current = null;
      clearTimeout(pending);
      subscription.unsubscribe();
    };
  }, [retry]);

  const handleSignOut = async () => {
    generation.current++;
    setLoading(true);
    setRole(null);
    setUser(null);
    currentUserId.current = null;
    try {
      localStorage.removeItem("calendar_state");
      if (user?.id) localStorage.removeItem("calendar_state:" + user.id);
    } catch { /* Local storage may be blocked. */ }
    try {
      if (user?.id) sessionStorage.removeItem("flooring:projects:" + user.id);
    } catch { /* Browser storage may be blocked. */ }
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch {
      // Remote sign-out could not be confirmed. Remove only this project's local session.
      const key = "sb-" + new URL(supabase.supabaseUrl).hostname.split(".")[0] + "-auth-token";
      try {
        for (const suffix of ["", "-user", "-code-verifier"]) localStorage.removeItem(key + suffix);
      } catch {
        setAuthFailed(true);
        setLoading(false);
        return;
      }
      window.alert("Сесію закрито на цьому пристрої. Вихід на інших пристроях не підтверджено.");
    }
    window.location.replace("/login");
  };

  if (authFailed) {
    return <section role="alert" style={{padding: 24, textAlign: "center"}}>
      <p>Не вдалося перевірити вхід. Перевірте з’єднання та спробуйте ще раз.</p>
      <button type="button" onClick={() => {
        setLoading(true);
        setAuthFailed(false);
        setRetry(value => value + 1);
      }}>Повторити перевірку</button>
      <button type="button" onClick={handleSignOut}>Вийти</button>
    </section>;
  }

  const value = {
    user,
    role,
    userRole: role,
    loading,
    signOut: handleSignOut,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);
